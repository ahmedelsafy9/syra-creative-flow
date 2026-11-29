#!/usr/bin/env python3
"""Compile reel.json + cards/*.html into one 9:16 HyperFrames composition (public/index.html).

  python build_reel.py <reel> [--draft] [--strict] [--controls max|min]

You write the creative parts: the plan (reel.json) and one card fragment per motion-graphics beat
(cards/<beat id>.html, plus optional overlay cards on AI beats). This script does the exact parts:

  * timing: every beat from its first word on the re-timed VO (reellib.timeline), length == reel
  * AI beats: the human's conformed clip (public/inserts/<shot>.mp4, made by ingest.py), or with
    --draft a labelled placeholder so the plan can be previewed before any clip exists
  * MG beats: the card, scoped and compiled into one seekable GSAP timeline
  * captions where a beat asks for them, in the brand's fixed caption style, word by word
  * the brand's closing frame, built from brand.json + reel.json → closing.lines
  * audio: public/audio/mix.wav from sound.py (falls back to the re-timed VO alone)
  * checks: closing present, AI share, shot lengths the generator can make, treatments present and not
    repeating earlier reels, brand hidden when the reel says so, palette and fonts
  * editing: stable ids, clickable text and the cards' declared controls (controls.py) as composition
    variables, so the reel can be edited in HyperFrames Studio / SYRA Studio without touching code.
    --controls max|min builds with every control at its limit, for QA only (render.py refuses it)
"""
from __future__ import annotations

import argparse
import html
import json
import re
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cardlib import compile_card, js, num, q  # noqa: E402
from common import SKILL_DIR, has_arabic, load_brand, load_config, save_json, tc  # noqa: E402
from controls import variables_attr  # noqa: E402
from memory import load_history, shape_similarity, text_similarity  # noqa: E402
from reellib import beat_words, load_reel, load_words, timeline  # noqa: E402

TERMINAL = re.compile(r"[.!?؟…]$")


def font_css(brand: dict) -> str:
    out = []
    for f in brand["fonts"]["faces"]:
        rng = f"unicode-range:{f['range']};" if f.get("range") else ""
        out.append(f"@font-face{{font-family:'{f['family']}';font-weight:{f['weight']};font-style:normal;"
                   f"font-display:block;src:url('fonts/{f['file']}') format('woff2');{rng}}}")
    return "\n".join(out)


def caption_groups(ws: list[dict], cap: dict, end: float) -> list[dict]:
    """Split a beat's words into on-screen caption groups (≤ max lines × chars, break at sentence ends)."""
    limit = cap["max_chars_per_line"] * cap["max_lines"]
    groups, cur = [], []
    for k, w in enumerate(ws):
        text = " ".join(x["text"] for x in cur + [w])
        gap = (w["start"] - cur[-1]["end"]) if cur else 0
        if cur and (len(text) > limit or gap > 0.6):
            groups.append(cur)
            cur = []
        cur.append(w)
        if TERMINAL.search(w["text"]):
            groups.append(cur)
            cur = []
    if cur:
        groups.append(cur)
    out = []
    for i, g in enumerate(groups):
        s = g[0]["start"] - 0.06
        e = groups[i + 1][0]["start"] - 0.06 if i + 1 < len(groups) else min(end, g[-1]["end"] + 0.5)
        out.append({"words": g, "start": s, "end": max(e, g[-1]["end"] + 0.1)})
    return out


def build(wd: Path, draft: bool, strict: bool, controls_at: str | None = None) -> int:
    cfg = load_config()
    reel = load_reel(wd)
    brand = load_brand(reel.get("brand"))
    words, retimed = load_words(wd)
    tl = timeline(wd, reel, words)
    errors, warnings = list(tl["errors"]), []
    err, warn = errors.append, warnings.append
    if not retimed:
        warn("transcript not re-timed yet — run retime.py (timings below follow the original VO)")
    W, H = cfg["canvas"]["width"], cfg["canvas"]["height"]
    fps = float(cfg["canvas"]["fps"])
    D = q(tl["duration"], fps)
    safe = cfg["safe"]
    gen = cfg["generator"]
    ease, base_d = "power2.out", 0.6

    palette = {v.lower() for v in brand["palette"].values() if str(v).startswith("#")} | {"#fff", "#ffffff", "#000", "#000000"}
    accent = reel.get("accent") or brand.get("secondary")
    if accent:
        palette.add(str(accent).lower())
    # the colours a card's colour control may offer (controls.py): the brand's hex tokens + the reel's accent
    tokens = {k: v for k, v in brand["palette"].items() if str(v).startswith("#")}
    if accent and str(accent).startswith("#"):
        tokens["--accent"] = accent
    variables: list[dict] = []
    light = max(0.0, min(1.0, num(reel.get("light"), 0.5)))

    cl = tl["closing"]
    if cl.get("image_at") is None and not cl["lines"]:
        err("closing.lines is empty — this brand has no closing image, so the reel ends on its own closing line(s)")
    if cl.get("image_at") is not None and [x for x in (reel.get("closing") or {}).get("lines", []) if str(x).strip()]:
        warn("closing.lines are ignored: this brand ends every reel on its closing image alone")

    pub = wd / "public"
    beats = tl["beats"]
    if not beats:
        err("reel.json has no beats")
    ids: dict = {}
    elements, js_lines, report_beats, mg_entries, css_parts = [], [], [], [], []
    ai_time = mg_time = 0.0
    track = {"ins": 0, "card": 0, "ovl": 0, "cap": 0}

    def next_track(kind, base):
        track[kind] ^= 1
        return base + track[kind]

    seen_shots: dict = {}
    for b in beats:
        bid, s, e = str(b.get("id", "")), q(b["start"], fps), q(b["end"], fps)
        if not re.fullmatch(r"[A-Za-z][\w-]*", bid or "-"):
            err(f"beat id '{bid}' must start with a letter and use letters/digits/-/_")
            continue
        medium = b.get("medium")
        rb = {"id": bid, "medium": medium, "start": s, "end": e, "captions": bool(b.get("captions"))}

        def ce(m, bid=bid):
            err(f"{bid}: {m}")

        def cw(m, bid=bid):
            warn(f"{bid}: {m}")

        if medium == "ai":
            ai_time += e - s
            shot = b.get("shot") or {}
            sid = str(shot.get("id") or bid)
            if not shot.get("video_prompt"):
                ce("AI beat needs shot.video_prompt (and image_prompt for mode i2v) — see references/prompts.md")
            if shot.get("mode", "t2v") not in gen["modes"]:
                ce(f"shot.mode must be one of {gen['modes']}")
            if shot.get("mode") == "i2v" and not shot.get("image_prompt"):
                ce("mode i2v needs shot.image_prompt (the still the video starts from)")
            length = shot.get("length")
            if length not in gen["lengths"]:
                ce(f"shot.length {length} — the generator makes {gen['lengths']} s clips")
            speed = num(shot.get("speed"), 1.0)
            sid_meta = wd / "inserts" / f"{str(shot.get('id') or bid)}.json"
            measured_in = json.loads(sid_meta.read_text(encoding="utf-8")).get("in") if sid_meta.exists() else None
            # the settle-in: set by hand, else what ingest.py measured on the real clip, else the 0.5 s estimate
            need = (e - s) * speed + num(shot.get("in"), measured_in if measured_in is not None else 0.5)
            if isinstance(length, (int, float)) and need > length + 0.01:
                ce(f"needs {need:.2f}s of clip (beat {e - s:.2f}s × speed {speed} + in {num(shot.get('in'), 0.5)}s) "
                   f"but the shot is {length}s — use a longer length, a second shot, or a slightly higher speed")
            if sid in seen_shots and seen_shots[sid] != json.dumps(shot, sort_keys=True):
                ce(f"shot id '{sid}' is used twice with different specs")
            seen_shots[sid] = json.dumps(shot, sort_keys=True)
            clip = pub / "inserts" / f"{sid}.mp4"
            if clip.exists():
                meta_p = wd / "inserts" / f"{sid}.json"
                info = json.loads(meta_p.read_text(encoding="utf-8")) if meta_p.exists() else {}
                cin = num(shot.get("in"), info.get("in", 0.0))
                if info.get("duration") and cin + (e - s) * speed > info["duration"] + 0.05:
                    cw(f"clip {sid} has {info['duration'] - cin:.2f}s after in={cin:.2f}s but the beat needs "
                       f"{(e - s) * speed:.2f}s — it will hold its last frame")
                rate = f' data-playback-rate="{speed}"' if abs(speed - 1) > 1e-3 else ""
                elements.append((1, f'<video id="{bid}-clip" class="clip insert" src="inserts/{sid}.mp4" muted playsinline '
                                    f'data-start="{s}" data-duration="{q(e - s, fps)}" data-media-start="{cin:.3f}"{rate} '
                                    f'data-track-index="{next_track("ins", 10)}" style="position:absolute;left:0;top:0;'
                                    f'width:{W}px;height:{H}px;object-fit:cover;z-index:1;"></video>'))
                rb["clip"] = sid
            elif draft:
                vo = " ".join(w["text"] for w in beat_words(words, s, e))
                slate = (f'<div id="{bid}-slate" class="clip slate" data-start="{s}" data-duration="{q(e - s, fps)}" '
                         f'data-track-index="{next_track("ins", 10)}"><div class="slate-in">'
                         f'<div class="slate-id">AI INSERT · {html.escape(sid)} · {length}s · {shot.get("mode", "t2v")}</div>'
                         f'<div class="slate-p">{html.escape(shot.get("purpose", ""))}</div>'
                         f'<div class="slate-vo">“{html.escape(vo)}”</div></div></div>')
                elements.append((1, slate))
                rb["placeholder"] = True
            else:
                ce(f"no clip public/inserts/{sid}.mp4 — put the generated file in inserts/ and run ingest.py "
                   "(or build with --draft to preview with placeholders)")
            frag_p = wd / "cards" / f"{bid}.html"
            if frag_p.exists():  # optional overlay on the footage
                hs, he = span_with_overlap(b, s, e, D, fps)
                c = compile_card(frag_p.read_text(encoding="utf-8"), bid, hs, he, {"x": 0, "y": 0, "w": W, "h": H},
                                 words, fps, ease, base_d, palette, ce, cw, ids, tokens, controls_at)
                variables.extend(c["variables"])
                elements.append((3, host(bid, hs, he, next_track("ovl", 30), c["markup"], fps, z=3)))
                css_parts.append(c["css"])
                js_lines.extend(host_js(bid, hs, he, D))
                js_lines.extend(c["js"])
        elif medium == "mg":
            mg_time += e - s
            frag_p = wd / "cards" / f"{bid}.html"
            if not frag_p.exists():
                ce(f"missing cards/{bid}.html")
                continue
            treatment = str(b.get("treatment", "")).strip()
            if len(treatment.split()) < 4:
                ce("MG beat needs \"treatment\": one sentence, in your own words, on the idea of this beat — "
                   "used to keep every reel different")
            hs, he = span_with_overlap(b, s, e, D, fps)
            frag = frag_p.read_text(encoding="utf-8")
            c = compile_card(frag, bid, hs, he, {"x": 0, "y": 0, "w": W, "h": H}, words, fps, ease, base_d,
                             palette, ce, cw, ids, tokens, controls_at)
            variables.extend(c["variables"])
            elements.append((2, host(bid, hs, he, next_track("card", 20), c["markup"], fps, z=2)))
            css_parts.append(c["css"])
            js_lines.extend(host_js(bid, hs, he, D))
            js_lines.extend(c["js"])
            shape = [f"anim:{k}" for k in c["anim_kinds"]] + [f"tag:{n.tag}" for n in c["tree"].root.walk()
                                                            if n.tag in ("svg", "img", "video", "canvas")]
            mg_entries.append({"beat": bid, "treatment": treatment, "shape": shape})
            # liveliness: a phone viewer scrolls on when nothing changes. Measured, not judged: where the motion
            # events fall in the beat, and whether anything but opacity ever moves.
            events = sorted({round(t, 2) for t in c["anims"]})
            marks = [hs] + events + [he]
            longest_still = max((b2 - a2) for a2, b2 in zip(marks, marks[1:])) if marks else he - hs
            still_limit = float(cfg.get("mg", {}).get("max_still_s", 2.5))
            if he - hs > still_limit and longest_still > still_limit:
                cw(f"nothing new happens for {longest_still:.1f}s of this {he - hs:.1f}s beat — give the viewer "
                   "something to see change, or shorten the beat")
            kinds = set(c["anim_kinds"])
            if kinds and kinds <= {"fade-in", "fade-out"}:
                cw("only fades: nothing moves, scales, draws or transforms — the beat will read as a slide")
            if not kinds:
                cw("no motion at all: a still card")
            if not reel.get("show_brand"):
                low = frag.lower()
                if brand["name"].lower() in low or "mark.png" in low or "brand_ref" in low:
                    ce(f"this reel must not show the brand (show_brand: false) but the card names or shows {brand['name']}")
        else:
            ce("medium must be \"ai\" or \"mg\"")
            continue

        if b.get("captions"):
            ws = beat_words(words, s, e)
            for k, g in enumerate(caption_groups(ws, brand["caption"], e)):
                gid = f"{bid}-cap{k + 1}"
                gs, ge = q(max(s, g["start"]), fps), q(min(e, g["end"]), fps)
                if ge - gs < 0.2:
                    continue
                ar = any(has_arabic(w["text"]) for w in g["words"])
                spans = []
                for j, w in enumerate(g["words"]):
                    wid = f"{gid}-w{j}"
                    spans.append(f'<span class="cw" id="{wid}">{html.escape(w["text"])}</span>')
                    cap = brand["caption"]
                    t = q(max(gs, min(w["start"] - 0.04, ge - 0.1)), fps)
                    js_lines.append(f"tl.fromTo('#{wid}',{{opacity:0,y:{cap['word_rise_px']}}},{{opacity:1,y:0,"
                                    f"duration:{cap['word_fade_s']},ease:'power2.out'}},{t});")
                cls, dirattr = ("cap ar", ' dir="rtl"') if ar else ("cap", "")
                elements.append((4, f'<div id="{gid}" class="clip cap-host" data-start="{gs}" data-duration="{q(ge - gs, fps)}" '
                                    f'data-track-index="{next_track("cap", 40)}"><div class="{cls}"{dirattr}>'
                                    f'{" ".join(spans)}</div></div>'))
                rb.setdefault("caption_groups", 0)
                rb["caption_groups"] += 1
        report_beats.append(rb)

    # ---------------- closing (a brand constant). With a closing image: the image alone, arriving however the
    # director chose (closing.transition). Without one: the brand's typographic closing with the reel's lines.
    cc = brand["closing"]
    cs, ce_ = q(cl["start"], fps), D
    closing_img = cc.get("image") or brand.get("material", {}).get("closing_card")
    if cl.get("image_at") is not None:
        ti = q(cl["image_at"], fps)
        trans = str((reel.get("closing") or {}).get("transition") or "fade").lower()
        if trans == "cut":
            js_lines.append(f"tl.set('#closing-card-img',{{opacity:1}},{ti});")
        elif trans == "zoom":
            js_lines.append(f"tl.fromTo('#closing-card-img',{{opacity:0,scale:1.06}},{{opacity:1,scale:1,duration:0.8,ease:'power2.out'}},{ti});")
        elif trans == "wipe":
            js_lines.append(f"tl.fromTo('#closing-card-img',{{opacity:1,clipPath:'inset(100% 0 0 0)'}},{{clipPath:'inset(0% 0 0 0)',duration:0.7,ease:'power2.inOut'}},{ti});")
        else:
            js_lines.append(f"tl.fromTo('#closing-card-img',{{opacity:0}},{{opacity:1,duration:0.7,ease:'power2.out'}},{ti});")
        elements.append((5, f'<div id="closing" class="clip closing" data-start="{cs}" data-duration="{q(ce_ - cs, fps)}" data-track-index="50">'
                            f'<img id="closing-card-img" class="cl-card-img" src="{closing_img}" alt=""></div>'))
        cl_size = cc["size"]
    else:
        longest = max([len(x) for x in cl["lines"]] or [1])
        cl_size = min(cc["size"], int((W - safe["left"] - safe["right"]) / (longest * 0.56)))
        if cl_size < cc["size"] * 0.7:
            warn(f"closing line of {longest} characters is set at {cl_size}px to fit one line — shorter lines read better")
        lines_html = []
        t0 = cs + cc["hairline"]["lead_s"]
        js_lines.append(f"tl.fromTo('#closing-hair',{{scaleX:0}},{{scaleX:1,duration:{cc['hairline']['lead_s'] + 0.3},"
                        f"ease:'power2.inOut'}},{cs});")
        for k, line in enumerate(cl["lines"]):
            lid = f"closing-l{k + 1}"
            ar = has_arabic(line)
            cls, dirattr = ("cl-line ar", ' dir="rtl"') if ar else ("cl-line", "")
            lines_html.append(f'<div class="{cls}" id="{lid}"{dirattr}>{html.escape(line)}</div>')
            t = q(t0 + k * cc["line_stagger_s"], fps)
            js_lines.append(f"tl.fromTo('#{lid}',{{opacity:0,y:{cc['line_rise_px']}}},{{opacity:1,y:0,duration:{cc['line_in_s']},"
                            f"ease:'power2.out'}},{t});")
        elements.append((5, f'<div id="closing" class="clip closing" data-start="{cs}" data-duration="{q(ce_ - cs, fps)}" data-track-index="50">'
                            f'<div class="cl-wrap"><div class="cl-hair" id="closing-hair"></div>{"".join(lines_html)}</div></div>'))

    # ---------------- checks across the reel
    total = ai_time + mg_time
    if total:
        share = ai_time / total
        lo, hi = cfg["ai_share"]
        if not lo <= share <= hi:
            warn(f"AI inserts are {share * 100:.0f}% of the beats (target {lo * 100:.0f}–{hi * 100:.0f}%) — "
                 "rebalance unless this reel truly needs it")
    else:
        share = 0.0
    reel_name = wd.name
    past = load_history(exclude_reel=reel_name)
    for i, a_ in enumerate(mg_entries):
        for b_ in mg_entries[:i]:
            if text_similarity(a_["treatment"], b_["treatment"]) >= 0.5:
                warn(f"{a_['beat']}: same idea as {b_['beat']} (\"{b_['treatment']}\") — make it a different idea")
            elif len(a_["shape"]) > 2 and shape_similarity(a_["shape"], b_["shape"]) >= 0.8:
                warn(f"{a_['beat']}: built almost exactly like {b_['beat']} (same motions, same parts) — "
                     "the reel will feel repetitive; build this moment differently")
        for h in past:
            if text_similarity(a_["treatment"], h.get("treatment", "")) >= 0.5 or \
                    (len(a_["shape"]) > 2 and shape_similarity(a_["shape"], h.get("shape", [])) >= 0.95):
                warn(f"{a_['beat']}: repeats {h.get('reel')} {h.get('beat')} ({h.get('date')}): \"{h.get('treatment')}\" "
                     "— viewers have seen this; invent something new for this moment")
                break

    if errors:
        print("\n".join(f"[ERROR] {m}" for m in errors))
        print("\n".join(f"[warn]  {m}" for m in warnings))
        print(f"[build] {len(errors)} error(s) — nothing written. Fix and re-run.")
        return 1

    # ---------------- assemble
    (pub / "vendor").mkdir(parents=True, exist_ok=True)
    shutil.copy2(SKILL_DIR / "assets" / "vendor" / "gsap.min.js", pub / "vendor" / "gsap.min.js")
    shutil.copytree(brand["_dir"] / "fonts", pub / "fonts", dirs_exist_ok=True)
    if (brand["_dir"] / "assets").exists():
        shutil.copytree(brand["_dir"] / "assets", pub / "assets", dirs_exist_ok=True)
    (pub / "audio").mkdir(exist_ok=True)
    audio = "audio/mix.wav"
    if not (pub / audio).exists():
        src = wd / "vo" / ("retimed.wav" if (wd / "vo" / "retimed.wav").exists() else "original.wav")
        shutil.copy2(src, pub / "audio" / "vo.wav")
        audio = "audio/vo.wav"
        warn("no sound mix yet (sound.py) — using the voiceover alone")

    pal = "".join(f"{k}:{v};" for k, v in brand["palette"].items())
    f = brand["fonts"]
    cap, cc = brand["caption"], brand["closing"]
    fam = {"display": f["display"], "mono": f["mono"], "arabic": f["arabic"]}
    sw = W - safe["left"] - safe["right"]
    # captions sit in the usual place: the lower third, their bottom edge just above the app's UI (safe area)
    cap_bottom = cap.get("bottom_y", H - safe["bottom"] - 20)
    cap_pos = (f"top:{cap['center_y']}px;translate:0 -50%;" if "center_y" in cap and "bottom_y" not in cap
               else f"bottom:{H - cap_bottom}px;")
    css = f"""{font_css(brand)}
:root{{{pal}--accent:{accent or 'var(--silver)'};--light:{light};
--font-display:'{f['display']}','{f['arabic']}',sans-serif;--font-mono:'{f['mono']}',monospace;--font-arabic:'{f['arabic']}','{f['display']}',sans-serif;
--safe-top:{safe['top']}px;--safe-bottom:{safe['bottom']}px;--safe-left:{safe['left']}px;--safe-right:{safe['right']}px;}}
*{{box-sizing:border-box}}
html,body{{margin:0;padding:0;width:{W}px;height:{H}px;overflow:hidden;background:var(--bg);color:var(--text);font-family:var(--font-display)}}
#stage{{position:relative;width:{W}px;height:{H}px;overflow:hidden;background:var(--bg)}}
.ar{{direction:rtl;font-family:var(--font-arabic);letter-spacing:0!important}}
.card-host,.cap-host,.closing,.slate{{position:absolute;left:0;top:0;width:{W}px;height:{H}px;pointer-events:none}}
.card-host [data-editable]{{pointer-events:auto}}
.card-host .card{{position:relative;width:100%;height:100%}}
.card-host .w,.card-host .char{{display:inline-block}}
.hl{{background-image:linear-gradient(var(--hl-color,var(--accent)),var(--hl-color,var(--accent)));background-repeat:no-repeat;background-size:0% 100%;background-position:0 100%}}
.cap-host{{z-index:4}}
.cap{{position:absolute;left:{safe['left']}px;width:{sw}px;{cap_pos}text-align:center;
font-family:var(--font-{cap['font']});font-weight:{cap['weight']};font-size:{cap['size']}px;line-height:{cap['line_height']};
letter-spacing:{cap['letter_spacing']};color:var({cap['color']});text-shadow:{cap['shadow']}}}
.cap .cw{{display:inline-block;opacity:0}}
.closing{{z-index:5;background:var({cc['background']})}}
.cl-card-img{{position:absolute;left:0;top:0;width:{W}px;height:{H}px;object-fit:cover;z-index:3;opacity:0;pointer-events:none}}
.cl-wrap{{position:absolute;left:{safe['left']}px;width:{sw}px;top:{cc['center_y']}px;translate:0 -50%;text-align:center;z-index:2}}
.cl-hair{{width:{cc['hairline']['width']}px;height:1px;margin:0 auto {cc['hairline']['gap']}px;background:var({cc['hairline']['color']});transform-origin:50% 50%}}
.cl-line{{font-family:var(--font-{cc['font']});font-weight:{cc['weight']};font-size:{cc['size']}px;line-height:{cc['line_height']};
letter-spacing:{cc['letter_spacing']};color:var({cc['color']});opacity:0;white-space:nowrap;font-size:{cl_size}px}}
.slate{{z-index:1;background:repeating-linear-gradient(135deg,#0E0F11 0 40px,#0b0c0e 40px 80px);display:flex;align-items:center;justify-content:center}}
.slate-in{{width:800px;padding:48px;border:1px dashed var(--muted);font-family:var(--font-mono);color:var(--silver)}}
.slate-id{{font-size:30px;letter-spacing:.04em;margin-bottom:28px;color:var(--text)}}
.slate-p{{font-size:30px;line-height:1.35;margin-bottom:28px}}
.slate-vo{{font-family:var(--font-display);font-size:40px;line-height:1.3;color:var(--muted)}}
{chr(10).join(css_parts)}
"""
    body = "\n".join(h for _, h in sorted(elements, key=lambda x: x[0]))
    page = f"""<!doctype html>
<html lang="en"{variables_attr(variables)}><head><meta charset="utf-8">
<!-- generated by reels/scripts/build_reel.py — edit reel.json / cards/*.html, not this file -->
<style>
{css}
</style></head>
<body>
<div id="stage" data-composition-id="reel" data-start="0" data-duration="{D}" data-fps="{int(fps)}" data-width="{W}" data-height="{H}">
{body}
<audio id="reel-audio" src="{audio}" data-start="0" data-duration="{D}" data-track-index="900" data-volume="1"></audio>
<script src="vendor/gsap.min.js"></script>
<script>
(function () {{
  var AR = ['٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
  window.__fmt = function (v, fmt, digits) {{
    var s;
    if (typeof fmt === 'string' && /^\\.[0-9]+f$/.test(fmt)) s = Number(v).toFixed(Number(fmt.slice(1, -1)));
    else if (fmt === ',d') s = Math.round(v).toLocaleString('en-US');
    else s = String(Math.round(v));
    if (digits === 'arabic') s = s.replace(/[0-9]/g, function (d) {{ return AR[+d]; }});
    return s;
  }};
  var tl = window.gsap.timeline({{ paused: true }});
{chr(10).join(x for x in js_lines if x)}
  window.__timelines = window.__timelines || {{}};
  window.__timelines["reel"] = tl;
}})();
</script>
</div>
</body></html>
"""
    (pub / "index.html").write_text(page, encoding="utf-8")
    save_json(pub / "index.motion.json", {"duration": D, "assertions": [
        {"kind": "appearsBy", "selector": f'.card-host[data-card-id="{b["id"]}"]', "bySec": round(min(b["end"], b["start"] + 0.6), 3)}
        for b in report_beats if b["medium"] == "mg"]})
    hero = [round((b["start"] + b["end"]) / 2, 2) for b in report_beats] + [round(max(cs, D - 0.4), 2)]
    report = {"duration": D, "fps": fps, "ai_share": round(share, 3), "beats": report_beats,
              "closing": {"start": cs, "end": D, "lines": cl["lines"]}, "hero_times": hero,
              "placeholders": sum(1 for b in report_beats if b.get("placeholder")), "mg": mg_entries,
              "audio": audio, "light": light, "accent": accent, "warnings": warnings, "draft": draft,
              "controls": [v["id"] for v in variables], "controls_at": controls_at}
    save_json(wd / "build_report.json", report)
    for m in warnings:
        print(f"[warn]  {m}")
    print(f"[build] OK — {len(report_beats)} beats ({share * 100:.0f}% AI / {100 - share * 100:.0f}% MG), "
          f"{report['placeholders']} placeholder(s), closing at {tc(cs)}, length {tc(D)}, "
          f"{len(variables)} control(s). Wrote public/index.html")
    if controls_at:
        print(f"[build] QA build: every control at its {controls_at}. Check it with qa_reel.py, then build again "
              "without --controls before rendering (render.py refuses this build)")
    return 1 if strict and warnings else 0


def span_with_overlap(b: dict, s: float, e: float, D: float, fps: float) -> tuple[float, float]:
    """A card may start before / end after its beat ("overlap": [before, after] seconds) so it can
    play its own transition over the neighbouring beat."""
    ov = list(b.get("overlap") or []) + [0, 0]
    return q(max(0.0, s - num(ov[0], 0)), fps), q(min(D, e + num(ov[1], 0)), fps)


def host(bid: str, s: float, e: float, track: int, markup: str, fps: float, z: int) -> str:
    return (f'<div id="{bid}-host" class="card-host clip" data-card-id="{bid}" data-start="{s}" data-duration="{q(e - s, fps)}" '
            f'data-track-index="{track}" style="z-index:{z};visibility:hidden;">\n<div class="card">\n{markup}\n</div></div>')


def host_js(bid: str, s: float, e: float, D: float) -> list[str]:
    sel = js(f'.card-host[data-card-id="{bid}"]')
    out = [f"tl.set({sel},{{visibility:'visible'}},{s});"]
    if e < D - 0.02:
        out.append(f"tl.set({sel},{{visibility:'hidden'}},{e});")
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("workdir")
    ap.add_argument("--draft", action="store_true", help="placeholders for AI clips that don't exist yet")
    ap.add_argument("--strict", action="store_true")
    ap.add_argument("--controls", choices=["max", "min"],
                    help="QA build with every editable control at its limit (never render this build)")
    a = ap.parse_args()
    sys.exit(build(Path(a.workdir).resolve(), a.draft, a.strict, a.controls))


if __name__ == "__main__":
    main()
