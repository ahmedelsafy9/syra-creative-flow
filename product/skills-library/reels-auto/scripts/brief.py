#!/usr/bin/env python3
"""Write the brief for the person who generates the AI inserts: BRIEF.md + brief.html (copy buttons).

  python brief.py <reel>

For every AI shot: what it is for (in plain words), the VO line it carries and when it plays, the mode
(text→video, or image→video), the clip length to generate (a length the generator offers), the seconds
the edit will use, the prompt(s) ready to paste, what to check before sending it back, and the file
name to save it under. Prompts are linted for the generator (config.json → generator) — see
references/prompts.md. Warnings are printed and shown in the brief; fix the prompt, not the warning.
"""
from __future__ import annotations

import html
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_brand, load_config, tc  # noqa: E402
from reellib import beat_words, load_reel, load_words, timeline  # noqa: E402

NEG = re.compile(r"\b(no|not|never|without|avoid|don'?t|doesn'?t|isn'?t)\b", re.I)
LENS = re.compile(r"\b\d{2,3}\s?mm\b|\bf/\d|\biso\s?\d{3}|\b\d/\d{2,4}\s?s(ec)?\b", re.I)


def lint(prompt: str, kind: str) -> list[str]:
    out = []
    n = len(prompt.split())
    if kind == "video" and not 30 <= n <= 120:
        out.append(f"{n} words — aim for 30–120: subject, action, camera, light, sound")
    if '"' in prompt or "“" in prompt or "”" in prompt:
        out.append("quoted text tends to be printed into the frame — describe it instead of quoting it")
    if LENS.search(prompt):
        out.append("lens / exposure numbers hurt coherence — use plain words (shallow depth of field, soft light)")
    neg = [m.group(0) for m in NEG.finditer(prompt.replace("single continuous shot", ""))]
    if neg:
        out.append(f"negative wording ({', '.join(sorted(set(x.lower() for x in neg)))}) — there is no negative "
                   "prompt; say what IS there (a locked-off tripod shot, the person stays silent, a plain wall)")
    if kind == "video":
        low = prompt.lower()
        if "single continuous shot" not in low and "one continuous shot" not in low:
            out.append("say \"in a single continuous shot\" — the model cuts between shots by default")
        if "9:16" not in low and "vertical" not in low:
            out.append("state the vertical 9:16 frame")
        if not re.search(r"\b(sound|audio|ambien|silen|room tone|quiet)", low):
            out.append("describe the sound (it is generated with the picture) — e.g. quiet room ambience only")
        if re.search(r"\b(says|said|speaks|talks|tells|asks|shouts)\b", low):
            out.append("someone speaking moves their lips against our voiceover — keep everyone silent")
    if kind == "image" and "9:16" not in prompt and "vertical" not in prompt.lower():
        out.append("state the vertical 9:16 frame for the still")
    return out


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    wd = Path(sys.argv[1]).resolve()
    cfg = load_config()
    reel = load_reel(wd)
    brand = load_brand(reel.get("brand"))
    words, retimed = load_words(wd)
    tl = timeline(wd, reel, words)
    if tl["errors"]:
        sys.exit("[error] " + "\n[error] ".join(tl["errors"]))
    gen = cfg["generator"]
    shots: dict = {}
    mg = []
    for b in tl["beats"]:
        vo = " ".join(w["text"] for w in beat_words(words, b["start"], b["end"]))
        if b.get("medium") == "ai":
            sh = b.get("shot") or {}
            sid = str(sh.get("id") or b["id"])
            entry = shots.setdefault(sid, {"shot": sh, "uses": []})
            speed = float(sh.get("speed", 1.0) or 1.0)
            cin = float(sh.get("in", 0.5) if sh.get("in") is not None else 0.5)
            entry["uses"].append({"beat": b["id"], "start": b["start"], "end": b["end"], "vo": vo,
                                  "window": [cin, cin + (b["end"] - b["start"]) * speed]})
        else:
            mg.append({"beat": b["id"], "start": b["start"], "end": b["end"], "vo": vo, "treatment": b.get("treatment", "")})

    problems_total = 0
    md = [f"# Brief: {reel.get('title') or wd.name}", "",
          f"Generator: **{gen['name']}**, vertical **{gen['aspect']}**, clip lengths {', '.join(str(x) for x in gen['lengths'])} s. "
          f"Save every clip as `inserts/<shot id>.mp4` in `{wd}`.", "",
          f"Reel length about {tl['duration']:.1f} s. AI shots: {len(shots)}. "
          f"Look: {brand['name']} palette; the edit grades every clip to the house look, so generate natural colour.", ""]
    if not retimed:
        md += ["> Timings are from the original VO — run retime.py before sending this brief.", ""]
    cast = reel.get("cast") or []
    cast_probs = {}
    if cast:
        md += ["## Cast: make these first", "",
               "Generate each reference still once and keep it as `inserts/cast-<id>.png`. Use it as the "
               "character reference for every shot that lists it, so the same person appears in every shot of this reel.", ""]
        for c in cast:
            cast_probs[c["id"]] = lint(c.get("image_prompt", ""), "image")
            problems_total += len(cast_probs[c["id"]])
            md += [f"### {c['id']}: {c.get('description', '')}", "", "```", c.get("image_prompt", ""), "```", ""]
            md += [f"> ⚠ cast image prompt: {p}" for p in cast_probs[c["id"]]]
    cards = []
    for sid, ent in shots.items():
        sh = ent["shot"]
        probs = {"image": lint(sh.get("image_prompt", ""), "image") if sh.get("mode") == "i2v" else [],
                 "video": lint(sh.get("video_prompt", ""), "video")}
        problems_total += sum(len(v) for v in probs.values())
        uses = "; ".join(f"{tc(u['start'])}–{tc(u['end'])} (uses {u['window'][0]:.1f}–{u['window'][1]:.1f} s of the clip) "
                         f"over “{u['vo']}”" for u in ent["uses"])
        md += [f"## {sid} · {sh.get('length')} s · {'image → video' if sh.get('mode') == 'i2v' else 'text → video'}", "",
               f"**What it's for:** {sh.get('purpose', '')}", "", f"**Where it plays:** {uses}", ""]
        if sh.get("cast"):
            md += [f"**Cast reference:** {', '.join('inserts/cast-' + c + '.png' for c in sh['cast'])}", ""]
            unknown = [c for c in sh["cast"] if c not in {x['id'] for x in cast}]
            if unknown:
                md.append(f"> ⚠ cast {', '.join(unknown)} is not defined in reel.json → cast")
                problems_total += 1
        if sh.get("mode") == "i2v":
            md += ["**1. Image prompt** (make the still first, check it, then animate it):", "", "```", sh.get("image_prompt", ""), "```", ""]
        md += [f"**{'2. Video prompt' if sh.get('mode') == 'i2v' else 'Video prompt'}:**", "", "```", sh.get("video_prompt", ""), "```", ""]
        if sh.get("check"):
            md += ["**Check before sending:**", ""] + [f"- [ ] {c}" for c in sh["check"]] + [""]
        for k, v in probs.items():
            for p in v:
                md.append(f"> ⚠ {k} prompt: {p}")
        md += [f"Save as `inserts/{sid}.mp4`.", ""]
        cards.append((sid, sh, uses, probs))
    md += ["## Motion graphics (built by the skill — nothing to generate)", ""]
    md += [f"- {tc(m['start'])}–{tc(m['end'])} · {m['beat']}: {m['treatment']}" for m in mg] + [""]
    snd = reel.get("sound") or {}
    if snd.get("file"):
        md += ["## Sound", "", f"Bed: `{snd['file']}` (provided)."]
    (wd / "BRIEF.md").write_text("\n".join(md) + "\n", encoding="utf-8")
    (wd / "brief.html").write_text(page(reel, wd, gen, tl, cards, mg, cast, cast_probs), encoding="utf-8")
    print(f"[brief] {len(shots)} AI shot(s), {len(mg)} MG beat(s) -> {wd / 'BRIEF.md'} and brief.html")
    for sid, sh, _, probs in cards:
        for k, v in probs.items():
            for p in v:
                print(f"[lint]  {sid} {k}: {p}")
    if problems_total:
        print(f"[brief] {problems_total} prompt issue(s) — fix them in reel.json and run brief.py again")


def page(reel, wd, gen, tl, cards, mg, cast, cast_probs) -> str:
    e = html.escape

    def block(label, text, key):
        return (f'<div class="pr"><div class="prh"><span>{label}</span><button onclick="cp(\'{key}\')">Copy</button></div>'
                f'<pre id="{key}">{e(text)}</pre></div>')

    items = []
    if cast:
        items.append("<h2>Cast: make these stills first</h2><p class='where'>Keep each as inserts/cast-&lt;id&gt;.png "
                     "and use it as the character reference for every shot that lists it.</p>")
        for c in cast:
            items.append(f'<section class="shot"><header><label><input type="checkbox" data-k="cast-{e(c["id"])}"> '
                         f'<b>cast · {e(c["id"])}</b></label><span class="file">inserts/cast-{e(c["id"])}.png</span></header>'
                         f'<p class="what">{e(c.get("description", ""))}</p>' + block("Reference still prompt", c.get("image_prompt", ""), f"cast-{c['id']}") +
                         "".join(f'<p class="warn">⚠ {e(p)}</p>' for p in cast_probs.get(c["id"], [])) + "</section>")
        items.append("<h2>Shots</h2>")
    for sid, sh, uses, probs in cards:
        parts = [f'<section class="shot"><header><label><input type="checkbox" data-k="{e(sid)}"> <b>{e(sid)}</b></label>'
                 f'<span class="tag">{sh.get("length")} s</span><span class="tag">{"image → video" if sh.get("mode") == "i2v" else "text → video"}</span>'
                 f'<span class="file">inserts/{e(sid)}.mp4</span></header>',
                 f'<p class="what">{e(sh.get("purpose", ""))}</p><p class="where">{e(uses)}</p>']
        if sh.get("cast"):
            parts.append(f'<p class="where">Cast reference: {e(", ".join("inserts/cast-" + c + ".png" for c in sh["cast"]))}</p>')
        if sh.get("mode") == "i2v":
            parts.append(block("1 · Image prompt", sh.get("image_prompt", ""), f"{sid}-img"))
        parts.append(block("2 · Video prompt" if sh.get("mode") == "i2v" else "Video prompt", sh.get("video_prompt", ""), f"{sid}-vid"))
        if sh.get("check"):
            parts.append("<ul class='chk'>" + "".join(f"<li>{e(c)}</li>" for c in sh["check"]) + "</ul>")
        for k, v in probs.items():
            parts += [f'<p class="warn">⚠ {k} prompt: {e(p)}</p>' for p in v]
        parts.append("</section>")
        items.append("".join(parts))
    mgl = "".join(f"<li><b>{tc(m['start'])}–{tc(m['end'])}</b> {e(m['treatment'])}</li>" for m in mg)
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Brief · {e(reel.get('title') or wd.name)}</title>
<style>
:root{{--bg:#050505;--panel:#0E0F11;--line:#22252a;--text:#F4F4F2;--silver:#C9CCD1;--muted:#8D9096}}
*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,Segoe UI,Arial,sans-serif}}
main{{max-width:880px;margin:0 auto;padding:32px 16px 80px}}h1{{font-weight:300;font-size:30px;margin:0 0 6px}}
.meta{{color:var(--muted);margin-bottom:28px}}.shot{{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:18px;margin:0 0 18px}}
header{{display:flex;gap:10px;align-items:center;flex-wrap:wrap}}.tag{{border:1px solid var(--line);border-radius:999px;padding:2px 10px;color:var(--silver);font-size:13px}}
.file{{margin-left:auto;font-family:ui-monospace,Consolas,monospace;color:var(--muted);font-size:13px}}.what{{font-size:16px}}.where{{color:var(--muted);font-size:14px}}
.pr{{margin-top:12px;border:1px solid var(--line);border-radius:8px;overflow:hidden}}.prh{{display:flex;justify-content:space-between;align-items:center;padding:6px 10px;background:#121418;color:var(--silver);font-size:13px}}
pre{{margin:0;padding:12px;white-space:pre-wrap;word-break:break-word;font:14px/1.5 ui-monospace,Consolas,monospace}}
button{{background:var(--text);color:#050505;border:0;border-radius:6px;padding:4px 12px;cursor:pointer;font:inherit}}
.chk{{color:var(--silver)}}.warn{{color:#e3b341;font-size:14px}}input{{accent-color:#C9CCD1}}h2{{font-weight:400;font-size:18px;margin-top:32px}}li{{margin:4px 0}}
</style></head><body><main>
<h1>{e(reel.get('title') or wd.name)}</h1>
<div class="meta">{e(gen['name'])} · vertical {e(gen['aspect'])} · lengths {', '.join(str(x) for x in gen['lengths'])} s · reel ≈ {tl['duration']:.1f} s · {len(cards)} AI shot(s).
Generate natural colour; the edit applies the house grade. Tick each shot when its file is in <code>inserts/</code>.</div>
{''.join(items)}
<h2>Motion graphics: built by the skill, nothing to generate</h2><ul>{mgl}</ul>
</main><script>
function cp(id){{var t=document.getElementById(id).innerText;(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).catch(function(){{var a=document.createElement('textarea');a.value=t;document.body.appendChild(a);a.select();document.execCommand('copy');a.remove();}});}}
document.querySelectorAll('input[data-k]').forEach(function(c){{var k='brief:'+location.pathname+':'+c.dataset.k;try{{c.checked=localStorage.getItem(k)==='1';}}catch(e){{}}
c.addEventListener('change',function(){{try{{localStorage.setItem(k,c.checked?'1':'0');}}catch(e){{}}}});}});
</script></body></html>"""


if __name__ == "__main__":
    main()
