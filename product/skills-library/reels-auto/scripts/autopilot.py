#!/usr/bin/env python3
"""Autopilot: generate a reel's AI inserts in Google Flow (through flow-mcp), and stop at every checkpoint.

  python autopilot.py status   <reel>                    Flow session, credits, what is done, what comes next
  python autopilot.py draft    <reel>                    retime → brief → sound → draft build → stills → safe zones, in one go
  python autopilot.py stills   <reel> [--only s01,s02] [--redo]
        FREE. Creates the reel's cast as Flow characters, draws the first frame of every image→video shot
        (9:16, the cast attached), saves them to inserts/stills/, writes auto/checkpoint-1.html and STOPS.
  python autopilot.py estimate <reel>                    credits the clips will cost (from config.json → flow.credits)
  python autopilot.py clips    <reel> --approve-spend N [--only s02] [--redo]
        SPENDS CREDITS, never more than N in total (the user's approval) and never more per shot than
        flow.max_credits_per_shot (Flow's own quote is checked before each one). Generates every shot,
        saves inserts/<shot>.mp4, runs ingest.py, writes auto/checkpoint-2.html and STOPS.
  python autopilot.py finish   <reel>                    sound → build → snap → render → STOPS on the review page
  python autopilot.py finish   <reel> --no-render        sound → build → snap → STOPS for the SYRA Studio handoff
  python autopilot.py stop     <reel>                    stop the Flow driver this skill started (the Flow window stays)

Nothing is ever generated twice by accident: every Flow job is recorded in auto/state.json before it is
waited on; a re-run resumes waiting on unfinished jobs and skips shots that are done and unchanged.
--redo regenerates (and, for clips, spends again) only the shots you name with --only.
Run `clips` as a background command: Flow paces generations 25–70 s apart, so a reel takes minutes.
"""
from __future__ import annotations

import argparse
import hashlib
import html
import json
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import flowapi  # noqa: E402
from common import load_config, load_json, save_json, tc  # noqa: E402
from reellib import beat_words, load_reel, load_words, timeline  # noqa: E402

HERE = Path(__file__).resolve().parent


# ---------------------------------------------------------------- state
def state_path(wd: Path) -> Path:
    return wd / "auto" / "state.json"


def load_state(wd: Path) -> dict:
    p = state_path(wd)
    st = load_json(p) if p.exists() else {}
    st.setdefault("flow_project", re.sub(r"[^\w.-]+", "_", wd.name))
    for k in ("cast", "stills", "clips"):
        st.setdefault(k, {})
    st.setdefault("spent", 0)
    return st


def save_state(wd: Path, st: dict) -> None:
    save_json(state_path(wd), st)


def h(*parts) -> str:
    return hashlib.sha1(json.dumps(parts, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:10]


def shots_of(wd: Path) -> tuple[dict, list[dict], dict]:
    """(reel, [{sid, shot, uses:[beat...]}], timeline) in reel order."""
    reel = load_reel(wd)
    words, _ = load_words(wd)
    tl = timeline(wd, reel, words)
    if tl["errors"]:
        sys.exit("[error] " + "\n[error] ".join(tl["errors"]))
    out: dict = {}
    for b in tl["beats"]:
        if b.get("medium") != "ai":
            continue
        sh = b.get("shot") or {}
        sid = str(sh.get("id") or b["id"])
        e = out.setdefault(sid, {"sid": sid, "shot": sh, "uses": []})
        e["uses"].append({"beat": b["id"], "start": b["start"], "end": b["end"],
                          "vo": " ".join(w["text"] for w in beat_words(words, b["start"], b["end"]))})
    return reel, list(out.values()), tl


def pick(items: list[dict], only: str) -> list[dict]:
    want = {x.strip() for x in only.split(",") if x.strip()}
    if want - {i["sid"] for i in items}:
        sys.exit(f"[error] unknown shot id(s): {', '.join(sorted(want - {i['sid'] for i in items}))}")
    return [i for i in items if not want or i["sid"] in want]


def fcfg() -> dict:
    c = flowapi.cfg()
    c.setdefault("video_model", "Omni 1.1 Flash")
    c.setdefault("image_model", "Nano Banana 2")
    c.setdefault("resolution", "720p")
    c.setdefault("download_quality", "upscaled")
    c.setdefault("max_credits_per_shot", 15)
    c.setdefault("characters", "when-needed")  # when-needed (t2v shots only) | always | never
    c.setdefault("credits", {"4": 7, "6": 10, "8": 12, "10": 15})
    return c


def char_name(wd: Path, cid: str) -> str:
    return re.sub(r"[^\w .'-]+", "-", f"{wd.name}-{cid}")[:60]


def connect() -> dict:
    try:
        flowapi.ensure_running()
        s = flowapi.session()
    except flowapi.FlowError as e:
        sys.exit(f"[flow] {e}")
    if not s["ok"]:
        sys.exit(f"[flow] {s['hint'] or 'Flow is not ready'} — fix it in the Flow Chrome window, then run this again.")
    plan = f", plan {s['plan']}" if s["plan"] else ""
    credits = f", {s['credits']} credits left" if s["credits"] is not None else ""
    print(f"[flow] signed in{plan}{credits}")
    return s


def run_jobs(wd: Path, st: dict, kind: str, todo: list[tuple[str, dict, str]]) -> None:
    """Queue scenes (sid, scene, prompt_hash) in ONE generate call, record the job ids at once, then wait.
    Unfinished jobs from an earlier run are waited on, never re-queued."""
    book = st[kind]
    pending = [b["job"] for b in book.values() if b.get("status") in ("queued", "running") and b.get("job")]
    if todo:
        res = flowapi.call("generate", {"project": st["flow_project"], "scenes": [s for _, s, _ in todo]}, timeout=300)
        for (sid, _, ph), job in zip(todo, res.get("jobs", [])):
            book.setdefault(sid, {}).update({"job": job["id"], "status": job["status"], "hash": ph, "file": None, "queued_at": time.time()})
            pending.append(job["id"])
        save_state(wd, st)
        print(f"[flow] queued {len(todo)} {kind}: " + ", ".join(sid for sid, _, _ in todo))
    if not pending:
        return
    by_job = {b["job"]: sid for sid, b in book.items() if b.get("job")}

    def progress(out):
        bits = []
        for j in out.get("jobs", []):
            if j["id"] in by_job:
                bits.append(f"{by_job[j['id']]}:{j['status']}{'' if not j.get('progress') else ' ' + str(j['progress'])}")
        print(f"[flow] {time.strftime('%H:%M:%S')} " + "  ".join(bits) + (f"  ({out['pacing']})" if out.get("pacing") else ""), flush=True)

    try:
        out = flowapi.wait(pending, on_progress=progress)
    except flowapi.FlowError as e:
        save_state(wd, st)
        sys.exit(f"[flow] {e} — the jobs are recorded; run the same command again to resume waiting (nothing is re-queued)")
    dest = wd / "inserts" / ("stills" if kind == "stills" else "")
    dest.mkdir(parents=True, exist_ok=True)
    for j in out.get("jobs", []):
        sid = by_job.get(j["id"])
        if not sid:
            continue
        b = book[sid]
        b["status"], b["credits"], b["error"], b["note"] = j["status"], j.get("credits"), j.get("error"), j.get("note")
        m = re.search(r"renamed in Flow to (\S+)", j.get("note") or "")
        if m:  # its title in the Flow project: later steps use it as asset:<title> instead of uploading the file again
            b["flow_title"] = m.group(1)
        if j["status"] == "done" and j.get("files"):
            src = Path(j["files"][0])
            target = dest / f"{sid}{src.suffix.lower() or ('.png' if kind == 'stills' else '.mp4')}"
            for old in dest.glob(f"{sid}.*"):
                if old.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp", ".mp4", ".mov", ".webm"):
                    old.unlink()
            shutil.copy2(src, target)
            b["file"] = str(target)
            if kind == "clips" and isinstance(j.get("credits"), (int, float)):
                st["spent"] = st.get("spent", 0) + int(j["credits"])
        elif j["status"] == "done":
            b["status"] = "no-file"
            b["error"] = ("Flow made it but no file arrived. It is safe in the Flow project: fetch it with flow-mcp's "
                          "download (free). Never regenerate it.")
    save_state(wd, st)


# ---------------------------------------------------------------- checkpoints
PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title><style>
:root{{--bg:#050505;--panel:#0E0F11;--line:#22252a;--text:#F4F4F2;--silver:#C9CCD1;--muted:#8D9096}}
*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,Segoe UI,Arial,sans-serif}}
main{{max-width:1180px;margin:0 auto;padding:28px 16px 80px}}h1{{font-weight:300;font-size:28px;margin:0 0 4px}}h2{{font-weight:400;font-size:18px;margin:30px 0 10px}}
.meta{{color:var(--muted)}}.grid{{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px}}
.card{{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px}}
.card img,.card video{{width:100%;aspect-ratio:9/16;object-fit:cover;border-radius:8px;background:#000;display:block}}
.id{{font-family:ui-monospace,Consolas,monospace;color:var(--silver);font-size:13px;margin:8px 0 4px}}.p{{font-size:13px;color:var(--muted)}}
.vo{{font-size:14px;margin-top:6px}}.bad{{color:#e3b341}}table{{border-collapse:collapse;width:100%}}td,th{{border-bottom:1px solid var(--line);padding:6px 8px;text-align:left;font-size:14px}}
.ask{{margin-top:28px;padding:16px;border:1px solid var(--silver);border-radius:12px}}
.t2v{{aspect-ratio:9/16;border:1px dashed var(--line);border-radius:8px;padding:14px;overflow:auto;display:flex;flex-direction:column;gap:8px}}
</style></head><body><main>{body}</main></body></html>"""


def rel(p, base: Path) -> str:
    """A link from a page in `base` to file p (relative when on the same drive)."""
    import os
    try:
        return Path(os.path.relpath(Path(p).resolve(), base.resolve())).as_posix()
    except ValueError:  # another drive on Windows
        return Path(p).resolve().as_uri()


def beat_table(tl: dict) -> str:
    rows = "".join(f"<tr><td>{tc(b['start'])}–{tc(b['end'])}</td><td>{b['id']}</td><td>{'AI · ' + html.escape(str((b.get('shot') or {}).get('id', ''))) if b.get('medium') == 'ai' else 'motion graphics'}</td>"
                   f"<td>{html.escape((b.get('shot') or {}).get('purpose', '') if b.get('medium') == 'ai' else b.get('treatment', ''))}</td></tr>"
                   for b in tl["beats"])
    lines = " / ".join(html.escape(x) for x in tl["closing"]["lines"])
    return (f"<table><tr><th>time</th><th>beat</th><th>medium</th><th>what the viewer sees</th></tr>{rows}"
            f"<tr><td>{tc(tl['closing']['start'])}</td><td>closing</td><td>brand frame</td><td>{lines}</td></tr></table>")


def checkpoint1(wd: Path, reel: dict, shots: list[dict], tl: dict, st: dict, est: int) -> Path:
    out = wd / "auto" / "checkpoint-1.html"
    cards = []
    for c in reel.get("cast") or []:
        cs = st["cast"].get(c["id"], {})
        img = f'<img src={json.dumps(rel(cs["portrait"], out.parent))}>' if cs.get("portrait") else ""
        problem = "" if cs.get("status") == "done" else \
            f'<div class="bad">{html.escape(str(cs.get("error") or cs.get("status", "not made")))}</div>'
        cards.append(f'<div class="card">{img}<div class="id">cast · {html.escape(c["id"])}</div>'
                     f'<div class="p">{html.escape(c.get("description", ""))}</div>{problem}</div>')
    for s in shots:
        sh, b = s["shot"], st["stills"].get(s["sid"], {})
        if sh.get("mode") != "i2v":
            # no still to look at: show what will be generated, so the spend is approved knowingly
            media = ("<div class='t2v'><div class='id'>text → video · no still: the prompt Flow will get</div>"
                     f"<div class='p'>{html.escape(sh.get('video_prompt', ''))}</div></div>")
        elif b.get("file"):
            media = f'<img src={json.dumps(rel(b["file"], out.parent))}>'
        else:
            media = f"<div class='bad'>{html.escape(b.get('error') or b.get('status', 'not drawn'))}</div>"
        cards.append(f'<div class="card">{media}<div class="id">{s["sid"]} · {sh.get("length")} s · ≈{fcfg()["credits"].get(str(sh.get("length")), "?")} credits</div>'
                     f'<div class="p">{html.escape(sh.get("purpose", ""))}</div><div class="vo">“{html.escape(" / ".join(u["vo"] for u in s["uses"]))}”</div></div>')
    sheets = sorted((wd / "snaps").glob("contact-sheet*.jpg"))  # HyperFrames splits long runs into -1, -2, …
    body = (f"<h1>Checkpoint 1 · plan and stills · {html.escape(reel.get('title') or wd.name)}</h1>"
            f"<div class='meta'>Nothing has been paid for yet. Reel ≈ {tl['duration']:.1f} s.</div>"
            f"<h2>The plan</h2>{beat_table(tl)}<h2>Cast and first frames</h2><div class='grid'>{''.join(cards)}</div>"
            + ("<h2>Draft (motion graphics built, AI shots as placeholders)</h2>" +
               "".join(f"<img style='max-width:100%;border-radius:8px;margin-bottom:10px' src={json.dumps(rel(x, out.parent))}>" for x in sheets)
               if sheets else "")
            + f"<div class='ask'><b>To continue:</b> approve the plan and stills, and the spend of about <b>{est} credits</b> "
              "for the clips, or name what to change (\"redo s02: she should look up\").</div>")
    out.write_text(PAGE.format(title="Checkpoint 1", body=body), encoding="utf-8")
    return out


def checkpoint2(wd: Path, reel: dict, shots: list[dict], st: dict) -> Path:
    out = wd / "auto" / "checkpoint-2.html"
    cards = []
    for s in shots:
        b = st["clips"].get(s["sid"], {})
        graded = wd / "public" / "inserts" / f"{s['sid']}.mp4"
        sheet = wd / "inserts" / f"{s['sid']}-sheet.png"
        notes = []
        meta = wd / "inserts" / f"{s['sid']}.json"
        if meta.exists():
            notes = load_json(meta).get("notes", [])
        media = (f'<video src={json.dumps(rel(graded, out.parent))} controls muted loop playsinline></video>' if graded.exists()
                 else f"<div class='bad'>{html.escape(b.get('error') or b.get('status', 'not generated'))}</div>")
        checks = "".join(f"<li>{html.escape(c)}</li>" for c in s["shot"].get("check", []))
        cards.append(f'<div class="card">{media}<div class="id">{s["sid"]} · {b.get("credits", "?")} credits</div>'
                     f'<div class="p">{html.escape(s["shot"].get("purpose", ""))}</div>'
                     + (f'<img style="aspect-ratio:auto;margin-top:8px" src={json.dumps(rel(sheet, out.parent))}>' if sheet.exists() else "")
                     + (f"<ul class='p'>{checks}</ul>" if checks else "")
                     + "".join(f"<div class='bad'>{html.escape(n)}</div>" for n in notes) + "</div>")
    body = (f"<h1>Checkpoint 2 · clips · {html.escape(reel.get('title') or wd.name)}</h1>"
            f"<div class='meta'>{st.get('spent', 0)} credits spent on this reel so far. Clips are shown with the house grade, "
            "in the window the edit will use.</div><div class='grid'>" + "".join(cards) + "</div>"
            "<div class='ask'><b>To continue:</b> approve the clips, or name the shots to redo and what should change. "
            "A redo spends credits again.</div>")
    out.write_text(PAGE.format(title="Checkpoint 2", body=body), encoding="utf-8")
    return out


# ---------------------------------------------------------------- commands
def cmd_estimate(wd: Path, quiet: bool = False) -> int:
    _, shots, _ = shots_of(wd)
    c = fcfg()
    st = load_state(wd)
    total = 0
    for s in shots:
        n = int(c["credits"].get(str(s["shot"].get("length")), c["max_credits_per_shot"]))
        done = st["clips"].get(s["sid"], {}).get("status") == "done"
        total += 0 if done else n
        if not quiet:
            print(f"  {s['sid']}: {s['shot'].get('length')} s → ≈{n} credits{' (done)' if done else ''}")
    if not quiet:
        print(f"[estimate] ≈{total} credits for the clips still to make (Flow's own quote is checked before each; "
              f"cap {c['max_credits_per_shot']} per shot)")
    return total


def cmd_status(wd: Path) -> None:
    st = load_state(wd)
    reel, shots, _ = shots_of(wd)
    try:
        flowapi.ensure_running()
        s = flowapi.session()
        print(f"[flow] {'ready' if s['ok'] else s['hint']}" + (f", {s['credits']} credits left" if s["credits"] is not None else ""))
    except flowapi.FlowError as e:
        print(f"[flow] {e}")
    for c in reel.get("cast") or []:
        print(f"  cast {c['id']}: {st['cast'].get(c['id'], {}).get('status', '—')}")
    for x in shots:
        print(f"  {x['sid']}: still {st['stills'].get(x['sid'], {}).get('status', '—' if x['shot'].get('mode') == 'i2v' else 'n/a')}"
              f", clip {st['clips'].get(x['sid'], {}).get('status', '—')}")
    print(f"  credits spent on this reel: {st.get('spent', 0)}")


def cmd_stills(wd: Path, only: str, redo: bool) -> None:
    reel, shots, tl = shots_of(wd)
    st = load_state(wd)
    c = fcfg()
    connect()
    cast = {x["id"]: x for x in reel.get("cast") or []}
    every = {cid for s in shots for cid in s["shot"].get("cast", [])}
    if every - set(cast):
        sys.exit(f"[error] shots use undefined cast: {', '.join(sorted(every - set(cast)))}")
    # Flow characters only matter where a clip has no first frame (t2v: the character is attached as a reference).
    # i2v clips take the person from their still, and the stills hold the person through the cast description, so
    # creating characters for them only costs time (and on some machines flow-mcp's character step times out).
    mode = c.get("characters", "when-needed")
    if mode == "never":
        used = set()
    elif mode == "always":
        used = every
    else:
        used = {cid for s in shots if s["shot"].get("mode") != "i2v" for cid in s["shot"].get("cast", [])}
    if every - used:
        print(f"[flow] no Flow character needed for {', '.join(sorted(every - used))} (every shot with them starts "
              "from a still) — skipped")
    existing = set()
    if used:
        try:
            existing = {x.get("name") for x in flowapi.call("characters", {}, timeout=300)}
        except flowapi.FlowError as e:
            print(f"[flow] could not list characters ({e}); creating as needed")
    for cid in sorted(used):
        cs = st["cast"].get(cid, {})
        ph = h(cast[cid].get("description"), cast[cid].get("image_prompt"))
        name = char_name(wd, cid)
        if cs.get("status") == "done" and cs.get("hash") == ph and name in existing:
            continue
        if cs.get("status") == "failed" and cs.get("hash") == ph and not redo:
            print(f"[flow] character {name} failed before ({(cs.get('error') or '')[:80]}); not retrying — "
                  "pass --redo to try again, or make its shots i2v")
            continue
        print(f"[flow] creating character {name} (free; Flow draws the portrait, 1–2 min)")
        try:
            # flow-mcp quotes `describe` word for word in every scene that references the character, so it is the
            # look itself (who, face, hair, clothes, realism), not a scene
            r = flowapi.call("character", {"name": name, "describe": cast[cid]["description"]}, timeout=600)
            portrait = r.get("portrait")
            if portrait and Path(portrait).exists():
                d = wd / "inserts" / "stills"
                d.mkdir(parents=True, exist_ok=True)
                shutil.copy2(portrait, d / f"cast-{cid}{Path(portrait).suffix}")
                portrait = str(d / f"cast-{cid}{Path(portrait).suffix}")
            st["cast"][cid] = {"status": "done", "name": name, "hash": ph, "portrait": portrait, "result": r}
        except flowapi.FlowError as e:
            st["cast"][cid] = {"status": "failed", "name": name, "hash": ph, "error": str(e)}
        save_state(wd, st)
    todo = []
    for s in pick(shots, only):
        sh = s["shot"]
        if sh.get("mode") != "i2v":
            continue
        ph = h(sh.get("image_prompt"), sh.get("cast"))
        b = st["stills"].get(s["sid"], {})
        if b.get("status") in ("queued", "running"):
            continue  # resumed below
        if b.get("status") == "done" and b.get("hash") == ph and not (redo and only):
            continue
        refs = [f"asset:{st['cast'][x]['name']}" for x in sh.get("cast", []) if st["cast"].get(x, {}).get("status") == "done"][:3]
        scene = {"prompt": sh["image_prompt"], "type": "image", "model": c["image_model"], "aspect_ratio": "9:16",
                 "max_credits": 0, "download_quality": c["download_quality"]}
        if refs:
            scene["reference_images"] = refs
        todo.append((s["sid"], scene, ph))
    run_jobs(wd, st, "stills", todo)
    est = cmd_estimate(wd, quiet=True)
    page = checkpoint1(wd, reel, shots, tl, st, est)
    st["checkpoint"] = 1
    save_state(wd, st)
    bad = [k for k, v in st["stills"].items() if v.get("status") != "done"] +         [k for k, v in st["cast"].items() if v.get("status") != "done" and k in used]
    print(f"[auto] CHECKPOINT 1 → {page}" + (f"  (not ready: {', '.join(bad)})" if bad else ""))
    print(f"[auto] the clips will cost about {est} credits. STOP here: show the user the page and wait for approval.")


def cmd_clips(wd: Path, only: str, redo: bool, approve: int) -> None:
    reel, shots, _ = shots_of(wd)
    st = load_state(wd)
    c = fcfg()
    sel = pick(shots, only)
    todo, cost = [], 0
    for s in sel:
        sh = s["shot"]
        ph = h(sh.get("video_prompt"), sh.get("image_prompt"), sh.get("length"), sh.get("mode"), sh.get("cast"))
        b = st["clips"].get(s["sid"], {})
        if b.get("status") in ("queued", "running"):
            continue
        if b.get("status") == "done" and b.get("hash") == ph and not (redo and only):
            continue
        if b.get("status") == "no-file" and not redo:
            print(f"[auto] {s['sid']}: made but not downloaded — fetch it from Flow (free) instead of regenerating; skipped")
            continue
        scene = {"prompt": sh["video_prompt"], "type": "video", "model": c["video_model"], "aspect_ratio": "9:16",
                 "duration": int(sh["length"]), "resolution": c["resolution"], "max_credits": int(c["max_credits_per_shot"]),
                 "variants": 1, "retries": 1, "download_quality": c["download_quality"]}
        if sh.get("mode") == "i2v":
            still = st["stills"].get(s["sid"], {})
            if still.get("status") != "done" or not still.get("file") or not Path(still["file"]).exists():
                sys.exit(f"[error] {s['sid']} needs its first frame — run `autopilot.py stills` first")
            # the still already lives in the Flow project: use it there. Uploading the file again makes Flow ask
            # for a rights confirmation that only the user may give, and it is slower.
            title = still.get("flow_title") or (re.search(r"renamed in Flow to (\S+)", still.get("note") or "") or [None, None])[1]
            scene["first_frame"] = f"asset:{title}" if title else str(Path(still["file"]).resolve())
        else:
            refs = [f"asset:{st['cast'][x]['name']}" for x in sh.get("cast", []) if st["cast"].get(x, {}).get("status") == "done"][:3]
            if refs:
                scene["reference_images"] = refs
        cost += int(c["credits"].get(str(sh["length"]), c["max_credits_per_shot"]))
        todo.append((s["sid"], scene, ph))
    if todo and cost > approve:
        sys.exit(f"[auto] these clips cost about {cost} credits but only {approve} were approved — ask the user, then pass "
                 f"--approve-spend {cost} (or more)")
    s = connect()
    if todo and s["credits"] is not None and s["credits"] < cost:
        sys.exit(f"[auto] Flow shows {s['credits']} credits left; these clips need about {cost}. Nothing was spent.")
    for sid, b in st["clips"].items():  # clips paid for earlier but never downloaded: fetch them first, free
        if b.get("status") == "no-file" and b.get("before_assets") is not None and sid in {x["sid"] for x in sel}:
            recover(wd, st, sid)
    # All clips go to Flow in one call: flow-mcp submits them a few seconds apart and Flow renders them at the
    # same time. Credits are checked on the total: whatever the balance lost beyond the finished clips' quotes
    # was spent on clips that flow-mcp gave up on, so those are fetched from Flow instead of generated again.
    if todo:
        before_assets, before_cr = video_names(), flowapi.session()["credits"]
        for sid, _, _ in todo:
            st["clips"].setdefault(sid, {})["before_assets"] = before_assets
        run_jobs(wd, st, "clips", todo)
        ids = [sid for sid, _, _ in todo]
        for sid in ids:
            st["clips"][sid]["before_assets"] = before_assets
        after_cr = flowapi.session()["credits"]
        failed = [sid for sid in ids if st["clips"][sid].get("status") != "done"]
        quoted = sum(int(st["clips"][sid].get("credits") or 0) for sid in ids if sid not in failed)
        lost = (before_cr - after_cr) if before_cr is not None and after_cr is not None else 0
        unaccounted = max(0, lost - quoted)
        for sid in failed:
            b = st["clips"][sid]
            maybe_made = unaccounted > 0 or "no Download item" in (b.get("error") or "") or "Timed out" in (b.get("error") or "")
            if maybe_made:
                # Flow made it (or is still making it) after flow-mcp stopped waiting: never generate it again
                b["status"] = "no-file"
                print(f"[auto] {sid}: Flow may have charged for it ({b.get('error')}) — fetching it from Flow (free)")
            else:
                print(f"[auto] {sid}: failed with no charge ({b.get('error')}) — safe to run again")
        if unaccounted:
            st["spent"] = st.get("spent", 0) + unaccounted
        save_state(wd, st)
        for sid in failed:
            if st["clips"][sid].get("status") == "no-file":
                recover(wd, st, sid)
    done = [k for k, v in st["clips"].items() if v.get("status") == "done"]
    if done:
        subprocess.call([sys.executable, str(HERE / "ingest.py"), str(wd), "--only", ",".join(done)])
    page = checkpoint2(wd, reel, shots, st)
    st["checkpoint"] = 2
    save_state(wd, st)
    bad = [f"{k} ({v.get('status')}: {v.get('error') or ''})" for k, v in st["clips"].items() if v.get("status") != "done"]
    print(f"[auto] CHECKPOINT 2 → {page}  ({st.get('spent', 0)} credits spent on this reel)")
    for b in bad:
        print(f"[auto] not ready: {b}")
    print("[auto] STOP here: show the user the clips and wait for approval or redo notes.")


def video_names() -> list[str] | None:
    try:
        return [a["name"] for a in flowapi.call("assets", {"kind": "video"}, timeout=300)]
    except flowapi.FlowError:
        return None


def recover(wd: Path, st: dict, sid: str, minutes: float = 12) -> bool:
    """Download a clip Flow finished after flow-mcp stopped waiting: the one new video tile since the shot was
    queued. Free. Waits while Flow is still rendering it (its menu has no Download yet)."""
    b = st["clips"][sid]
    before = set(b.get("before_assets") or [])
    deadline = time.time() + minutes * 60
    while time.time() < deadline:
        names = video_names() or []
        claimed = {v.get("flow_title") for k, v in st["clips"].items() if k != sid and v.get("flow_title")}
        new = [n for n in names if n not in before and n not in claimed]
        if b.get("flow_title") in new:  # flow-mcp named the tile after the shot before it gave up
            new = [b["flow_title"]]
        if len(new) > 1:
            print(f"[auto] {sid}: {len(new)} new videos in Flow ({', '.join(new)}) — can't tell which is this shot; "
                  "fetch it by name with flow-mcp's download")
            return False
        if new:
            try:
                r = flowapi.call("download", {"project": st["flow_project"], "assets": new,
                                              "quality": fcfg()["download_quality"]}, timeout=900)
                src = Path(r["files"][0])
                target = wd / "inserts" / f"{sid}{src.suffix.lower() or '.mp4'}"
                shutil.copy2(src, target)
                b.update(status="done", file=str(target), flow_title=new[0], error=None,
                         note="recovered: Flow finished after flow-mcp stopped waiting; downloaded free")
                save_state(wd, st)
                print(f"[auto] {sid}: recovered \"{new[0]}\" from Flow (free)")
                return True
            except flowapi.FlowError as e:
                print(f"[auto] {sid}: still rendering in Flow ({str(e)[:80]}) — waiting", flush=True)
        time.sleep(20)
    print(f"[auto] {sid}: not found in Flow after {minutes:.0f} min — check the Flow window; run clips again later to retry the fetch")
    return False


def cmd_draft(wd: Path) -> None:
    """Everything after writing reel.json and the cards, in one go: retime → brief → sound → build --draft →
    stills → safe zones. One call instead of six round trips; it stops at the first step that fails."""
    py = sys.executable
    steps = (["retime.py", str(wd)], ["brief.py", str(wd)], ["sound.py", str(wd)],
             ["build_reel.py", str(wd), "--draft"], ["snap.py", str(wd)], ["qa_reel.py", str(wd)])
    for step in steps:
        t0 = time.time()
        r = subprocess.run([py, str(HERE / step[0]), *step[1:]], capture_output=True, text=True,
                           encoding="utf-8", errors="replace")
        lines = [x for x in (r.stdout + r.stderr).splitlines() if x.strip()]
        keep = [x for x in lines if re.match(r"\[(ERROR|warn|lint|check|FAIL|error)", x)] or lines[-1:]
        print(f"[draft] {step[0]} ({time.time() - t0:.0f}s)")
        for x in keep[:25]:
            print("   " + x)
        if r.returncode != 0:
            sys.exit(f"[draft] {step[0]} failed — fix what it reports, then run `autopilot.py draft` again")
    print(f"[draft] ready: {wd / 'brief.html'}, {wd / 'snaps'} — look at the stills, then run `autopilot.py stills`")


def cmd_finish(wd: Path, render: bool = True) -> None:
    py = sys.executable
    steps = [["sound.py", str(wd)], ["build_reel.py", str(wd)], ["snap.py", str(wd)]] + ([["render.py", str(wd)]] if render else [])
    for step in steps:
        print(f"[auto] {step[0]} …", flush=True)
        if subprocess.call([py, str(HERE / step[0]), *step[1:]]) != 0:
            sys.exit(f"[auto] {step[0]} failed — fix what it reports, then run `autopilot.py finish` again")
    if not render:
        print(f"[auto] built {wd / 'public'} with no render. Next: look at snaps/, then hand it to SYRA Studio "
              "(syra_handoff.py, then open_project), review there and render through SYRA Studio.")
        return
    last = (wd / "last_render.txt").read_text(encoding="utf-8").strip()
    st = load_state(wd)
    st["checkpoint"] = 3
    save_state(wd, st)
    print(f"[auto] CHECKPOINT 3 → {last} and its review page. STOP: the user watches it and sends notes or approves.")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", choices=["status", "draft", "stills", "estimate", "clips", "finish", "stop"])
    ap.add_argument("workdir")
    ap.add_argument("--only", default="")
    ap.add_argument("--redo", action="store_true")
    ap.add_argument("--approve-spend", type=int, default=0, help="credits the user approved for this run")
    ap.add_argument("--no-render", action="store_true", help="finish: stop after the build and stills (SYRA Studio renders)")
    a = ap.parse_args()
    wd = Path(a.workdir).resolve()
    if a.redo and not a.only:
        sys.exit("[error] --redo needs --only <shot ids>: name exactly what to regenerate")
    {"status": lambda: cmd_status(wd), "estimate": lambda: cmd_estimate(wd),
     "stills": lambda: cmd_stills(wd, a.only, a.redo), "clips": lambda: cmd_clips(wd, a.only, a.redo, a.approve_spend),
     "finish": lambda: cmd_finish(wd, render=not a.no_render), "draft": lambda: cmd_draft(wd),
     "stop": lambda: print("[flow] driver stopped" if flowapi.stop() else "[flow] no driver of ours was running")}[a.cmd]()


if __name__ == "__main__":
    main()
