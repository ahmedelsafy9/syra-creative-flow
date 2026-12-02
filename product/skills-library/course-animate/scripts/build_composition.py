#!/usr/bin/env python3
"""Compile storyboard.json + cards/*.html + the style's fixed pieces into a HyperFrames composition (public/index.html).

You (the agent) write the creative parts — the storyboard (which scene appears when) and one HTML fragment per
scene. This script does the fiddly, error-prone parts deterministically so every render is valid and in sync:

  * the voiceover (public/voiceover.wav from prepare.py) is the master timeline: composition length == its length
  * the course style's frame (<course>/_course/style/style.json): background, intro, outro and the overlay (logo …), the same in
    every video of the style; {{field}} placeholders in them come from the storyboard's chrome.fields
  * the style's fixed sounds (an intro sting …) as audio clips; every other sound is placed in SYRA Studio
  * card enter/exit, every data-anim-* declaration compiled into ONE paused GSAP timeline
  * cue sync: data-anim-word="<word index>" fires an animation as that word is spoken
  * per-card CSS is auto-scoped, the style's tokens + local fonts are inlined
  * Arabic safety checks (no per-letter splitting, direction set, no letter-spacing)
  * writes index.motion.json so `npx hyperframes check` verifies every card actually appears
  * editing: stable ids, clickable text and the cards' declared controls (controls.py) as composition
    variables, so the video can be edited in HyperFrames Studio / SYRA Studio without touching code.
    --controls max|min builds with every control at its limit, for QA only (render.py refuses it)

Usage:
  python build_composition.py <workdir> [--strict] [--controls max|min]
Exit code 1 on errors (fix them and re-run). Warnings are printed but do not block.
"""
from __future__ import annotations

import argparse
import hashlib
import html
import json
import re
import shutil
import sys
from html.parser import HTMLParser
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import SKILL_DIR, has_arabic, load_json, load_style, probe, save_json, style_dir, tc  # noqa: E402
from controls import apply_controls, variables_attr  # noqa: E402

W, H = 1920, 1080
M = 64  # outer margin

# ---- scene geometry (16:9): a scene fills the frame unless it names a zone
FULL = {"x": 0, "y": 0, "w": W, "h": H}
ZONES = {
    "full": FULL,
    "left": {"x": M, "y": 120, "w": 780, "h": 840},
    "right": {"x": W - M - 780, "y": 120, "w": 780, "h": 840},
    "lower-third": {"x": 96, "y": 772, "w": W - 192, "h": 236},
    "top-left": {"x": M, "y": 56, "w": 640, "h": 240},
    "top-right": {"x": W - M - 640, "y": 56, "w": 640, "h": 240},
    "center": {"x": 360, "y": 200, "w": 1200, "h": 680},
}
CHROME = ("background", "intro", "outro", "overlay")  # the style's fixed pieces, in style.json
MAX_GAP = 3.0  # seconds of body with no scene before the build warns

KINDS = {"fade-in", "fade-out", "slide-in", "scale-pop", "blur-in", "mask-reveal", "words", "chars",
         "count-up", "draw-path", "grow-x", "grow-y", "highlight", "morph-to", "float", "typewriter"}
ENTERS = {"fade", "slide-up", "slide-left", "slide-right", "scale", "mask", "none"}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}


# ---------------------------------------------------------------- fragment parsing
class Node:
    __slots__ = ("tag", "attrs", "text", "children", "line", "parent")

    def __init__(self, tag, attrs, line, parent=None):
        self.tag, self.attrs, self.text, self.children, self.line = tag, dict(attrs), [], [], line
        self.parent = parent

    def classes(self):
        return self.attrs.get("class", "").split()

    def direction(self):
        """'rtl' / 'ltr' / 'plaintext' / None from the nearest element that sets it."""
        n = self
        while n is not None:
            c = n.classes()
            if n.attrs.get("dir") in ("rtl", "ltr"):
                return n.attrs["dir"]
            if n.attrs.get("dir") == "auto" or "mixed" in c:
                return "plaintext"
            if "ar" in c or n.attrs.get("lang") == "ar":
                return "rtl"
            if "en" in c or n.attrs.get("lang") == "en":
                return "ltr"
            n = n.parent
        return None

    def all_text(self):
        return "".join(self.text) + "".join(c.all_text() for c in self.children)

    def walk(self):
        yield self
        for c in self.children:
            yield from c.walk()


class Tree(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("#root", [], 0)
        self.stack = [self.root]

    def handle_starttag(self, tag, attrs):
        n = Node(tag, attrs, self.getpos()[0], self.stack[-1])
        self.stack[-1].children.append(n)
        if tag not in VOID:
            self.stack.append(n)

    def handle_startendtag(self, tag, attrs):
        self.stack[-1].children.append(Node(tag, attrs, self.getpos()[0], self.stack[-1]))

    def handle_endtag(self, tag):
        for k in range(len(self.stack) - 1, 0, -1):
            if self.stack[k].tag == tag:
                del self.stack[k:]
                break

    def handle_data(self, data):
        self.stack[-1].text.append(data)


def scope_css(css: str, scope: str, warn) -> str:
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    out, i = [], 0
    while True:
        j = css.find("{", i)
        if j < 0:
            break
        sel = css[i:j].strip()
        depth, k = 1, j + 1
        while k < len(css) and depth:
            depth += {"{": 1, "}": -1}.get(css[k], 0)
            k += 1
        body = css[j + 1:k - 1]
        if sel.startswith(("@media", "@supports", "@container")):
            out.append(f"{sel}{{{scope_css(body, scope, warn)}}}")
        elif sel.startswith("@font-face"):
            warn("fonts belong in the course style (tokens.json), not in a card — @font-face ignored")
        elif sel.startswith("@"):
            if sel.startswith("@keyframes"):
                warn("CSS @keyframes are not seekable in HyperFrames renders — use data-anim instead")
            out.append(f"{sel}{{{body}}}")
        else:
            parts = []
            for s in sel.split(","):
                s = s.strip()
                if s in (":root", "html", "body", ":scope", "&", ".card", ".root-card"):
                    parts.append(scope)
                elif s.startswith(scope):
                    parts.append(s)
                else:
                    parts.append(f"{scope} {s}")
            out.append(f"{', '.join(parts)}{{{body}}}")
        i = k
    return "\n".join(out)


# ---------------------------------------------------------------- helpers
def q(t: float, fps: float) -> float:
    return round(round(t * fps) / fps, 4)


def js(v) -> str:
    return json.dumps(v, ensure_ascii=False)


def num(v, default):
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


def px(v: str, default: float) -> float:
    m = re.match(r"\s*([\d.]+)", str(v))
    return float(m.group(1)) if m else default


# ---------------------------------------------------------------- one fragment (a scene or a piece of the style's frame)
def compile_fragment(cid: str, frag: str, s: float, e: float, ctx: dict, ce, cw) -> dict | None:
    """Checks a fragment and compiles its data-anim-* into GSAP lines. Returns css, markup, js lines and the
    times its animations start, or None when it has errors (reported through ce)."""
    words, fps, base_d, ease, design = ctx["words"], ctx["fps"], ctx["base_d"], ctx["ease"], ctx["design"]
    all_dom_ids = ctx["all_dom_ids"]
    scope = f'.card-host[data-card-id="{cid}"]'
    n_err = len(ctx["errors"])

    if re.search(r"<script", frag, re.I):
        ce("no <script> in cards — declare motion with data-anim-* attributes")
    if re.search(r"\son\w+\s*=", frag, re.I):
        ce("no inline event handlers (onclick=…)")
    if re.search(r"(src|href)\s*=\s*['\"]\s*(https?:)?//", frag, re.I) or re.search(r"url\(\s*['\"]?https?:", frag, re.I):
        ce("remote URL found — download assets into public/ (fetch_logo.py) and use relative paths")
    styles = re.findall(r"<style[^>]*>(.*?)</style>", frag, re.S | re.I)
    markup = re.sub(r"<style[^>]*>.*?</style>", "", frag, flags=re.S | re.I).strip()
    css = "\n".join(scope_css(st, scope, cw) for st in styles)
    palette = {v.lower() for k, v in design["vars"].items() if k.startswith("--") and str(v).startswith("#")}
    for hx in set(re.findall(r"#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b", css)):
        if hx.lower() not in palette and hx.lower() not in ("#fff", "#ffffff", "#000", "#000000"):
            cw(f"colour {hx} is not in the style's palette — use var(--accent-N)/var(--text)/…")
    for ff in re.findall(r"font-family\s*:\s*([^;]+)", css):
        if "var(--font" not in ff:
            cw(f"font-family '{ff.strip()}' — use var(--font-heading|body|ar-heading|ar-body|mono)")

    tree = Tree()
    tree.feed(markup)
    frag_ar = has_arabic(tree.root.all_text())
    if frag_ar and not re.search(r'class\s*=\s*"[^"]*\b(ar|mixed)\b|lang\s*=\s*"ar"|dir\s*=\s*"rtl"', markup):
        cw("contains Arabic but no element has class=\"ar\"/\"mixed\", lang=\"ar\" or dir=\"rtl\" — "
           "Arabic will render left-to-right and in the wrong font")
    if frag_ar and re.search(r"letter-spacing\s*:\s*(?!0|normal)", css):
        cw("letter-spacing on a card with Arabic breaks letter joining — tokens.css forces 0 on .ar, "
           "make sure Arabic text carries class=\"ar\"")

    for n in tree.root.walk():
        nid = n.attrs.get("id")
        if nid:
            if nid in all_dom_ids:
                ce(f"id '{nid}' already used in {all_dom_ids[nid]} — ids must be unique across cards")
            all_dom_ids[nid] = cid
        if n.tag == "img" and not n.attrs.get("src"):
            ce("<img> without src")

    # ---- compile data-anim
    anims, js_lines = [], []
    for n in tree.root.walk():
        kind = n.attrs.get("data-anim")
        if not kind:
            continue
        nid = n.attrs.get("id")
        if kind not in KINDS:
            ce(f"unknown data-anim '{kind}' (line {n.line}). Kinds: {', '.join(sorted(KINDS))}")
            continue
        if not nid:
            ce(f"element with data-anim='{kind}' (line {n.line}) needs an id (e.g. {cid}-title)")
            continue
        txt = n.all_text()
        is_ar = has_arabic(txt) or "ar" in (n.attrs.get("class", "").split()) or n.attrs.get("dir") == "rtl"
        if kind in ("chars", "typewriter") and has_arabic(txt):
            ce(f"#{nid}: '{kind}' splits letters and BREAKS Arabic joining — use 'words', "
               "'mask-reveal' or 'blur-in' for Arabic/mixed text")
            continue
        # timing
        if "data-anim-word" in n.attrs:
            wi = int(num(n.attrs["data-anim-word"], -1))
            if not (0 <= wi < len(words)):
                ce(f"#{nid}: data-anim-word={n.attrs['data-anim-word']} is not a word index in transcript.json")
                continue
            t = words[wi]["start"] - num(n.attrs.get("data-anim-lead"), 0.12)
            if not (s - 0.05 <= t <= e):
                cw(f"#{nid}: cue word w{wi} ({tc(words[wi]['start'])}) is outside the card window "
                   f"{tc(s)}–{tc(e)}")
        else:
            t = s + num(n.attrs.get("data-anim-at"), 0.0)
        t = q(max(s, min(t, e - 0.2)), fps)
        d = num(n.attrs.get("data-anim-duration"), base_d)
        ez = n.attrs.get("data-anim-ease", ease)
        stg = num(n.attrs.get("data-anim-stagger"), 0.06)
        S = f"#{nid}"
        direction = n.attrs.get("data-anim-from", "auto")
        if direction == "auto":
            direction = "right" if is_ar else "left"
        dist = num(n.attrs.get("data-anim-distance"), 60)
        L = []
        if kind == "fade-in":
            L.append(f"tl.fromTo({js(S)},{{opacity:0}},{{opacity:1,duration:{d},ease:{js(ez)}}},{t});")
        elif kind == "fade-out":
            L.append(f"tl.to({js(S)},{{opacity:0,duration:{d},ease:'power2.in'}},{t});")
        elif kind == "slide-in":
            axis, sign = {"left": ("x", -1), "right": ("x", 1), "top": ("y", -1), "up": ("y", 1),
                          "bottom": ("y", 1), "down": ("y", -1)}.get(direction, ("x", -1))
            L.append(f"tl.fromTo({js(S)},{{opacity:0,{axis}:{sign * dist}}},{{opacity:1,{axis}:0,duration:{d},ease:{js(ez)}}},{t});")
        elif kind == "scale-pop":
            L.append(f"tl.fromTo({js(S)},{{opacity:0,scale:0.6}},{{opacity:1,scale:1,duration:{d},ease:'back.out(1.7)'}},{t});")
        elif kind == "blur-in":
            L.append(f"tl.fromTo({js(S)},{{opacity:0,filter:'blur(16px)'}},{{opacity:1,filter:'blur(0px)',duration:{d},ease:{js(ez)}}},{t});")
        elif kind == "mask-reveal":
            start_clip = "inset(0 0 0 100%)" if direction == "right" else "inset(0 100% 0 0)" \
                if direction == "left" else "inset(100% 0 0 0)" if direction in ("bottom", "up") else "inset(0 0 100% 0)"
            L.append(f"tl.fromTo({js(S)},{{clipPath:{js(start_clip)}}},{{clipPath:'inset(0% 0% 0% 0%)',duration:{d},ease:'power2.inOut'}},{t});")
        elif kind == "words":
            spans = [x for x in n.walk() if "w" in x.attrs.get("class", "").split()]
            if has_arabic(txt) and n.direction() != "rtl":
                ce(f"#{nid}: Arabic/mixed text split into word spans needs an explicit RTL container "
                   "(class=\"ar\" or dir=\"rtl\" on it or a parent, NOT class=\"mixed\"). Word spans are "
                   "inline-blocks, which the bidi algorithm ignores, so the words come out in LTR order")
                continue
            if not spans:
                ce(f"#{nid}: 'words' needs each word wrapped as <span class=\"w\">…</span>")
                continue
            synced = [x for x in spans if "data-word" in x.attrs]
            if synced:
                for k, x in enumerate(spans):
                    if "id" not in x.attrs:
                        ce(f"#{nid}: synced word spans (data-word) each need an id")
                        break
                    wi = int(num(x.attrs.get("data-word"), -1))
                    tt = words[wi]["start"] - 0.08 if 0 <= wi < len(words) else t + k * stg
                    tt = q(max(s, min(tt, e - 0.2)), fps)
                    L.append(f"tl.fromTo('#{x.attrs['id']}',{{opacity:0,y:14}},{{opacity:1,y:0,duration:{min(d, 0.35)},ease:{js(ez)}}},{tt});")
            else:
                L.append(f"tl.fromTo({js(S + ' .w')},{{opacity:0,y:18}},{{opacity:1,y:0,duration:{d},ease:{js(ez)},stagger:{stg}}},{t});")
        elif kind in ("chars", "typewriter"):
            if not any("char" in x.attrs.get("class", "").split() for x in n.walk()):
                ce(f"#{nid}: '{kind}' needs <span class=\"char\"> per letter (Latin text only)")
                continue
            if kind == "chars":
                L.append(f"tl.fromTo({js(S + ' .char')},{{opacity:0,y:10,scale:0.8}},{{opacity:1,y:0,scale:1,duration:{d},ease:{js(ez)},stagger:{stg}}},{t});")
            else:
                L.append(f"tl.fromTo({js(S + ' .char')},{{opacity:0}},{{opacity:1,duration:0.01,stagger:{num(n.attrs.get('data-anim-stagger'), 0.045)}}},{t});")
        elif kind == "count-up":
            f0, f1 = num(n.attrs.get("data-anim-from-value"), 0), num(n.attrs.get("data-anim-to-value"), None)
            if f1 is None:
                ce(f"#{nid}: count-up needs data-anim-to-value")
                continue
            fmt = n.attrs.get("data-anim-format", ".0f")
            pre, suf = n.attrs.get("data-anim-prefix", ""), n.attrs.get("data-anim-suffix", "")
            digits = n.attrs.get("data-anim-digits", "latin")
            L.append(f"(function(){{var o={{v:{f0}}};tl.to(o,{{v:{f1},duration:{max(d, 0.9)},ease:'power2.out',"
                     f"onUpdate:function(){{var el=document.querySelector({js(S)});if(el)el.textContent="
                     f"{js(pre)}+__fmt(o.v,{js(fmt)},{js(digits)})+{js(suf)};}}}},{t});}})();")
        elif kind == "draw-path":
            L.append(f"(function(){{var r=document.querySelector({js(S)});if(!r)return;var els=r.matches('path,line,polyline,circle,rect,ellipse')?[r]:r.querySelectorAll('path,line,polyline,circle,rect,ellipse');"
                     f"els.forEach(function(el,i){{var Lg=el.getTotalLength?el.getTotalLength():1000;tl.fromTo(el,{{strokeDasharray:Lg,strokeDashoffset:Lg}},{{strokeDashoffset:0,duration:{d},ease:'power2.inOut'}},{t}+i*{stg});}});}})();")
        elif kind in ("grow-x", "grow-y"):
            prop = "scaleX" if kind == "grow-x" else "scaleY"
            og = ("right center" if direction == "right" else "left center") if kind == "grow-x" else "center bottom"
            L.append(f"tl.fromTo({js(S)},{{{prop}:0,transformOrigin:{js(og)}}},{{{prop}:1,duration:{d},ease:{js(ez)}}},{t});")
        elif kind == "highlight":
            if "hl" not in n.attrs.get("class", "").split():
                ce(f"#{nid}: 'highlight' needs class=\"hl\" on the element")
                continue
            L.append(f"tl.fromTo({js(S)},{{backgroundSize:'0% 100%'}},{{backgroundSize:'100% 100%',duration:{max(d, 0.5)},ease:'power2.inOut'}},{t});")
        elif kind == "morph-to":
            try:
                props = json.loads(html.unescape(n.attrs.get("data-anim-props", "{}")))
            except json.JSONDecodeError:
                ce(f"#{nid}: data-anim-props is not valid JSON")
                continue
            props.update({"duration": d, "ease": ez})
            L.append(f"tl.to({js(S)},{js(props)},{t});")
        elif kind == "float":
            period = num(n.attrs.get("data-anim-duration"), 2.2)
            reps = max(0, int((e - t) / period) - 1)
            L.append(f"tl.to({js(S)},{{y:-{dist if dist != 60 else 8},duration:{period},ease:'sine.inOut',yoyo:true,repeat:{reps}}},{t});")
        anims.append(t)
        js_lines.append(f"// {cid} #{nid} {kind} @ {tc(t)}")
        js_lines.extend(L)

    if anims and min(anims) - s > 1.0:
        def visible_now(nd):
            if nd.attrs.get("data-anim"):
                return ""
            media = nd.tag == "img" or (nd.tag == "svg" and not any(
                x.attrs.get("data-anim") for x in nd.walk()))
            own = "".join(nd.text) + ("img" if media else "")
            return own + "".join(visible_now(ch) for ch in nd.children)
        if not re.sub(r"\s+", "", visible_now(tree.root)):
            cw(f"first element animates in {min(anims) - s:.1f}s after the card appears — the card "
               "sits empty; start the card later or reveal something at once")
    # editable controls + stable ids + clickable text, for HyperFrames Studio / SYRA Studio (controls.py)
    used = set(all_dom_ids)
    ctl = apply_controls(markup, cid, scope, ctx["tokens"], used, ce, cw, at=ctx["controls_at"])
    for nid in used - set(all_dom_ids):
        all_dom_ids[nid] = cid
    if ctl["css"]:
        css = f"{css}\n{ctl['css']}"
    ctx["variables"].extend(ctl["variables"])
    if len(ctx["errors"]) > n_err:
        return None
    return {"css": css, "markup": ctl["markup"], "js": js_lines, "anims": anims}


def enter_exit(cid: str, c: dict, cw) -> tuple[str, str]:
    enter = c.get("enter", "fade")
    if enter not in ENTERS:
        cw(f"enter '{enter}' unknown — using fade")
        enter = "fade"
    exit_ = c.get("exit", "fade")
    if exit_ not in ("fade", "none"):
        cw(f"exit '{exit_}' unknown — using fade")
        exit_ = "fade"
    return enter, exit_


def fill_fields(frag: str, fields: dict, piece: str, err) -> str:
    """{{name}} in a style piece -> the storyboard's chrome.fields[name] (escaped)."""
    def sub(m):
        k = m.group(1)
        if k not in fields or not str(fields[k]).strip():
            err(f"{piece}: needs storyboard chrome.fields.{k} (the style's {piece} shows it)")
            return ""
        return html.escape(str(fields[k]))
    return re.sub(r"\{\{\s*([\w-]+)\s*\}\}", sub, frag)


def audio_length(path: Path) -> float:
    return float(probe(path)["duration"])


# ---------------------------------------------------------------- main build
def build(wd: Path, strict: bool, controls_at: str | None = None) -> int:
    errors, warnings = [], []

    def err(m):
        errors.append(m)

    def warn(m):
        warnings.append(m)

    sb_path = wd / "storyboard.json"
    if not sb_path.exists():
        sys.exit(f"[error] {sb_path} missing — write the storyboard first (references/storyboard-and-cards.md)")
    meta = load_json(wd / "metadata.json")
    if not meta.get("style") or not (wd / "chrome.json").exists():
        sys.exit("[error] this work dir wasn't prepared for a style — run prepare.py <voiceover> --style <course>/_course/style")
    style = load_style(meta["style"])
    sdir = style_dir(meta["style"])
    timing = load_json(wd / "chrome.json")
    sb = load_json(sb_path)
    words = load_json(wd / "transcript.json") if (wd / "transcript.json").exists() else []
    resolved_p = sdir / "tokens.resolved.json"
    if not resolved_p.exists():
        sys.exit(f"[error] {resolved_p} missing — run `python design.py build --style {meta['style']}` first")
    design = load_json(resolved_p)
    tokens_css = (sdir / "tokens.css").read_text(encoding="utf-8")
    for fp in design.get("font_problems", []):
        warn(f"style font problem: {fp} — text will fall back to a generic font; fix and re-run design.py build")

    fps = float(meta["fps"])
    duration = float(meta["duration"])  # the master timeline (prepare.py), whole frames
    ctx = {
        "words": words, "fps": fps, "design": design, "errors": errors, "all_dom_ids": {}, "variables": [],
        "ease": design.get("motion", {}).get("ease", "power3.out"),
        "base_d": float(design.get("motion", {}).get("duration", 0.45)),
        # the colours a card's colour control may offer (controls.py): the style's hex tokens
        "tokens": {k: v for k, v in design["vars"].items() if k.startswith("--") and re.fullmatch(r"#[0-9a-fA-F]{3,8}", str(v))},
        "controls_at": controls_at,
    }
    body0, body1 = timing["body"]
    compiled: list[dict] = []  # every host, in stacking order once sorted by track

    # ---------------- the style's frame: background, intro, outro, overlay (the same in every video of the style)
    fields = (sb.get("chrome") or {}).get("fields") or {}
    windows = {"background": [0.0, duration], "intro": timing.get("intro"), "outro": timing.get("outro"),
               "overlay": [0.0, duration] if (style.get("overlay") or {}).get("during") == "all" else [body0, body1],
               "body": [body0, body1]}
    for piece in CHROME:
        spec = style.get(piece) or {}
        win = windows[piece]
        if not spec.get("file") or not win or win[1] - win[0] < 1 / fps:
            continue
        fp = sdir / spec["file"]
        if not fp.exists():
            err(f"{piece}: {fp} missing (style.json names it)")
            continue
        frag = fill_fields(fp.read_text(encoding="utf-8"), fields, piece, err)
        s, e = q(win[0], fps), q(min(win[1], duration), fps)

        def cw(m, piece=piece):
            warn(f"{piece} (style): {m}")

        def ce(m, piece=piece):
            err(f"{piece} (style): {m}")

        out = compile_fragment(piece, frag, s, e, ctx, ce, cw)
        if out is None:
            continue
        enter, exit_ = enter_exit(piece, spec, cw)
        compiled.append({"id": piece, "start": s, "end": e, "box": dict(FULL), "css": out["css"],
                         "markup": out["markup"], "js": out["js"], "enter": enter, "exit": exit_, "zone": "full",
                         "chrome": True, "hash": hashlib.sha1(frag.encode("utf-8")).hexdigest()[:12]})

    # ---------------- the scenes (the creative body)
    cards = sorted(sb.get("cards", []), key=lambda c: num(c.get("start"), 0))
    if not cards:
        err("storyboard has no cards")
    seen_ids = set()
    track_ends: list[float] = []
    body_cards = []
    for c in cards:
        cid = str(c.get("id", "")).strip()
        if not re.fullmatch(r"[A-Za-z][\w-]*", cid or "-"):
            err(f"card id '{cid}' must start with a letter and use only letters/digits/-/_")
            continue
        if cid in CHROME:
            err(f"card id '{cid}' is the style's own piece — pick another id")
            continue
        if cid in seen_ids:
            err(f"duplicate card id {cid}")
        seen_ids.add(cid)
        s, e = q(num(c.get("start"), -1), fps), q(num(c.get("end"), -1), fps)
        if s < 0 or e <= s:
            err(f"{cid}: needs start < end (got {c.get('start')}–{c.get('end')})")
            continue
        if e > duration:
            warn(f"{cid}: end {e} clamped to video length {duration}")
            e = duration
        if e - s < 1.2:
            warn(f"{cid}: only {e - s:.2f}s on screen — too short to read; aim for ≥1.5s")
        if s < body0 - 0.05 or e > body1 + 0.05:
            warn(f"{cid}: {tc(s)}–{tc(e)} reaches into the style's intro/outro ({tc(body0)}–{tc(body1)} is the body)")
        if c.get("layout") not in (None, "full"):
            warn(f"{cid}: layout '{c['layout']}' is for talking-head videos — ignored (scenes fill the frame)")
        zone = c.get("zone", "full")
        if zone == "custom":
            b = c.get("bounds") or {}
            box = {k: int(b.get(k, 0)) for k in ("x", "y", "w", "h")}
        elif zone in ZONES:
            box = dict(ZONES[zone])
        else:
            err(f"{cid}: unknown zone '{zone}'. Use {'|'.join(ZONES)}|custom")
            continue

        # track assignment (no two overlapping cards on one track)
        for ti, te in enumerate(track_ends):
            if te <= s:
                track = ti
                track_ends[ti] = e
                break
        else:
            track_ends.append(e)
            track = len(track_ends) - 1

        frag_path = wd / "cards" / f"{cid}.html"
        if not frag_path.exists():
            err(f"{cid}: missing {frag_path.relative_to(wd)}")
            continue
        frag = frag_path.read_text(encoding="utf-8")

        def cw(m, cid=cid):
            warn(f"{cid}: {m}")

        def ce(m, cid=cid):
            err(f"{cid}: {m}")

        out = compile_fragment(cid, frag, s, e, ctx, ce, cw)
        if out is None:
            continue
        enter, exit_ = enter_exit(cid, c, cw)
        off = {"slide-up": box["y"] + box["h"] + 40 > H, "slide-left": box["x"] + box["w"] + 60 > W,
               "slide-right": box["x"] - 60 < 0}.get(enter)
        if off:
            ce(f"enter '{enter}' moves this {box['w']}×{box['h']} card off the canvas (HyperFrames' check fails "
               "it) — use fade, scale, mask or none, or move the elements inside the scene instead")
            continue
        body_cards.append({"id": cid, "start": s, "end": e, "box": box, "lane": track, "css": out["css"],
                           "markup": out["markup"], "js": out["js"], "enter": enter, "exit": exit_, "zone": zone,
                           "chrome": False, "hash": hashlib.sha1(frag.encode("utf-8")).hexdigest()[:12]})

    # nothing designed on screen for a long stretch of the body: the frame is only the background there
    spans = sorted((cc["start"], cc["end"]) for cc in body_cards)
    t = body0
    for s, e in spans + [(body1, body1)]:
        if s - t > MAX_GAP:
            warn(f"nothing but the background from {tc(t)} to {tc(s)} ({s - t:.1f}s) — every moment of the body "
                 "should have something designed on screen")
        t = max(t, e)

    # ---------------- tracks: 1 the voiceover, then background, the scenes' lanes, overlay, intro/outro on top
    n_lanes = max(1, len(track_ends))
    for cc in compiled + body_cards:
        cc["track"] = {"background": 2, "overlay": 3 + n_lanes, "intro": 4 + n_lanes, "outro": 4 + n_lanes}.get(
            cc["id"], 3 + cc.get("lane", 0))
    hosts_all = sorted(compiled + body_cards, key=lambda cc: (cc["track"], cc["start"]))

    # ---------------- the style's fixed sounds (an intro sting, an outro tail …)
    sound_clips = []
    for k, snd in enumerate(style.get("sounds") or []):
        fp = sdir / str(snd.get("file", ""))
        if not fp.is_file() or (sdir / "chrome") not in fp.resolve().parents:
            err(f"style sound {snd.get('file')!r}: needs to be a file inside {sdir / 'chrome'}")
            continue
        anchor = snd.get("at", "intro")
        base = (windows.get(anchor) or [None])[0] if isinstance(anchor, str) else num(anchor, None)
        if base is None:
            continue  # this video has no such piece
        st = q(max(0.0, base + num(snd.get("offset"), 0)), fps)
        if st >= duration:
            continue
        ln = q(min(audio_length(fp), duration - st), fps)
        vol = round(10 ** (num(snd.get("volume_db"), 0) / 20), 4)
        sound_clips.append({"id": f"style-sound-{k + 1}", "src": f"style/{fp.resolve().relative_to((sdir / 'chrome').resolve()).as_posix()}",
                            "start": st, "duration": ln, "volume": vol})

    # ---------------- card host lifecycle
    host_js = []
    for cc in hosts_all:
        sel = js(f'.card-host[data-card-id="{cc["id"]}"]')
        s, e = cc["start"], cc["end"]
        din = min(ctx["base_d"], (e - s) / 3)
        host_js.append(f"tl.set({sel},{{visibility:'visible'}},{s});")
        frm, to = {"fade": ("{opacity:0}", "{opacity:1"),
                   "slide-up": ("{opacity:0,y:40}", "{opacity:1,y:0"),
                   "slide-left": ("{opacity:0,x:60}", "{opacity:1,x:0"),
                   "slide-right": ("{opacity:0,x:-60}", "{opacity:1,x:0"),
                   "scale": ("{opacity:0,scale:0.92}", "{opacity:1,scale:1"),
                   "mask": ("{opacity:1,clipPath:'inset(0 0 100% 0)'}", "{opacity:1,clipPath:'inset(0% 0% 0% 0%)'"),
                   "none": ("{opacity:1}", "{opacity:1")}[cc["enter"]]
        host_js.append(f"tl.fromTo({sel},{frm},{to},duration:{q(din, fps) or 0.01},ease:{js(ctx['ease'])}}},{s});")
        if e < duration - 0.02:
            if cc["exit"] == "fade":
                host_js.append(f"tl.to({sel},{{opacity:0,duration:0.3,ease:'power2.in'}},{q(max(s, e - 0.3), fps)});")
            host_js.append(f"tl.set({sel},{{visibility:'hidden'}},{e});")

    if errors:
        print("\n".join(f"[ERROR] {m}" for m in errors))
        print("\n".join(f"[warn]  {m}" for m in warnings))
        print(f"[build] {len(errors)} error(s) — nothing written. Fix and re-run.")
        return 1

    # ---------------- assemble
    pub = wd / "public"
    (pub / "vendor").mkdir(parents=True, exist_ok=True)
    shutil.copy2(SKILL_DIR / "assets" / "vendor" / "gsap.min.js", pub / "vendor" / "gsap.min.js")
    if (sdir / "fonts").exists():
        shutil.copytree(sdir / "fonts", pub / "fonts", dirs_exist_ok=True)
    if (sdir / "chrome").exists():  # the style's logos, pictures and sounds: chrome/x.svg is style/x.svg
        shutil.copytree(sdir / "chrome", pub / "style", dirs_exist_ok=True,
                        ignore=shutil.ignore_patterns("*.html", "*.md"))
    if not (pub / "voiceover.wav").exists():
        print("[ERROR] public/voiceover.wav missing — run prepare.py first")
        return 1

    fams = ", ".join(f'"{f}"' for f in design.get("concrete_families", ["Inter"]))
    hosts = []
    for z, cc in enumerate(hosts_all, start=2):
        b = cc["box"]
        hosts.append(
            f'<div id="{cc["id"]}-host" class="card-host clip" data-card-id="{cc["id"]}" data-zone="{cc["zone"]}" data-start="{cc["start"]}" '
            f'data-duration="{q(cc["end"] - cc["start"], fps)}" data-track-index="{cc["track"]}" '
            f'style="left:{b["x"]}px;top:{b["y"]}px;width:{b["w"]}px;height:{b["h"]}px;z-index:{z};visibility:hidden;opacity:0;">\n'
            f'<div class="card">\n{cc["markup"]}\n</div></div>')
    audio = [f'<audio id="voiceover" class="clip" src="voiceover.wav" data-start="0" data-duration="{duration}" '
             f'data-track-index="1" data-volume="1"></audio>']
    for k, snd in enumerate(sound_clips):
        audio.append(f'<audio id="{snd["id"]}" class="clip" src="{snd["src"]}" data-start="{snd["start"]}" '
                     f'data-duration="{snd["duration"]}" data-track-index="{5 + n_lanes + k}" data-volume="{snd["volume"]}"></audio>')
    card_css = "\n".join(cc["css"] for cc in hosts_all)
    timeline = "\n".join(host_js + [ln for cc in hosts_all for ln in cc["js"]])

    page = f"""<!doctype html>
<html lang="en"{variables_attr(ctx["variables"])}>
<head>
<meta charset="utf-8" />
<!-- generated by course-animate/scripts/build_composition.py — edit storyboard.json / cards/*.html, not this file -->
<style>
{tokens_css}
* {{ box-sizing: border-box; }}
html, body {{ margin:0; padding:0; width:{W}px; height:{H}px; overflow:hidden; background: var(--bg);
  font-family: {fams}, sans-serif; color: var(--text); }}
#stage {{ position:relative; width:{W}px; height:{H}px; overflow:hidden; background: var(--bg); }}
.card-host {{ position:absolute; pointer-events:none; }}
.card-host [data-editable] {{ pointer-events:auto; }}
.card-host .card {{ position:relative; width:100%; height:100%; }}
.card-host .w, .card-host .char {{ display:inline-block; }}
.hl {{ background-image: linear-gradient(var(--hl-color, var(--accent-0)), var(--hl-color, var(--accent-0)));
  background-repeat:no-repeat; background-size:0% 100%; background-position:0 100%; padding:0 .12em; border-radius:.12em; }}
.ar .hl, .hl.ar, [dir="rtl"] .hl {{ background-position:100% 100%; }}
{card_css}
</style>
</head>
<body>
<div id="stage" data-composition-id="animate" data-start="0" data-duration="{duration}" data-fps="{int(fps) if fps == int(fps) else fps}" data-width="{W}" data-height="{H}">
{chr(10).join(audio)}
{chr(10).join(hosts)}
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
{timeline}
  window.__timelines = window.__timelines || {{}};
  window.__timelines["animate"] = tl;
}})();
</script>
</div>
</body>
</html>
"""
    (pub / "index.html").write_text(page, encoding="utf-8")

    motion = {"duration": duration, "assertions": []}
    for cc in hosts_all:
        sel = f'.card-host[data-card-id="{cc["id"]}"]'
        motion["assertions"].append({"kind": "appearsBy", "selector": sel,
                                     "bySec": round(min(cc["end"], cc["start"] + 0.6), 3)})
        motion["assertions"].append({"kind": "staysInFrame", "selector": sel})
    save_json(pub / "index.motion.json", motion)

    pieces = {cc["id"]: [cc["start"], cc["end"]] for cc in compiled}
    report = {
        "duration": duration, "fps": fps, "style": meta["style"], "voice_offset": meta.get("voice_offset", 0),
        "cards": len(body_cards), "chrome": pieces, "style_sounds": [s["src"] for s in sound_clips],
        "hero_times": sorted(round((cc["start"] + cc["end"]) / 2, 2) for cc in hosts_all if cc["id"] not in ("background", "overlay")),
        "card_hashes": {cc["id"]: cc["hash"] for cc in hosts_all},
        "warnings": warnings,
        "controls": [v["id"] for v in ctx["variables"]], "controls_at": controls_at,
    }
    save_json(wd / "build_report.json", report)
    for m in warnings:
        print(f"[warn]  {m}")
    print(f"[build] OK — style {meta['style']}: {', '.join(pieces) or 'no fixed pieces'}; {len(body_cards)} scene(s), "
          f"{len(sound_clips)} style sound(s), {len(ctx['variables'])} control(s), length {tc(duration)}. Wrote public/index.html")
    if controls_at:
        print(f"[build] QA build: every control at its {controls_at}. Check it with `render.py --check-only` and look at "
              "the snapshots, then build again without --controls before rendering (render.py refuses this build)")
    if strict and warnings:
        print("[build] --strict: warnings present")
        return 1
    return 0


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("workdir")
    ap.add_argument("--strict", action="store_true")
    ap.add_argument("--controls", choices=["max", "min"],
                    help="QA build with every editable control at its limit (never render this build)")
    a = ap.parse_args()
    sys.exit(build(Path(a.workdir).resolve(), a.strict, a.controls))


if __name__ == "__main__":
    main()
