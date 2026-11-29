#!/usr/bin/env python3
"""hyper-pro production CLI: project state, audio, assets, Hyperframes scenes, rendering, assembly, QA.

  python hp.py init <voice> [--script s.txt] [--work DIR] [--range A,B] [--fps 30] [--size 1920x1080] [--glossary ...]
  python hp.py audio <work>                      analyse the voice -> audio/analysis.json + plan/timeline.json
  python hp.py words <work> [--from I --to J]    words as i:text@seconds, for cueing
  python hp.py scene <work> add sNN --start S --end E --title T --treatment K [--transition fade:0.6]
  python hp.py scene <work> set sNN [--start S] [--end E] [--transition T:SEC]   (neighbours follow)
  python hp.py scene <work> list
  python hp.py sync <work>                       scene timing -> hf/shared/scenes.js, hf/index.html, new scene files
  python hp.py keyframes <work> [sNN ...] [--at T,T] static frames of scenes (design gate, before/after animation)
  python hp.py check <work> [sNN ...]            hyperframes check, scoped to each scene's range
  python hp.py render <work> [sNN ...] [--force] [--draft]   render changed scenes only (hash cache)
  python hp.py assemble <work>                   scenes + transitions + the ORIGINAL voice -> master/<name>_vN.mp4
  python hp.py qa <work> [--video M.mp4]         media checks, audio integrity, motion critic, contact sheets
  python hp.py assets <work> search|fetch|add|prep|credits ...
  python hp.py diversity <work>                  repetition report across scenes
  python hp.py style <work> check|register       this video's style must not repeat any earlier video's style
  python hp.py fonts <work> add "Family"         download an OFL Google font into the project (local at render time)
  python hp.py gate <work> A|B|C|D|E pass|fail "notes"
  python hp.py status <work>                     what is done, what is next (resume point)

Telemetry of the hyperframes CLI is switched off for every call (HYPERFRAMES_NO_TELEMETRY=1).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

SKILL = Path(__file__).resolve().parent.parent
HF_BIN = SKILL / "node_modules" / "hyperframes" / "bin" / "hyperframes.mjs"
GSAP_DIR = SKILL / "node_modules" / "hyperframes" / "dist" / "vendor" / "npm" / "gsap@3.15.0" / "dist"
ENV = dict(os.environ, HYPERFRAMES_NO_TELEMETRY="1", DO_NOT_TRACK="1")
XFADES = {"fade", "fadeblack", "fadewhite", "dissolve", "wipeleft", "wiperight", "wipeup", "wipedown", "slideleft",
          "slideright", "slideup", "slidedown", "circlecrop", "rectcrop", "circleopen", "circleclose", "radial",
          "smoothleft", "smoothright", "smoothup", "smoothdown", "pixelize", "hblur", "zoomin", "distance",
          "diagtl", "diagtr", "diagbl", "diagbr", "hlslice", "hrslice", "vuslice", "vdslice", "squeezeh", "squeezev"}


# ---------------------------------------------------------------------------------------------- helpers
def die(msg: str):
    print(f"[hp] error: {msg}", file=sys.stderr)
    sys.exit(1)


def load(p: Path):
    return json.loads(Path(p).read_text(encoding="utf-8-sig"))


def save(p: Path, data):
    p = Path(p)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")


def run(cmd, check=True, quiet=False, cwd=None):
    cmd = [str(c) for c in cmd]
    if not quiet:
        print("[hp] $", " ".join(cmd[:8]) + (" ..." if len(cmd) > 8 else ""))
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", env=ENV, cwd=cwd)
    if check and r.returncode != 0:
        print(r.stdout[-3000:], r.stderr[-3000:], sep="\n", file=sys.stderr)
        die(f"command failed ({r.returncode}): {cmd[0]} {cmd[1] if len(cmd) > 1 else ''}")
    return r


def hf(*args, check=True, quiet=False):
    return run(["node", HF_BIN, *args], check=check, quiet=quiet)


def ffprobe(path: Path) -> dict:
    r = run(["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=index,codec_type,codec_name,width,height,"
             "r_frame_rate,sample_rate,channels,duration,nb_frames", "-of", "json", path], quiet=True)
    return json.loads(r.stdout)


def sha256(path: Path, extra: bytes = b"") -> str:
    h = hashlib.sha256(extra)
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def proj(work: Path) -> dict:
    p = work / "project.json"
    if not p.exists():
        die(f"no project.json in {work} (run hp.py init)")
    return load(p)


def save_proj(work: Path, P: dict):
    P["updated"] = time.strftime("%Y-%m-%d %H:%M:%S")
    save(work / "project.json", P)


def log(P: dict, msg: str):
    P.setdefault("log", []).append(f"{time.strftime('%Y-%m-%d %H:%M')} {msg}")


def words_of(work: Path) -> list:
    t = work / "transcript.json"
    return load(t) if t.exists() else []


def scene_clips(P: dict) -> list:
    """Each scene's rendered clip = its narration span plus half of each neighbouring transition (handles)."""
    sc = P["scenes"]
    out = []
    for k, s in enumerate(sc):
        d_in = sc[k - 1].get("transition_out", {}).get("dur", 0) if k > 0 else 0
        d_out = s.get("transition_out", {}).get("dur", 0) if k < len(sc) - 1 else 0
        start = s["start"] - d_in / 2
        end = s["end"] + d_out / 2
        out.append({"id": s["id"], "start": round(start, 4), "end": round(end, 4), "dur": round(end - start, 4),
                    "d_in": d_in, "d_out": d_out})
    return out


# ---------------------------------------------------------------------------------------------- init
def cmd_init(a):
    voice = Path(a.voice).resolve()
    if not voice.exists():
        die(f"no such file: {voice}")
    work = Path(a.work).resolve() if a.work else voice.parent / f"{voice.stem}_hyperpro"
    if (work / "project.json").exists() and not a.force:
        die(f"{work} already holds a project (use --force to re-init, or carry on with it)")
    for d in ("audio", "plan/scenes", "assets/raw", "renders", "keyframes", "master", "qa", "hf/compositions",
              "hf/shared/fonts", "hf/assets"):
        (work / d).mkdir(parents=True, exist_ok=True)
    w, h = (int(v) for v in a.size.lower().split("x"))
    # the voice: an untouched copy; a --range pilot excerpt is cut once and recorded as an excerpt
    ext = voice.suffix.lower()
    excerpt = None
    if a.range:
        s, e = (float(v) for v in a.range.split(","))
        dst = work / "audio" / "voice.wav"
        run(["ffmpeg", "-v", "error", "-y", "-i", voice, "-ss", f"{s}", "-to", f"{e}", "-vn", "-c:a", "pcm_s16le", dst])
        excerpt = {"from": s, "to": e}
    elif ext in (".mp4", ".mov", ".mkv", ".webm"):
        dst = work / "audio" / "voice.m4a"
        r = run(["ffmpeg", "-v", "error", "-y", "-i", voice, "-vn", "-c:a", "copy", dst], check=False)
        if r.returncode != 0:
            run(["ffmpeg", "-v", "error", "-y", "-i", voice, "-vn", "-c:a", "pcm_s16le", dst.with_suffix(".wav")])
            dst = dst.with_suffix(".wav")
    else:
        dst = work / "audio" / f"voice{ext}"
        shutil.copy2(voice, dst)
    info = ffprobe(dst)
    dur = float(info["format"]["duration"])
    P = {
        "name": voice.stem.replace(" ", "_"), "created": time.strftime("%Y-%m-%d %H:%M:%S"),
        "canvas": {"w": w, "h": h, "fps": a.fps}, "tail": a.tail,
        "voice": {"path": str(dst.relative_to(work)).replace("\\", "/"), "source": str(voice), "excerpt": excerpt,
                  "sha256": sha256(dst), "duration": round(dur, 4),
                  "codec": next((s["codec_name"] for s in info["streams"] if s["codec_type"] == "audio"), None)},
        "script": None, "transcript": None, "direction": {}, "scenes": [], "assets": "assets/manifest.json",
        "gates": {g: {"status": "open", "notes": ""} for g in "ABCDE"}, "renders": {}, "outputs": [], "qa": {}, "log": [],
    }
    if a.script:
        sp = Path(a.script).resolve()
        shutil.copy2(sp, work / "plan" / "script.txt")
        P["script"] = "plan/script.txt"
    # Hyperframes project: local GSAP (no CDN), the motion runtime, fonts, the hand sprite, a paper grain
    sh = work / "hf" / "shared"
    for f in ("gsap.min.js", "MotionPathPlugin.min.js", "CustomEase.min.js"):
        shutil.copy2(GSAP_DIR / f, sh / f)
    shutil.copy2(SKILL / "runtime" / "hp.js", sh / "hp.js")
    shutil.copy2(SKILL / "runtime" / "hp.css", sh / "hp.css")
    for f in (SKILL / "assets" / "fonts").iterdir():
        shutil.copy2(f, sh / "fonts" / f.name)
    shutil.copy2(SKILL / "assets" / "hand-pen" / "hand.png", sh / "hand.png")
    hand = load(SKILL / "assets" / "hand-pen" / "hand.json")
    (sh / "hand.js").write_text("window.HP_HAND = " + json.dumps({**hand, "src": "shared/hand.png"}) + ";\n", encoding="utf-8")
    if not (sh / "style.css").exists():
        shutil.copy2(SKILL / "templates" / "style.css", sh / "style.css")
    make_grain(sh / "grain.png")
    save(work / "assets" / "manifest.json", {"assets": [
        {"id": "hand", "file": "hf/shared/hand.png", "role": "pen hand sprite", "license": "user-supplied",
         "source": "hyper-pro assets/hand-pen", "notes": "single 2D sprite; tip anchor in hand.js"},
        {"id": "grain", "file": "hf/shared/grain.png", "role": "paper grain texture", "license": "original (generated)",
         "source": "hp.py init"}]})
    save_proj(work, P)
    print(f"[hp] project: {work}\n[hp] voice: {P['voice']['path']} ({dur:.2f}s{', excerpt ' + a.range if a.range else ''})")
    if not a.skip_transcribe:
        cmd = [sys.executable, SKILL / "scripts" / "audio" / "transcribe.py", dst, "--workdir", work]
        if a.glossary:
            cmd += ["--glossary", a.glossary]
        r = run(cmd, check=False)
        print(r.stdout[-1500:])
        if r.returncode != 0:
            print(r.stderr[-2000:])
            die("transcription failed (see above); fix and re-run with: python scripts/audio/transcribe.py <voice> --workdir <work>")
        P = proj(work)
        P["transcript"] = "transcript.json"
        log(P, "init + transcription")
        save_proj(work, P)
    print("[hp] next: read transcript.txt, correct misheard words in transcript.json, then: hp.py audio <work>")


def make_grain(path: Path, w=1920, h=1080, seed=5):
    import numpy as np
    from PIL import Image
    rng = np.random.default_rng(seed)
    n = rng.normal(0, 1, (h // 2, w // 2)).astype("float32")
    n = (n - n.min()) / (n.max() - n.min())
    a = (np.abs(n - 0.5) * 2) ** 2.2 * 90
    img = np.zeros((h // 2, w // 2, 4), "uint8")
    img[..., :3] = (n[..., None] * 255).astype("uint8")
    img[..., 3] = a.astype("uint8")
    Image.fromarray(img, "RGBA").resize((w, h), Image.NEAREST).save(path, optimize=True)


# ---------------------------------------------------------------------------------------------- audio
def pcm(path: Path, sr=16000, start=None, dur=None):
    import numpy as np
    cmd = ["ffmpeg", "-v", "error"]
    if start is not None:
        cmd += ["-ss", f"{start}"]
    cmd += ["-i", str(path)]
    if dur is not None:
        cmd += ["-t", f"{dur}"]
    cmd += ["-vn", "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"]
    r = subprocess.run(cmd, capture_output=True)
    return np.frombuffer(r.stdout, dtype="float32")


def cmd_audio(a):
    import numpy as np
    work = Path(a.work).resolve()
    P = proj(work)
    voice = work / P["voice"]["path"]
    x = pcm(voice)
    sr = 16000
    hop = int(0.05 * sr)
    n = len(x) // hop
    rms = np.sqrt(np.mean(x[: n * hop].reshape(n, hop) ** 2, axis=1) + 1e-12)
    db = 20 * np.log10(rms + 1e-9)
    floor = float(np.percentile(db, 10))
    speech_thr = floor + 12
    # silences from ffmpeg (the reference tool) and from the envelope
    r = run(["ffmpeg", "-v", "info", "-i", voice, "-af", "silencedetect=noise=-35dB:d=0.3", "-f", "null", "-"], quiet=True, check=False)
    sil = []
    st = None
    for line in r.stderr.splitlines():
        m = re.search(r"silence_start: ([\d.]+)", line)
        if m:
            st = float(m.group(1))
        m = re.search(r"silence_end: ([\d.]+)", line)
        if m and st is not None:
            sil.append([round(st, 3), round(float(m.group(1)), 3)])
            st = None
    words = words_of(work)
    # emphasis: words louder than their neighbourhood (local z-score of the envelope)
    emph = []
    for w in words:
        i0, i1 = int(w["start"] / 0.05), max(int(w["start"] / 0.05) + 1, int(w["end"] / 0.05))
        seg = db[i0:i1]
        if not len(seg):
            continue
        ctx = db[max(0, i0 - 60): i1 + 60]
        ctx = ctx[ctx > speech_thr]
        if len(ctx) < 5:
            continue
        z = (float(seg.max()) - float(ctx.mean())) / (float(ctx.std()) + 1e-6)
        if z > 1.2:
            emph.append({"i": w["i"], "text": w["text"], "t": round(w["start"], 3), "z": round(z, 2)})
    # narration segments: sentence-ish units split at pauses >= 0.35 s or sentence punctuation
    segs, cur = [], []
    for k, w in enumerate(words):
        cur.append(w)
        nxt = words[k + 1] if k + 1 < len(words) else None
        gap = (nxt["start"] - w["end"]) if nxt else 9
        if gap >= 0.35 or re.search(r"[.!?؟،,:]$", w["text"]) or not nxt:
            segs.append({"from": cur[0]["i"], "to": cur[-1]["i"], "start": round(cur[0]["start"], 3), "end": round(cur[-1]["end"], 3),
                         "pause_after": round(gap, 3) if nxt else None, "text": " ".join(c["text"] for c in cur)})
            cur = []
    dur = P["voice"]["duration"]
    analysis = {"duration": dur, "sample_rate_analysis": sr, "noise_floor_db": round(floor, 1), "peak_db": round(float(db.max()), 1),
                "clipping_samples": int(np.sum(np.abs(x) > 0.999)), "silences": sil,
                "speech_ratio": round(float(np.mean(db > speech_thr)), 3), "emphasis": emph,
                "envelope_db_50ms": [round(float(v), 1) for v in db]}
    save(work / "audio" / "analysis.json", analysis)
    save(work / "plan" / "timeline.json", {"note": "audio time -> narration segment; scenes and visual events are cued on word indices",
                                           "segments": segs})
    P["audio"] = {k: analysis[k] for k in ("noise_floor_db", "peak_db", "clipping_samples", "speech_ratio")}
    P["audio"]["silences"] = len(sil)
    P["audio"]["segments"] = len(segs)
    save_proj(work, P)
    print(f"[hp] {dur:.2f}s voice, {len(segs)} narration segments, {len(sil)} pauses >=0.3s, {len(emph)} emphasised words, "
          f"clipping samples: {analysis['clipping_samples']}")
    for s in segs:
        print(f"  {s['start']:7.2f}-{s['end']:7.2f}  w{s['from']}-w{s['to']}  {s['text']}")


def cmd_words(a):
    work = Path(a.work).resolve()
    ws = words_of(work)
    lo = a.from_ if a.from_ is not None else 0
    hi = a.to if a.to is not None else 10 ** 9
    print(" ".join(f"{w['i']}:{w['text']}@{w['start']:.2f}" for w in ws if lo <= w["i"] <= hi))


# ---------------------------------------------------------------------------------------------- scenes
def cmd_scene(a):
    work = Path(a.work).resolve()
    P = proj(work)
    if a.op == "add":
        if any(s["id"] == a.id for s in P["scenes"]):
            die(f"{a.id} exists")
        tr = {"type": "cut", "dur": 0}
        if a.transition and a.transition not in ("cut", "keep"):
            t, _, d = a.transition.partition(":")
            if t not in XFADES:
                die(f"unknown transition {t}; use one of: cut, {', '.join(sorted(XFADES))}")
            tr = {"type": t, "dur": float(d or 0.6)}
        P["scenes"].append({"id": a.id, "start": a.start, "end": a.end, "title": a.title or "", "treatment": a.treatment or "",
                            "transition_out": tr, "status": "planned", "keyframes": [], "diversity": {}})
        P["scenes"].sort(key=lambda s: s["start"])
        save_proj(work, P)
        print(f"[hp] added {a.id} {a.start}-{a.end}")
    elif a.op == "set":
        sc = next((x for x in P["scenes"] if x["id"] == a.id), None)
        if not sc:
            die(f"no scene {a.id}")
        k = P["scenes"].index(sc)
        if a.end is not None:          # moving a boundary moves the neighbour's start too: scenes keep tiling the voice
            sc["end"] = a.end
            if k + 1 < len(P["scenes"]):
                P["scenes"][k + 1]["start"] = a.end
        if a.start is not None:
            sc["start"] = a.start
            if k > 0:
                P["scenes"][k - 1]["end"] = a.start
        if a.transition and a.transition != "keep":
            t, _, d = a.transition.partition(":")
            sc["transition_out"] = {"type": "cut", "dur": 0} if t == "cut" else {"type": t, "dur": float(d or 0.6)}
        for f in ("title", "treatment"):
            if getattr(a, f):
                sc[f] = getattr(a, f)
        save_proj(work, P)
        print(f"[hp] {a.id}: {sc['start']}-{sc['end']} -> {sc['transition_out']['type']}; run hp.py sync")
    else:
        for s, c in zip(P["scenes"], scene_clips(P)):
            print(f"{s['id']}  {s['start']:7.2f}-{s['end']:7.2f}  clip {c['start']:.2f}-{c['end']:.2f}  {s['status']:<10} "
                  f"{s['treatment']:<22} -> {s['transition_out']['type']}  {s['title']}")


SCENE_TEMPLATE = (SKILL / "templates" / "scene.html")


def cmd_sync(a):
    work = Path(a.work).resolve()
    P = proj(work)
    if not P["scenes"]:
        die("no scenes yet (hp.py scene <work> add ...)")
    sc = P["scenes"]
    for k in range(len(sc) - 1):
        if abs(sc[k]["end"] - sc[k + 1]["start"]) > 1e-6:
            die(f"{sc[k]['id']} ends at {sc[k]['end']} but {sc[k+1]['id']} starts at {sc[k+1]['start']}: scenes must tile the voice")
    total = sc[-1]["end"]
    need = P["voice"]["duration"] + P["tail"]
    if total + 1e-6 < P["voice"]["duration"]:
        die(f"scenes end at {total:.2f}s but the voice lasts {P['voice']['duration']:.2f}s: no narration may be left without picture")
    if "TEMPLATE-UNSET" in (work / "hf" / "shared" / "style.css").read_text(encoding="utf-8"):
        die("hf/shared/style.css is still the template: invent this video's own style, then hp.py style <work> check")
    words = words_of(work)
    clips = scene_clips(P)
    info = {}
    for c in clips:
        ws = [[w["i"], round(w["start"], 3)] for w in words if c["start"] - 0.5 <= w["start"] <= c["end"] + 0.5]
        info[c["id"]] = {"start": c["start"], "dur": c["dur"], "words": ws}
    hfdir = work / "hf"
    (hfdir / "shared" / "scenes.js").write_text("window.HP_SCENES = " + json.dumps(info, ensure_ascii=False) + ";\n", encoding="utf-8")
    W, H, fps = P["canvas"]["w"], P["canvas"]["h"], P["canvas"]["fps"]
    hosts = "\n".join(
        f'      <div id="{c["id"]}" data-composition-id="{c["id"]}" data-composition-src="compositions/{c["id"]}.html" '
        f'data-start="{c["start"]}" data-duration="{c["dur"]}" data-track-index="{k + 1}" data-width="{W}" data-height="{H}"></div>'
        for k, c in enumerate(clips))
    voice_rel = "../" + P["voice"]["path"]
    shutil.copy2(work / P["voice"]["path"], hfdir / "assets" / ("voice" + Path(P["voice"]["path"]).suffix))
    index = (SKILL / "templates" / "index.html").read_text(encoding="utf-8")
    index = (index.replace("{{W}}", str(W)).replace("{{H}}", str(H)).replace("{{FPS}}", str(fps))
             .replace("{{DUR}}", f"{max(total, need):.4f}").replace("{{HOSTS}}", hosts)
             .replace("{{VOICE}}", "assets/voice" + Path(P["voice"]["path"]).suffix)
             .replace("{{VOICE_DUR}}", f"{P['voice']['duration']:.4f}"))
    (hfdir / "index.html").write_text(index, encoding="utf-8")
    made = []
    for c in clips:
        f = hfdir / "compositions" / f"{c['id']}.html"
        if not f.exists():
            f.write_text(SCENE_TEMPLATE.read_text(encoding="utf-8").replace("{{ID}}", c["id"]).replace("{{W}}", str(W)).replace("{{H}}", str(H)), encoding="utf-8")
            made.append(c["id"])
    # the newest runtime/style files from the skill (never the project's own style.css)
    shutil.copy2(SKILL / "runtime" / "hp.js", hfdir / "shared" / "hp.js")
    shutil.copy2(SKILL / "runtime" / "hp.css", hfdir / "shared" / "hp.css")
    save_proj(work, P)
    print(f"[hp] synced {len(clips)} scenes ({total:.2f}s){'; new scene files: ' + ', '.join(made) if made else ''}")


# ---------------------------------------------------------------------------------------------- keyframes / check / render
def pick(P, ids):
    if not ids:
        return P["scenes"]
    out = [s for s in P["scenes"] if s["id"] in ids]
    if len(out) != len(ids):
        die(f"unknown scene id in {ids}")
    return out


def cmd_keyframes(a):
    work = Path(a.work).resolve()
    P = proj(work)
    clips = {c["id"]: c for c in scene_clips(P)}
    for s in pick(P, a.ids):
        c = clips[s["id"]]
        if a.at:
            ts = [float(v) for v in a.at.split(",")]
        else:
            ts = s.get("keyframes") or [c["start"] + c["dur"] * f for f in (0.35, 0.7, 0.97)]
        lo, hi = s["start"] + c["d_in"] / 2, s["end"] - c["d_out"] / 2
        for t in ts:
            if not lo <= t <= hi:
                print(f"[hp] warning: {s['id']} keyframe {t}s is inside a transition handle ({lo:.2f}-{hi:.2f} is clean): the preview page overlaps the next scene there")
        out = work / "keyframes" / s["id"]
        if out.exists() and not a.keep:
            shutil.rmtree(out)
        hf("snapshot", work / "hf", "--at", ",".join(f"{t:.3f}" for t in ts), "--no-end", "-o", out, "--keep")
        print(f"[hp] {s['id']}: {len(ts)} keyframe(s) in {out}")
        sheet(sorted(out.glob("*.png")), out / "sheet.png", [f"{s['id']} {Path(p).stem}" for p in sorted(out.glob("at-*.png"))])


def sheet(files, dst: Path, labels=None, cols=3, width=640):
    from PIL import Image, ImageDraw
    files = [Path(f) for f in files if Path(f).name != dst.name]
    if not files:
        return
    ims = [Image.open(f).convert("RGB") for f in files]
    h = int(width * ims[0].height / ims[0].width)
    rows = (len(ims) + cols - 1) // cols
    out = Image.new("RGB", (cols * width, rows * (h + 26)), "#111")
    d = ImageDraw.Draw(out)
    for k, im in enumerate(ims):
        x, y = (k % cols) * width, (k // cols) * (h + 26)
        out.paste(im.resize((width, h)), (x, y + 26))
        d.text((x + 6, y + 6), (labels[k] if labels and k < len(labels) else files[k].stem), fill="#fff")
    out.save(dst)


def cmd_check(a):
    work = Path(a.work).resolve()
    P = proj(work)
    clips = {c["id"]: c for c in scene_clips(P)}
    bad = 0
    for s in pick(P, a.ids):
        c = clips[s["id"]]
        # the scene's own narration span: the transition handles overlap the neighbour scene in the preview page
        r = hf("check", work / "hf", "--range", f"{s['start'] + c['d_in'] / 2:.3f},{s['end'] - c['d_out'] / 2 - 0.01:.3f}", "--json", check=False, quiet=True)
        try:
            rep = json.loads(r.stdout[r.stdout.index("{"):])
        except Exception:
            print(r.stdout[-2000:], r.stderr[-2000:])
            die(f"{s['id']}: hyperframes check produced no JSON")
        errs, warns = [], []
        for sec in ("lint", "runtime", "layout", "motion", "contrast", "craft", "audio"):
            v = rep.get(sec) or {}
            for f in (v.get("findings") or []):
                (errs if f.get("severity") == "error" else warns if f.get("severity") == "warning" else []).append(
                    f"{sec}:{f.get('code')} {f.get('selector', '')} @{f.get('time', '')} {f.get('message', '')[:90]}")
        bad += len(errs)
        print(f"[hp] {s['id']}: {len(errs)} error(s), {len(warns)} warning(s)")
        for e in errs:
            print("   ERROR", e)
        for w in warns[:12]:
            print("   warn ", w)
        s.setdefault("check", {})
        s["check"] = {"errors": len(errs), "warnings": len(warns), "at": time.strftime("%H:%M:%S")}
    save_proj(work, P)
    if bad:
        sys.exit(1)


def scene_hash(work: Path, sid: str, clip: dict) -> str:
    hfdir = work / "hf"
    html = (hfdir / "compositions" / f"{sid}.html").read_text(encoding="utf-8")
    h = hashlib.sha256(html.encode("utf-8"))
    h.update(json.dumps(clip, sort_keys=True).encode())
    for f in ("hp.js", "hp.css", "style.css", "hand.js", "scenes.js"):
        p = hfdir / "shared" / f
        if p.exists():
            txt = p.read_text(encoding="utf-8")
            if f == "scenes.js":            # only this scene's timing matters
                m = re.search(r'"%s":\s*\{.*?\]\]\}' % re.escape(sid), txt)
                txt = m.group(0) if m else ""
            h.update(txt.encode("utf-8"))
    for ref in sorted(set(re.findall(r'(?:src|href)=["\']([^"\']+)["\']|url\(["\']?([^"\')]+)', html))):
        rel = ref[0] or ref[1]
        p = (hfdir / rel).resolve() if not rel.startswith(("http", "data:")) else None
        if p and p.exists() and p.is_file():
            h.update(sha256(p).encode())
    return h.hexdigest()[:16]


def cmd_render(a):
    work = Path(a.work).resolve()
    P = proj(work)
    clips = {c["id"]: c for c in scene_clips(P)}
    fps = P["canvas"]["fps"]
    for s in pick(P, a.ids):
        c = clips[s["id"]]
        hsh = scene_hash(work, s["id"], c)
        out = work / "renders" / f"{s['id']}.mp4"
        prev = P["renders"].get(s["id"], {})
        if out.exists() and prev.get("hash") == hsh and not a.force and prev.get("quality") == ("draft" if a.draft else "looks"):
            print(f"[hp] {s['id']}: unchanged, kept {out.name}")
            continue
        if not a.skip_check:             # no errors reach a render: the pen audit, the pen schedule, layout, runtime
            r = hf("check", work / "hf", "--range", f"{s['start'] + c['d_in'] / 2:.3f},{s['end'] - c['d_out'] / 2 - 0.01:.3f}", "--json", check=False, quiet=True)
            try:
                rep = json.loads(r.stdout[r.stdout.index("{"):])
                errs = [f"{sec}:{f.get('code')} {f.get('message', '')[:120]}" for sec in ("lint", "runtime", "layout", "motion", "contrast", "audio")
                        for f in ((rep.get(sec) or {}).get("findings") or []) if f.get("severity") == "error"]
            except Exception:
                errs = ["hyperframes check gave no report"]
            if errs:
                print(f"[hp] {s['id']}: NOT rendered, the check has {len(errs)} error(s):")
                for e in errs[:8]:
                    print("    ", e)
                s["status"] = "check-failed"
                save_proj(work, P)
                continue
        t0 = time.time()
        hf("render", work / "hf", "-c", f"compositions/{s['id']}.html", "-o", out, "--fps", str(fps),
           "--quality", "draft" if a.draft else "looks", "--workers", str(a.workers))
        info = ffprobe(out)
        v = next(x for x in info["streams"] if x["codec_type"] == "video")
        got = float(info["format"]["duration"])
        ok = abs(got - c["dur"]) <= 1.5 / fps
        P["renders"][s["id"]] = {"hash": hsh, "file": f"renders/{out.name}", "dur": round(got, 4), "want": c["dur"],
                                 "size": f"{v['width']}x{v['height']}", "fps": v["r_frame_rate"], "ok": ok,
                                 "quality": "draft" if a.draft else "looks", "seconds": round(time.time() - t0, 1)}
        s["status"] = "rendered" if ok else "render-mismatch"
        save_proj(work, P)
        print(f"[hp] {s['id']}: {got:.3f}s (want {c['dur']:.3f}) {v['width']}x{v['height']} in {time.time() - t0:.0f}s {'OK' if ok else 'LENGTH MISMATCH'}")


# ---------------------------------------------------------------------------------------------- assemble
def cmd_assemble(a):
    work = Path(a.work).resolve()
    P = proj(work)
    clips = scene_clips(P)
    for c in clips:
        r = P["renders"].get(c["id"])
        if not r or not (work / r["file"]).exists():
            die(f"{c['id']} is not rendered (hp.py render)")
        if r.get("hash") != scene_hash(work, c["id"], c):
            die(f"{c['id']} changed since it was rendered: re-render it first")
    fps = P["canvas"]["fps"]
    inputs, chain, label = [], [], "[0:v]"
    for k, c in enumerate(clips):
        inputs += ["-i", work / P["renders"][c["id"]]["file"]]
    for k in range(1, len(clips)):
        prev_scene = P["scenes"][k - 1]
        tr = prev_scene["transition_out"]
        nxt = f"[{k}:v]"
        outl = f"[v{k}]"
        if tr["type"] == "cut" or tr["dur"] <= 0:
            chain.append(f"{label}{nxt}concat=n=2:v=1:a=0{outl}")
        else:
            off = prev_scene["end"] - tr["dur"] / 2
            chain.append(f"{label}{nxt}xfade=transition={tr['type']}:duration={tr['dur']}:offset={off:.4f}{outl}")
        label = outl
    vlabel = label
    fc = ";".join(chain + [f"{vlabel}fps={fps},format=yuv420p[vout]"]) if chain else f"[0:v]fps={fps},format=yuv420p[vout]"
    voice = work / P["voice"]["path"]
    n = len([o for o in P["outputs"]]) + 1
    out = work / "master" / f"{P['name']}_v{n}.mp4"
    acodec = ["-c:a", "copy"] if P["voice"].get("codec") == "aac" else ["-c:a", "aac", "-b:a", "320k"]
    run(["ffmpeg", "-v", "error", "-y", *inputs, "-i", voice, "-filter_complex", fc, "-map", "[vout]", "-map", f"{len(clips)}:a",
         "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-r", str(fps), *acodec, "-movflags", "+faststart", out])
    info = ffprobe(out)
    P["outputs"].append({"file": f"master/{out.name}", "made": time.strftime("%Y-%m-%d %H:%M:%S"), "duration": float(info["format"]["duration"])})
    log(P, f"assembled {out.name}")
    save_proj(work, P)
    print(f"[hp] master: {out} ({float(info['format']['duration']):.2f}s)")


# ---------------------------------------------------------------------------------------------- QA
def video_gray(path: Path, w=192, h=108):
    import numpy as np
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-vf", f"scale={w}:{h},format=gray", "-f", "rawvideo", "-"], capture_output=True)
    a = np.frombuffer(r.stdout, dtype="uint8")
    return a.reshape(-1, h, w).astype("float32")


def cmd_qa(a):
    import numpy as np
    work = Path(a.work).resolve()
    P = proj(work)
    if a.video:
        vid = Path(a.video).resolve()
    else:
        if not P["outputs"]:
            die("nothing assembled yet")
        vid = work / P["outputs"][-1]["file"]
    fps = P["canvas"]["fps"]
    rep = {"video": str(vid), "hard_failures": [], "warnings": [], "checks": {}}
    info = ffprobe(vid)
    v = next((x for x in info["streams"] if x["codec_type"] == "video"), None)
    au = next((x for x in info["streams"] if x["codec_type"] == "audio"), None)
    want_len = P["scenes"][-1]["end"]
    num, den = (int(x) for x in v["r_frame_rate"].split("/"))
    got_fps = num / den
    dur = float(info["format"]["duration"])
    rep["checks"]["media"] = {"size": f"{v['width']}x{v['height']}", "fps": round(got_fps, 3), "duration": round(dur, 3),
                              "expected_duration": want_len, "audio": bool(au), "audio_codec": au and au["codec_name"]}
    if (v["width"], v["height"]) != (P["canvas"]["w"], P["canvas"]["h"]):
        rep["hard_failures"].append(f"size {v['width']}x{v['height']} != canvas")
    if abs(got_fps - fps) > 0.01:
        rep["hard_failures"].append(f"fps {got_fps} != {fps}")
    if abs(dur - want_len) > 2.0 / fps:
        rep["hard_failures"].append(f"duration {dur:.3f}s != {want_len:.3f}s")
    if not au:
        rep["hard_failures"].append("no audio stream")
    # audio integrity: the master's audio must BE the user's voice: same samples, no drift, nothing missing
    voice = work / P["voice"]["path"]
    if au:
        m1 = run(["ffmpeg", "-v", "error", "-i", vid, "-map", "0:a", "-c", "copy", "-f", "md5", "-"], quiet=True, check=False).stdout.strip()
        m2 = run(["ffmpeg", "-v", "error", "-i", voice, "-map", "0:a", "-c", "copy", "-f", "md5", "-"], quiet=True, check=False).stdout.strip()
        A, B = pcm(vid, 8000), pcm(voice, 8000)
        n = min(len(A), len(B))
        lags, holes = [], []
        for c in (0.15, 0.5, 0.85):
            mid = int(n * c)
            seg = B[max(0, mid - 4000): mid + 4000]
            win = A[max(0, mid - 4800): mid + 4800]
            if len(seg) < 100 or len(win) < len(seg):
                continue
            cc = np.correlate(win, seg, "valid")
            lags.append(round((int(np.argmax(cc)) - (len(win) - len(seg)) // 2) / 8.0, 2))
        sec = 8000
        for i in range(n // sec):
            ra = float(np.sqrt(np.mean(A[i * sec:(i + 1) * sec] ** 2)) + 1e-9)
            rb = float(np.sqrt(np.mean(B[i * sec:(i + 1) * sec] ** 2)) + 1e-9)
            if rb > 0.01 and ra < rb * 0.3:
                holes.append(i)
        rep["checks"]["audio"] = {"bit_identical_stream": bool(m1 and m1 == m2), "lag_ms": lags, "missing_seconds": holes,
                                  "voice_seconds": round(len(B) / 8000, 2), "master_audio_seconds": round(len(A) / 8000, 2)}
        if holes:
            rep["hard_failures"].append(f"voice missing/attenuated at seconds {holes[:10]}")
        if lags and max(abs(l) for l in lags) > 45:
            rep["hard_failures"].append(f"audio drift {lags} ms")
        if len(A) / 8000 + 0.05 < len(B) / 8000:
            rep["hard_failures"].append("master audio shorter than the voice")
    # motion critic: per-frame change over the WHOLE video (not a few stills)
    G = video_gray(vid)
    diff = np.abs(np.diff(G, axis=0)).mean(axis=(1, 2))
    lum = G.mean(axis=(1, 2))
    clips = scene_clips(P)
    trans = [(P["scenes"][k]["end"] - P["scenes"][k]["transition_out"]["dur"] / 2 - 0.1,
              P["scenes"][k]["end"] + P["scenes"][k]["transition_out"]["dur"] / 2 + 0.1) for k in range(len(P["scenes"]) - 1)]
    def in_trans(t):
        return any(a0 <= t <= a1 for a0, a1 in trans)
    jumps, flick = [], []
    for i in range(2, len(diff) - 2):
        t = (i + 1) / fps
        loc = np.median(diff[max(0, i - 15): i + 15]) + 0.4
        if diff[i] > max(6.0, 6 * loc) and diff[i - 1] < diff[i] / 3 and diff[i + 1] < diff[i] / 3 and not in_trans(t):
            jumps.append(round(t, 2))
        if diff[i] > 3 and diff[i + 1] > 3 and np.abs(G[i + 2] - G[i]).mean() < 0.25 * min(diff[i], diff[i + 1]) and not in_trans(t):
            flick.append(round(t, 2))
    env = load(work / "audio" / "analysis.json")["envelope_db_50ms"] if (work / "audio" / "analysis.json").exists() else []
    speech_thr = (load(work / "audio" / "analysis.json")["noise_floor_db"] + 12) if env else None
    frozen, run_start = [], None
    for i, d in enumerate(np.append(diff, 99)):
        if d < 0.05:
            run_start = i if run_start is None else run_start
        else:
            if run_start is not None and (i - run_start) / fps >= 2.5:
                t0, t1 = run_start / fps, i / fps
                talk = 0
                if env:
                    seg = env[int(t0 / 0.05): int(t1 / 0.05)]
                    talk = sum(1 for x in seg if x > speech_thr) * 0.05
                if talk > 1.5:
                    frozen.append([round(t0, 2), round(t1, 2), round(talk, 1)])
            run_start = None
    blank = [round(i / fps, 2) for i in range(len(lum)) if (lum[i] < 4 or lum[i] > 252) and i % fps == 0]
    rep["checks"]["motion"] = {"frames": int(len(G)), "jumps_at": jumps[:40], "flicker_at": flick[:40],
                               "frozen_while_talking": frozen, "blank_frames_at": blank[:40],
                               "mean_change": round(float(diff.mean()), 3)}
    for t in jumps[:10]:
        rep["warnings"].append(f"position jump at {t}s")
    for t in flick[:10]:
        rep["warnings"].append(f"flicker at {t}s")
    for f in frozen:
        rep["warnings"].append(f"picture frozen {f[0]}-{f[1]}s while {f[2]}s of narration plays")
    # per-scene activity, so a scene that never moves is visible
    act = {}
    for c in clips:
        i0, i1 = int(max(0, c["start"]) * fps), int(c["end"] * fps)
        act[c["id"]] = round(float(diff[i0:i1].mean()) if i1 > i0 else 0, 3)
    rep["checks"]["scene_activity"] = act
    # contact sheets: every scene's keyframes + a strip around every transition
    qa = work / "qa"
    qa.mkdir(exist_ok=True)
    stamp = vid.stem
    frames_dir = qa / f"{stamp}_frames"
    if frames_dir.exists():
        shutil.rmtree(frames_dir)
    frames_dir.mkdir()
    shots = []
    for s, c in zip(P["scenes"], clips):
        ts = s.get("keyframes") or [s["start"] + (s["end"] - s["start"]) * f for f in (0.3, 0.65, 0.95)]
        shots += [(t, f"{s['id']} {t:.2f}s") for t in ts]
    for k in range(len(P["scenes"]) - 1):
        e = P["scenes"][k]["end"]
        shots += [(e + d, f"T{k+1} {e + d:.2f}s") for d in (-0.5, -0.2, 0.0, 0.2, 0.5)]
    files, labels = [], []
    for j, (t, lab) in enumerate(shots):
        f = frames_dir / f"{j:03d}.png"
        run(["ffmpeg", "-v", "error", "-y", "-ss", f"{max(0, t):.3f}", "-i", vid, "-frames:v", "1", "-vf", "scale=640:-1", f], quiet=True, check=False)
        if f.exists():
            files.append(f)
            labels.append(lab)
    nk = sum(len(s.get("keyframes") or [0, 0, 0]) for s in P["scenes"])
    sheet(files[:nk], qa / f"{stamp}_scenes.png", labels[:nk], cols=3)
    if len(files) > nk:
        sheet(files[nk:], qa / f"{stamp}_transitions.png", labels[nk:], cols=5, width=384)
    rep["sheets"] = [str(qa / f"{stamp}_scenes.png"), str(qa / f"{stamp}_transitions.png")]
    rep["note"] = ("The motion critic measures change between EVERY frame (jumps, flicker, frozen picture while talking). "
                   "Sheets are for looking; they do not prove smoothness on their own.")
    save(qa / f"{stamp}_report.json", rep)
    P["qa"][stamp] = {"hard_failures": rep["hard_failures"], "warnings": len(rep["warnings"]), "report": f"qa/{stamp}_report.json"}
    save_proj(work, P)
    print(json.dumps({k: rep[k] for k in ("hard_failures", "warnings")}, ensure_ascii=False, indent=1))
    print(json.dumps(rep["checks"], ensure_ascii=False)[:1500])
    print("[hp] sheets:", *rep["sheets"])
    if rep["hard_failures"]:
        sys.exit(1)


# ---------------------------------------------------------------------------------------------- assets
COMMONS = "https://commons.wikimedia.org/w/api.php"
UA = {"User-Agent": "hyper-pro/1.0 (local video production; licence checks)"}
OK_LICENSES = ("cc0", "public domain", "pd", "cc by ", "cc-by ", "cc by-sa", "cc-by-sa")


def http_json(url, params):
    import urllib.parse
    import urllib.request
    q = url + "?" + urllib.parse.urlencode(params)
    with urllib.request.urlopen(urllib.request.Request(q, headers=UA), timeout=40) as r:
        return json.loads(r.read().decode("utf-8"))


def http_text(url):
    return http_bytes(url).decode("utf-8", errors="replace")


def http_bytes(url):
    import urllib.request
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return r.read()


def strip_html(s):
    return re.sub(r"<[^>]+>", "", s or "").strip()


def licence_class(name: str) -> str:
    n = (name or "").lower()
    if "nc" in n.split("-") or "noncommercial" in n or "-nd" in n or " nd" in n or "noderiv" in n:
        return "rejected"
    if n.startswith("cc0") or "public domain" in n or n.startswith("pd"):
        return "free"
    if "by-sa" in n:
        return "share-alike"
    if n.startswith("cc by") or n.startswith("cc-by"):
        return "attribution"
    return "unknown"


def cmd_assets(a):
    work = Path(a.work).resolve()
    man_p = work / "assets" / "manifest.json"
    man = load(man_p) if man_p.exists() else {"assets": []}
    if a.op == "search" and a.src == "openclipart":
        import urllib.parse
        html = http_text("https://openclipart.org/search/?query=" + urllib.parse.quote(a.query))
        seen = []
        for cid, slug in re.findall(r'href="/detail/(\d+)/([a-z0-9-]+)"', html):
            if cid not in [x[0] for x in seen]:
                seen.append((cid, slug))
        for cid, slug in seen[: a.n]:
            print(f"free         openclipart {cid:<8} {slug}   (public domain; fetch --from openclipart --title {cid})")
        return
    if a.op == "fetch" and a.src == "openclipart":
        cid = re.sub(r"\D", "", a.title or "")
        if not cid:
            die("--title must be the Openclipart clip number")
        page = http_text(f"https://openclipart.org/detail/{cid}")
        if "Public Domain" not in page:
            die(f"clip {cid}: the page does not say Public Domain; check it by hand")
        title = re.search(r"<title>(.*?)</title>", page, re.S)
        author = re.search(r'href="/artist/([^"/]+)"', page)
        dst = work / "assets" / "raw" / f"{a.id}.svg"
        dst.write_bytes(http_bytes(f"https://openclipart.org/download/{cid}"))
        rec = {"id": a.id, "file": str(dst.relative_to(work)).replace(chr(92), "/"), "role": a.role or "",
               "source": f"https://openclipart.org/detail/{cid}", "title": strip_html(title.group(1)) if title else cid,
               "license": "Public Domain (Openclipart)", "licence_class": "free", "author": author.group(1) if author else "",
               "attribution_required": False, "format": "svg", "fetched": time.strftime("%Y-%m-%d")}
        man["assets"] = [x for x in man["assets"] if x["id"] != a.id] + [rec]
        save(man_p, man)
        print(f"[hp] {a.id}: {dst.name} ({dst.stat().st_size // 1024} KB, public domain) from Openclipart #{cid}")
        return
    if a.op == "search":
        q = a.query + ({"svg": " filetype:drawing", "bitmap": " filetype:bitmap"}.get(a.type, ""))
        d = http_json(COMMONS, {"action": "query", "generator": "search", "gsrsearch": q, "gsrnamespace": 6, "gsrlimit": a.n,
                                "prop": "imageinfo", "iiprop": "url|size|mime|extmetadata", "format": "json",
                                "iiextmetadatafilter": "LicenseShortName|Artist|AttributionRequired|LicenseUrl"})
        rows = []
        for p in (d.get("query", {}).get("pages", {}) or {}).values():
            ii = p["imageinfo"][0]
            m = ii.get("extmetadata", {})
            lic = m.get("LicenseShortName", {}).get("value", "")
            cls = licence_class(lic)
            if cls == "rejected" and not a.all:
                continue
            rows.append((cls, p["title"], ii["mime"], ii["width"], ii["height"], lic, strip_html(m.get("Artist", {}).get("value", ""))[:40]))
        for r in sorted(rows, key=lambda r: ["free", "attribution", "share-alike", "unknown", "rejected"].index(r[0])):
            print(f"{r[0]:<12} {r[1][:70]:<70} {r[2]:<14} {r[3]}x{r[4]}  {r[5]}  {r[6]}")
        return
    if a.op == "fetch":
        import urllib.request
        prm = {"action": "query", "titles": a.title, "prop": "imageinfo", "iiprop": "url|size|mime|extmetadata", "format": "json",
               "iiextmetadatafilter": "LicenseShortName|Artist|AttributionRequired|LicenseUrl|UsageTerms"}
        if a.width:
            prm["iiurlwidth"] = a.width
        d = http_json(COMMONS, prm)
        if "query" not in d:
            die(f"Commons answered: {json.dumps(d.get('error', d))[:300]}")
        p = next(iter(d["query"]["pages"].values()))
        if "imageinfo" not in p:
            die(f"not found: {a.title}")
        ii = p["imageinfo"][0]
        m = ii.get("extmetadata", {})
        lic = m.get("LicenseShortName", {}).get("value", "")
        cls = licence_class(lic)
        if cls in ("rejected", "unknown"):
            die(f"licence '{lic}' is {cls}: not usable without checking by hand")
        # --width asks Commons for a scaled rendition (a PNG for SVG files): smaller and rarely rate-limited
        url = ii["thumburl"] if a.width and ii.get("thumburl") else ii["url"]
        ext = Path(url.split("?")[0]).suffix.lower() or (".svg" if ii["mime"] == "image/svg+xml" else ".png")
        dst = work / "assets" / "raw" / f"{a.id}{ext}"
        import urllib.error
        for attempt in range(4):          # Wikimedia rate-limits bursts (HTTP 429): back off politely
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
                    dst.write_bytes(r.read())
                break
            except urllib.error.HTTPError as e:
                if e.code != 429 or attempt == 3:
                    die(f"download failed ({e.code}) for {url}")
                wait = int(e.headers.get("Retry-After") or 0) or 8 * (attempt + 1)
                print(f"[hp] rate-limited, waiting {wait}s")
                time.sleep(wait)
        rec = {"id": a.id, "file": str(dst.relative_to(work)).replace("\\", "/"), "role": a.role or "", "source": ii.get("descriptionurl", url),
               "title": p["title"], "license": lic, "licence_class": cls, "license_url": m.get("LicenseUrl", {}).get("value", ""),
               "author": strip_html(m.get("Artist", {}).get("value", "")), "attribution_required": cls != "free",
               "size": [ii["width"], ii["height"]], "format": ext.lstrip("."), "fetched": time.strftime("%Y-%m-%d")}
        man["assets"] = [x for x in man["assets"] if x["id"] != a.id] + [rec]
        save(man_p, man)
        print(f"[hp] {a.id}: {dst.name} ({lic}, {cls}) by {rec['author'][:50]}")
        return
    if a.op == "add":
        src = Path(a.file).resolve()
        dst = work / "hf" / "assets" / src.name if not str(src).startswith(str(work)) else src
        if dst != src:
            shutil.copy2(src, dst)
        rec = {"id": a.id, "file": str(dst.relative_to(work)).replace("\\", "/"), "role": a.role or "", "source": a.source or "original",
               "license": a.license or "original (made for this project)", "licence_class": "free" if not a.license else licence_class(a.license),
               "author": a.author or "hyper-pro", "attribution_required": bool(a.license and licence_class(a.license) != "free")}
        man["assets"] = [x for x in man["assets"] if x["id"] != a.id] + [rec]
        save(man_p, man)
        print(f"[hp] registered {a.id}")
        return
    if a.op == "prep":
        from PIL import Image
        rec = next((x for x in man["assets"] if x["id"] == a.id), None)
        if not rec:
            die(f"no asset {a.id}")
        src = work / rec["file"]
        if src.suffix == ".svg":
            dst = work / "hf" / "assets" / src.name
            shutil.copy2(src, dst)
        else:
            im = Image.open(src).convert("RGBA")
            if a.key:
                import numpy as np
                col, _, tol = a.key.partition(":")
                c = np.array([int(col.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4)], "float32")
                arr = np.array(im).astype("float32")
                dist = np.sqrt(((arr[..., :3] - c) ** 2).sum(-1))
                t = float(tol or 30)
                arr[..., 3] = np.clip((dist - t) / t, 0, 1) * arr[..., 3]
                im = Image.fromarray(arr.astype("uint8"), "RGBA")
            if a.trim:
                bb = im.getbbox()
                if bb:
                    im = im.crop(bb)
            if a.max and max(im.size) > a.max:
                k = a.max / max(im.size)
                im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
            dst = work / "hf" / "assets" / f"{a.id}.{a.fmt}"
            im.save(dst, quality=92) if a.fmt == "webp" else im.save(dst, optimize=True)
            rec["prepared_size"] = list(im.size)
        rec["prepared"] = str(dst.relative_to(work)).replace("\\", "/")
        save(man_p, man)
        print(f"[hp] {a.id} -> {rec['prepared']}")
        return
    if a.op == "inline":
        rec = next((x for x in man["assets"] if x["id"] == a.id), None)
        if not rec or not rec["file"].endswith(".svg"):
            die(f"{a.id}: inline needs an SVG asset (fetch it without --width)")
        out = work / "hf" / "assets" / f"{a.id}.inline.svg"
        out.write_text(svg_inline((work / rec["file"]).read_text(encoding="utf-8"), a.prefix or a.id), encoding="utf-8")
        rec["inline"] = str(out.relative_to(work)).replace(chr(92), "/")
        save(man_p, man)
        print(f"[hp] {a.id}: paste {out} into the scene (inside a layer) and S.draw() it: the pen outlines and colours every part")
        return
    if a.op == "credits":
        lines = ["# Credits and licences", ""]
        for x in man["assets"]:
            lines.append(f"- **{x['id']}** ({x.get('role', '')}): {x.get('title', x['file'])} | {x['license']} | {x.get('author', '')} | {x.get('source', '')}")
        (work / "CREDITS.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
        need = [x["id"] for x in man["assets"] if x.get("attribution_required")]
        print(f"[hp] CREDITS.md written; attribution required for: {', '.join(need) or 'none'}")


# ---------------------------------------------------------------------------------------------- style registry (no repeated styles)
REGISTRY = SKILL / "style-registry.json"


def style_print(css: str) -> dict:
    root = re.search(r":root\s*\{(.*?)\}", css, re.S)
    body = root.group(1) if root else css

    def prop(name):
        m = re.search(r"--%s\s*:\s*['\"]?([^;'\"]+)['\"]?\s*;" % re.escape(name), body)
        return m.group(1).strip().lower() if m else ""
    fonts = {}
    for m in re.finditer(r"--(font-[\w-]+)\s*:\s*([^;]+);", body):
        fonts[m.group(1)] = m.group(2).split(",")[0].strip().strip("'\"").lower()
    palette = sorted(set(h.lower() for h in re.findall(r"#[0-9a-fA-F]{6}\b", body)))
    return {"name": prop("style-name"), "surface": prop("surface-kind"), "line": prop("line-kind"), "fonts": fonts, "palette": palette}


def _rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def style_repeats(new: dict, old: dict) -> list:
    why = []
    if new["name"] and new["name"] == old.get("name"):
        why.append("same style name")
    if new["surface"] and new["surface"] == old.get("surface") and new["line"] == old.get("line"):
        why.append(f"same surface + line ({new['surface']}, {new['line']})")
    nf = (new["fonts"].get("font-ar-head"), new["fonts"].get("font-ar-body"))
    of = (old.get("fonts", {}).get("font-ar-head"), old.get("fonts", {}).get("font-ar-body"))
    if nf[0] and nf == of:
        why.append(f"same Arabic font pair {nf}")
    def chroma(pal):          # inks and papers are near-black / near-white everywhere: compare the accents
        out = []
        for c in pal:
            r, g, b = _rgb(c)
            lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
            if 0.1 < lum < 0.88 and max(r, g, b) - min(r, g, b) > 28:
                out.append(c)
        return out
    na, oa = chroma(new["palette"]), chroma(old.get("palette", []))
    if len(na) >= 2 and oa:
        near = sum(1 for c in na if any(sum((x - y) ** 2 for x, y in zip(_rgb(c), _rgb(d))) ** 0.5 < 26 for d in oa))
        if near / len(na) >= 0.6:
            why.append(f"accent palette {near}/{len(na)} colours match")
    return why


def cmd_style(a):
    work = Path(a.work).resolve()
    css = (work / "hf" / "shared" / "style.css").read_text(encoding="utf-8")
    if "TEMPLATE-UNSET" in css:
        die("style.css is still the template: invent this video's own style first (references/creative-direction.md)")
    new = style_print(css)
    missing = [k for k in ("name", "surface", "line") if not new[k]]
    if missing or len(new["palette"]) < 3 or not new["fonts"]:
        die(f"style.css needs --style-name, --surface-kind, --line-kind, >=3 hex colours and --font-* families (missing: {missing})")
    reg = load(REGISTRY) if REGISTRY.exists() else {"styles": []}
    P = proj(work)
    clashes = []
    for old in reg["styles"]:
        if old.get("work") == str(work):
            continue
        w = style_repeats(new, old)
        if w:
            clashes.append(f"{old.get('name')} ({old.get('project')}): " + "; ".join(w))
    if a.op == "check":
        print(json.dumps(new, ensure_ascii=False))
        if clashes:
            print("[hp] this style repeats an earlier video:\n  " + "\n  ".join(clashes))
            sys.exit(1)
        print(f"[hp] style '{new['name']}' is new (checked against {len(reg['styles'])} earlier styles)")
    else:
        if clashes and not a.force:
            print("\n".join(clashes))
            die("not registered: the style repeats an earlier one (use --force only if the user asked for that style)")
        reg["styles"] = [x for x in reg["styles"] if x.get("work") != str(work)] + [
            {**new, "project": P["name"], "work": str(work), "date": time.strftime("%Y-%m-%d")}]
        save(REGISTRY, reg)
        P["direction"]["style_registered"] = time.strftime("%Y-%m-%d %H:%M")
        save_proj(work, P)
        print(f"[hp] registered '{new['name']}' ({len(reg['styles'])} styles on record)")


# ---------------------------------------------------------------------------------------------- fonts (Google Fonts, OFL, local copies)
def cmd_fonts(a):
    import urllib.parse
    import urllib.request
    work = Path(a.work).resolve()
    fdir = work / "hf" / "shared" / "fonts"
    css_p = fdir / "fonts.css"
    have = css_p.read_text(encoding="utf-8") if css_p.exists() else ""
    if f"font-family: '{a.family}'" in have:
        print(f"[hp] {a.family} is already installed")
        return
    ua = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"}
    css = None
    for w in (a.weights, "400"):
        url = "https://fonts.googleapis.com/css2?family=" + urllib.parse.quote(a.family) + ":wght@" + w + "&display=block"
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=ua), timeout=40) as r:
                css = r.read().decode("utf-8")
            break
        except Exception as e:
            print(f"[hp] {a.family} weights {w}: {e}")
    if not css:
        die(f"Google Fonts has no family '{a.family}' (check the exact name on fonts.google.com)")
    out, n = [], 0
    stem = re.sub(r"[^A-Za-z0-9]", "", a.family)
    for blk in re.findall(r"@font-face\s*\{.*?\}", css, re.S):
        m = re.search(r"url\((https://[^)]+\.woff2)\)", blk)
        if not m:
            continue
        wt = re.search(r"font-weight:\s*(\d+)", blk).group(1)
        fn = f"{stem}-{wt}-{n:02d}.woff2"
        with urllib.request.urlopen(urllib.request.Request(m.group(1), headers=ua), timeout=60) as r:
            (fdir / fn).write_bytes(r.read())
        out.append(blk.replace(m.group(1), fn).replace("font-display: swap", "font-display: block"))
        n += 1
    css_p.write_text(have + f"\n/* {a.family}: Google Fonts (SIL Open Font License), downloaded {time.strftime('%Y-%m-%d')} */\n" + "\n".join(out) + "\n", encoding="utf-8")
    man_p = work / "assets" / "manifest.json"
    man = load(man_p) if man_p.exists() else {"assets": []}
    man["assets"] = [x for x in man["assets"] if x["id"] != "font-" + stem] + [
        {"id": "font-" + stem, "file": "hf/shared/fonts/" + stem + "-*.woff2", "role": "typeface",
         "source": "https://fonts.google.com/specimen/" + a.family.replace(" ", "+"),
         "license": "SIL OFL 1.1 (Google Fonts)", "licence_class": "free", "attribution_required": False}]
    save(man_p, man)
    print(f"[hp] {a.family}: {n} woff2 files in hf/shared/fonts; use font-family: '{a.family}'")


# ---------------------------------------------------------------------------------------------- stock SVG -> drawable inline markup
def svg_inline(src: str, prefix: str) -> str:
    s = re.sub(r"<\?xml.*?\?>|<!DOCTYPE.*?>|<!--.*?-->", "", src, flags=re.S)
    s = re.sub(r"<metadata.*?</metadata>|<sodipodi:namedview.*?(?:/>|</sodipodi:namedview>)", "", s, flags=re.S)
    s = re.sub(r"\s(?:inkscape|sodipodi):[\w-]+=\"[^\"]*\"", "", s)
    ids = set(re.findall(r'\bid="([^"]+)"', s))
    for i in sorted(ids, key=len, reverse=True):
        s = re.sub(r'\bid="%s"' % re.escape(i), f'id="{prefix}-{i}"', s)
        s = s.replace(f"url(#{i})", f"url(#{prefix}-{i})").replace(f'href="#{i}"', f'href="#{prefix}-{i}"')
    styles = " ".join(re.findall(r"<style[^>]*>(.*?)</style>", s, re.S))
    classes = set(re.findall(r"\.([A-Za-z_][\w-]*)\s*[{,]", styles))
    for c in sorted(classes, key=len, reverse=True):
        s = re.sub(r"\.%s(?=[\s{,.:])" % re.escape(c), f".{prefix}-{c}", s)
        s = re.sub(r'(class="[^"]*?)\b%s\b' % re.escape(c), r"\g<1>" + f"{prefix}-{c}", s)
    return s.strip()


# ---------------------------------------------------------------------------------------------- diversity / gates / status
DIV_FIELDS = ("composition", "art_style", "palette", "motion", "camera", "transition", "metaphor", "illustration", "typography", "depth")


def cmd_diversity(a):
    work = Path(a.work).resolve()
    P = proj(work)
    sc = P["scenes"]
    print("scene  " + "  ".join(f"{f[:11]:<11}" for f in DIV_FIELDS))
    for s in sc:
        d = s.get("diversity", {})
        print(f"{s['id']:<6} " + "  ".join(f"{str(d.get(f, '-'))[:11]:<11}" for f in DIV_FIELDS))
    flags = []
    for f in DIV_FIELDS:
        for k in range(1, len(sc)):
            v0, v1 = sc[k - 1].get("diversity", {}).get(f), sc[k].get("diversity", {}).get(f)
            if v0 and v0 == v1 and f not in ("art_style", "palette", "typography"):
                flags.append(f"{sc[k-1]['id']}->{sc[k]['id']} repeat {f}: {v0}")
        vals = [s.get("diversity", {}).get(f) for s in sc if s.get("diversity", {}).get(f)]
        if len(vals) >= 4 and f in ("motion", "camera", "transition", "composition") and len(set(vals)) <= max(1, len(vals) // 3):
            flags.append(f"{f}: only {sorted(set(vals))} across {len(vals)} scenes")
    print("\n".join(["", "repetition to justify or change:"] + (flags or ["none"])))


def cmd_gate(a):
    work = Path(a.work).resolve()
    P = proj(work)
    P["gates"][a.gate] = {"status": a.status, "notes": a.notes, "at": time.strftime("%Y-%m-%d %H:%M")}
    log(P, f"gate {a.gate} {a.status}: {a.notes}")
    save_proj(work, P)
    print(f"[hp] gate {a.gate}: {a.status}")


def cmd_status(a):
    work = Path(a.work).resolve()
    P = proj(work)
    print(f"{P['name']}  voice {P['voice']['duration']}s  canvas {P['canvas']}")
    print("gates:", "  ".join(f"{g}:{v['status']}" for g, v in P["gates"].items()))
    clips = {c["id"]: c for c in scene_clips(P)}
    for s in P["scenes"]:
        r = P["renders"].get(s["id"], {})
        stale = ""
        if r and (work / "hf" / "compositions" / f"{s['id']}.html").exists():
            stale = "" if r.get("hash") == scene_hash(work, s["id"], clips[s["id"]]) else "  (changed since render)"
        print(f"  {s['id']} {s['status']:<16} {s['treatment']:<24}{stale}")
    print("outputs:", [o["file"] for o in P["outputs"]])
    nxt = ("init" if not P.get("transcript") else "audio" if not (work / "audio" / "analysis.json").exists()
           else "plan scenes" if not P["scenes"] else "render" if any(s["status"] != "rendered" for s in P["scenes"])
           else "assemble" if not P["outputs"] else "qa")
    print("next:", nxt)


# ---------------------------------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    p = sp.add_parser("init"); p.add_argument("voice"); p.add_argument("--script"); p.add_argument("--work")
    p.add_argument("--range"); p.add_argument("--fps", type=int, default=30); p.add_argument("--size", default="1920x1080")
    p.add_argument("--tail", type=float, default=1.0); p.add_argument("--glossary", default="")
    p.add_argument("--skip-transcribe", action="store_true"); p.add_argument("--force", action="store_true")
    p = sp.add_parser("audio"); p.add_argument("work")
    p = sp.add_parser("words"); p.add_argument("work"); p.add_argument("--from", dest="from_", type=int); p.add_argument("--to", type=int)
    p = sp.add_parser("scene"); p.add_argument("work"); p.add_argument("op", choices=["add", "set", "list"]); p.add_argument("id", nargs="?")
    p.add_argument("--start", type=float); p.add_argument("--end", type=float); p.add_argument("--title"); p.add_argument("--treatment")
    p.add_argument("--transition", default=None)
    p = sp.add_parser("sync"); p.add_argument("work")
    p = sp.add_parser("keyframes"); p.add_argument("work"); p.add_argument("ids", nargs="*"); p.add_argument("--at"); p.add_argument("--keep", action="store_true")
    p = sp.add_parser("check"); p.add_argument("work"); p.add_argument("ids", nargs="*")
    p = sp.add_parser("render"); p.add_argument("work"); p.add_argument("ids", nargs="*"); p.add_argument("--force", action="store_true")
    p.add_argument("--draft", action="store_true"); p.add_argument("--workers", default="auto"); p.add_argument("--skip-check", action="store_true")
    p = sp.add_parser("assemble"); p.add_argument("work")
    p = sp.add_parser("qa"); p.add_argument("work"); p.add_argument("--video")
    p = sp.add_parser("assets"); p.add_argument("work"); p.add_argument("op", choices=["search", "fetch", "add", "prep", "inline", "credits"])
    p.add_argument("query", nargs="?", default=""); p.add_argument("--type", default="any", choices=["any", "svg", "bitmap"])
    p.add_argument("--n", type=int, default=15); p.add_argument("--all", action="store_true"); p.add_argument("--title")
    p.add_argument("--id"); p.add_argument("--role"); p.add_argument("--width", type=int, default=0); p.add_argument("--file")
    p.add_argument("--license"); p.add_argument("--author"); p.add_argument("--source"); p.add_argument("--key")
    p.add_argument("--trim", action="store_true"); p.add_argument("--max", type=int, default=0); p.add_argument("--fmt", default="png", choices=["png", "webp"])
    p.add_argument("--prefix"); p.add_argument("--from", dest="src", default="commons", choices=["commons", "openclipart"])
    p = sp.add_parser("style"); p.add_argument("work"); p.add_argument("op", choices=["check", "register"]); p.add_argument("--force", action="store_true")
    p = sp.add_parser("fonts"); p.add_argument("work"); p.add_argument("op", choices=["add"]); p.add_argument("family"); p.add_argument("--weights", default="400;700")
    p = sp.add_parser("diversity"); p.add_argument("work")
    p = sp.add_parser("gate"); p.add_argument("work"); p.add_argument("gate", choices=list("ABCDE")); p.add_argument("status", choices=["pass", "fail", "open"]); p.add_argument("notes", nargs="?", default="")
    p = sp.add_parser("status"); p.add_argument("work")
    a = ap.parse_args()
    if a.cmd == "scene" and a.op == "add" and (a.id is None or a.start is None or a.end is None):
        die("scene add needs an id, --start and --end")
    {"init": cmd_init, "audio": cmd_audio, "words": cmd_words, "scene": cmd_scene, "sync": cmd_sync, "keyframes": cmd_keyframes,
     "check": cmd_check, "render": cmd_render, "assemble": cmd_assemble, "qa": cmd_qa, "assets": cmd_assets,
     "diversity": cmd_diversity, "gate": cmd_gate, "status": cmd_status, "style": cmd_style, "fonts": cmd_fonts}[a.cmd](a)


if __name__ == "__main__":
    main()
