#!/usr/bin/env python3
"""Compile storyboard.json + cards/*.html + sketches/*.svg into a HyperFrames composition (public/index.html).

You (the agent) write the creative parts: the storyboard (which board is up when), one HTML fragment per
board, and the drawings. This script does the fiddly, error-prone parts deterministically:

  * the voice is the only audio and sets the length of the video, plus a short tail
  * pen-draw / pen-write / wash go to the marker (assets/vendor/whiteboard.js); every other data-anim-*
    declaration goes into ONE paused GSAP timeline, as in the animate skill
  * cue sync: data-anim-word="<word index>" starts a drawing as that word is spoken
  * <g data-sketch="name"> pulls in a drawing from sketches/ (fresh) or library/sketches/, part by part
  * per-card CSS is auto-scoped, design tokens + local fonts are inlined
  * Arabic safety checks (no per-letter splitting, direction set, no letter-spacing)
  * writes index.motion.json so `hyperframes check` verifies every board actually appears
  * editing: stable ids, clickable text and the cards' declared controls (controls.py) as composition
    variables. --controls max|min builds with every control at its limit, for QA only (render.py refuses it)

Usage:
  python build_composition.py <workdir> [--design-dir DIR] [--strict] [--controls max|min]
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
from common import SKILL_DIR, has_arabic, load_config, load_json, save_json, tc  # noqa: E402
from controls import apply_controls, variables_attr  # noqa: E402

FORMATS = {"9:16": (1080, 1920), "16:9": (1920, 1080), "1:1": (1080, 1080), "4:5": (1080, 1350)}
# what Reels/TikTok/Shorts cover with their own buttons and captions; the board's content stays inside the rest
SAFE_REELS = {"top": 270, "bottom": 480, "left": 70, "right": 140}
SAFE_PLAIN = 64

GSAP_KINDS = {"fade-in", "fade-out", "slide-in", "scale-pop", "blur-in", "mask-reveal", "words", "chars",
              "count-up", "draw-path", "grow-x", "grow-y", "highlight", "morph-to", "float", "typewriter"}
PEN_KINDS = {"pen-draw": "draw", "pen-write": "write", "wash": "wash"}
KINDS = GSAP_KINDS | set(PEN_KINDS)
ENTERS = {"fade", "slide-up", "slide-left", "slide-right", "scale", "mask", "none", "pan-up", "pan-left", "pan-right"}
EXITS = {"erase", "fade", "none", "pan-up", "pan-left", "pan-right"}
# camera pans: a board leaving with exit pan-X and the next arriving with enter pan-X travel a whole frame together,
# like one camera move across a bigger canvas. Start the next card PAN seconds before the previous one ends.
PAN = 0.9
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}

SKETCH_TAG = re.compile(r"<g\b([^>]*?\bdata-sketch\s*=\s*\"([\w-]+)\"[^>]*?)(?:/>|>\s*</g>)", re.S)
ATTR = re.compile(r"([\w:-]+)\s*=\s*\"([^\"]*)\"")
PART = re.compile(r"<g\b([^>]*?\bdata-part\s*=\s*\"([\w-]+)\"[^>]*)>")
LINE_STYLE = {"stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "fill", "opacity"}

MARKER = """<svg id="wb-pen" width="1" height="1" aria-hidden="true"><g transform="rotate(-52) scale({scale})">
<path d="M1 0L24 -9L24 9Z" fill="var(--wb-pen-color, var(--text))"/>
<rect x="23" y="-13" width="16" height="26" rx="2" fill="var(--text)"/>
<rect x="38" y="-18" width="176" height="36" rx="8" fill="var(--surface)" stroke="var(--text)" stroke-width="3"/>
<rect x="172" y="-18" width="42" height="36" rx="8" fill="var(--wb-pen-color, var(--text))" stroke="var(--text)" stroke-width="3"/>
<rect x="52" y="-10" width="96" height="6" rx="3" fill="var(--text)" fill-opacity="0.16"/>
</g></svg>"""

INK = """<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
<filter id="wb-ink" x="-3%" y="-3%" width="106%" height="106%" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency="0.014" numOctaves="2" seed="7" result="big"/>
<feDisplacementMap in="SourceGraphic" in2="big" scale="{big}" xChannelSelector="R" yChannelSelector="G" result="bent"/>
<feTurbulence type="fractalNoise" baseFrequency="0.6" numOctaves="2" seed="11" result="fine"/>
<feDisplacementMap in="bent" in2="fine" scale="{fine}" xChannelSelector="G" yChannelSelector="R"/></filter>
<filter id="wb-ink-text" x="-4%" y="-8%" width="108%" height="116%" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="2" seed="17" result="fine"/>
<feDisplacementMap in="SourceGraphic" in2="fine" scale="1.8" xChannelSelector="R" yChannelSelector="G"/></filter>
<filter id="wb-grain" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="5" result="n"/>
<feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.9 0 0 0 -0.34" result="a"/>
<feFlood style="flood-color:var(--text);flood-opacity:0.07"/><feComposite in2="a" operator="in"/></filter>
</defs></svg>"""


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
            warn("fonts belong in the design system (design/tokens.json), not in a card — @font-face ignored")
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


# ---------------------------------------------------------------- sketches
def sketch_inner(src: str) -> tuple[str, list[float], dict]:
    """The drawing inside a sketch file, its viewBox, and the line style set on its <svg>."""
    m = re.search(r"<svg\b([^>]*)>(.*)</svg>", src, re.S | re.I)
    if not m:
        raise ValueError("not an <svg> file")
    vb = re.search(r"viewBox\s*=\s*\"([^\"]+)\"", m.group(1), re.I)
    box = [float(v) for v in re.split(r"[\s,]+", vb.group(1).strip())] if vb else [0.0, 0.0, 1000.0, 1000.0]
    style = {k: v for k, v in ATTR.findall(m.group(1)) if k in LINE_STYLE}
    return re.sub(r"<!--.*?-->", "", m.group(2), flags=re.S).strip(), box, style


def expand_sketches(markup: str, wd: Path, cid: str, used: list[dict], err) -> str:
    """<g data-sketch="plant" id="c02-plant" data-at="120 400 600" data-anim="pen-draw" data-anim-word="12"
    data-cues='{"stem": 14}'></g> → the drawing inline, each <g data-part> its own timed piece of the marker."""
    def one(m):
        attrs = dict(ATTR.findall(m.group(1)))
        # data-cues holds JSON in single quotes; the main ATTR pattern only reads double-quoted values
        cues_m = re.search(r"data-cues\s*=\s*'([^']*)'", m.group(1))
        name = m.group(2)
        gid = attrs.get("id")
        if not gid:
            err(f"<g data-sketch=\"{name}\"> needs an id prefixed with the card id (e.g. {cid}-{name})")
            return m.group(0)
        fresh, lib = wd / "sketches" / f"{name}.svg", SKILL_DIR / "library" / "sketches" / f"{name}.svg"
        path = fresh if fresh.exists() else lib if lib.exists() else None
        if path is None:
            err(f"no drawing '{name}': write sketches/{name}.svg (fresh), or use one in library/sketches/")
            return m.group(0)
        used.append({"name": name, "card": cid, "source": "fresh" if path == fresh else "library"})
        try:
            inner, box, line_style = sketch_inner(path.read_text(encoding="utf-8"))
        except ValueError as e:
            err(f"sketch '{name}': {e}")
            return m.group(0)
        try:
            cues = json.loads(html.unescape(cues_m.group(1))) if cues_m else {}
        except json.JSONDecodeError:
            err(f"#{gid}: data-cues is not valid JSON")
            cues = {}
        seen = set()
        first_part = PART.search(inner)
        first = first_part.group(2) if first_part else None
        lead = f' data-anim-lead="{attrs["data-anim-lead"]}"' if "data-anim-lead" in attrs else ""
        share = f' data-anim-group="{gid}" data-anim-group-duration="{attrs["data-anim-duration"]}"' if "data-anim-duration" in attrs else ""

        def part(pm):
            pn = pm.group(2)
            seen.add(pn)
            extra = f' id="{gid}-{pn}" data-anim="{attrs.get("data-anim", "pen-draw")}"{share}'
            if pn in cues:
                extra += f' data-anim-word="{cues[pn]}"{lead}'
            elif pn == first and "data-anim-word" in attrs:      # the group's own cue starts the first part
                extra += f' data-anim-word="{attrs["data-anim-word"]}"{lead}'
            elif pn == first and "data-anim-at" in attrs:
                extra += f' data-anim-at="{attrs["data-anim-at"]}"'
            else:
                extra += ' data-anim-follow="1"'
            return f"<g{pm.group(1)}{extra}>"

        body = PART.sub(part, inner)
        for k in cues:
            if k not in seen:
                err(f"#{gid}: data-cues names part '{k}', but {path.name} has: {', '.join(sorted(seen)) or 'no parts'}")
        at = attrs.get("data-at")
        tr = attrs.get("transform", "")
        if at:                                     # data-at="x y width": put the drawing there, at that width
            try:
                x, y, w = [float(v) for v in at.split()]
                k = w / (box[2] or 1)
                tr = f"translate({x} {y}) scale({k:.5f}) translate({-box[0]} {-box[1]})"
            except ValueError:
                err(f"#{gid}: data-at must be 'x y width'")
        keep = [f'id="{gid}"', f'data-drawing="{name}"']
        if tr:
            keep.append(f'transform="{tr}"')
        if not seen:                              # no parts: the drawing is timed as one piece
            for k in ("data-anim", "data-anim-word", "data-anim-at", "data-anim-duration", "data-anim-lead", "data-anim-follow"):
                if k in attrs:
                    keep.append(f'{k}="{attrs[k]}"')
        # the line style set on the sketch's <svg>; what the board's <g> says on top of it wins
        for k, v in {**line_style, **{k: attrs[k] for k in LINE_STYLE if k in attrs}}.items():
            keep.append(f'{k}="{v}"')
        for k in ("class", "style", "data-control", "data-control-label", "data-control-color", "data-control-prop", "data-control-size"):
            if k in attrs:
                keep.append(f'{k}="{attrs[k]}"')
        return f"<g {' '.join(keep)}>\n{body}\n</g>"

    return SKETCH_TAG.sub(one, markup)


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


def canvas_of(sb: dict, cfg: dict) -> tuple[int, int]:
    c = sb.get("canvas") or {}
    if c.get("format"):
        if c["format"] not in FORMATS:
            sys.exit(f"[error] canvas.format must be one of {', '.join(FORMATS)}")
        return FORMATS[c["format"]]
    return int(c.get("width") or cfg["canvas"]["width"]), int(c.get("height") or cfg["canvas"]["height"])


# ---------------------------------------------------------------- main build
def build(wd: Path, design_dir: Path, strict: bool, controls_at: str | None = None) -> int:
    cfg = load_config()
    errors, warnings = [], []

    def err(m):
        errors.append(m)

    def warn(m):
        warnings.append(m)

    sb_path = wd / "storyboard.json"
    if not sb_path.exists():
        sys.exit(f"[error] {sb_path} missing — write the storyboard first (see references/storyboard-and-cards.md)")
    sb = load_json(sb_path)
    meta = load_json(wd / "metadata.json")
    words = load_json(wd / "transcript.json") if (wd / "transcript.json").exists() else []
    resolved_p = design_dir / "tokens.resolved.json"
    if not resolved_p.exists():
        sys.exit(f"[error] {resolved_p} missing — run `python design.py build` first")
    design = load_json(resolved_p)
    tokens_css = (design_dir / "tokens.css").read_text(encoding="utf-8")
    for fp in design.get("font_problems", []):
        warn(f"design font problem: {fp} — text will fall back to a generic font; fix and re-run design.py build")

    W, H = canvas_of(sb, cfg)
    board = sb.get("board", {})
    fps = float(sb.get("canvas", {}).get("fps") or cfg["canvas"]["fps"])
    tail = num(board.get("tail"), 0.6)
    voice_len = float(meta["duration"])
    duration = round(int((voice_len + tail) * fps + 1e-6) / fps, 4)
    ease = design.get("motion", {}).get("ease", "power3.out")
    base_d = float(design.get("motion", {}).get("duration", 0.45))

    sa = board.get("safe_area", "reels" if H > W else "plain")
    if isinstance(sa, dict):
        safe = {k: int(num(sa.get(k), SAFE_PLAIN)) for k in ("top", "bottom", "left", "right")}
    elif sa == "reels":
        safe = dict(SAFE_REELS)
    elif sa == "none":
        safe = dict(top=0, bottom=0, left=0, right=0)
    else:
        safe = dict(top=SAFE_PLAIN, bottom=SAFE_PLAIN, left=SAFE_PLAIN, right=SAFE_PLAIN)
    zones = {
        "full": {"x": 0, "y": 0, "w": W, "h": H},
        "safe": {"x": safe["left"], "y": safe["top"], "w": W - safe["left"] - safe["right"], "h": H - safe["top"] - safe["bottom"]},
    }

    # ---------------- cards
    cards = sorted(sb.get("cards", []), key=lambda c: num(c.get("start"), 0))
    if not cards:
        err("storyboard has no cards")
    seen_ids, all_dom_ids = set(), {}
    compiled_cards, js_lines, pen_events, sketches_used = [], [], [], []
    inline_drawings = 0
    # the colours a card's colour control may offer (controls.py): the design system's hex tokens
    tokens = {k: v for k, v in design["vars"].items() if k.startswith("--") and re.fullmatch(r"#[0-9a-fA-F]{3,8}", str(v))}
    palette = {v.lower() for k, v in design["vars"].items() if k.startswith("--") and str(v).startswith("#")}
    variables: list[dict] = []
    prev_end = 0.0

    for c in cards:
        cid = str(c.get("id", "")).strip()
        if not re.fullmatch(r"[A-Za-z][\w-]*", cid or "-"):
            err(f"card id '{cid}' must start with a letter and use only letters/digits/-/_")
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
        zone = c.get("zone", "full")
        if zone == "custom":
            b = c.get("bounds") or {}
            box = {k: int(b.get(k, 0)) for k in ("x", "y", "w", "h")}
        elif zone in zones:
            box = dict(zones[zone])
        else:
            err(f"{cid}: unknown zone '{zone}'. Use full|safe|custom")
            continue
        prev_end = max(prev_end, e)

        frag_path = wd / "cards" / f"{cid}.html"
        if not frag_path.exists():
            err(f"{cid}: missing {frag_path.relative_to(wd)}")
            continue
        frag = frag_path.read_text(encoding="utf-8")
        scope = f'.card-host[data-card-id="{cid}"]'

        def cw(m, cid=cid):
            warn(f"{cid}: {m}")

        def ce(m, cid=cid):
            err(f"{cid}: {m}")

        if re.search(r"<script", frag, re.I):
            ce("no <script> in cards — declare motion with data-anim-* attributes")
        if re.search(r"\son\w+\s*=", frag, re.I):
            ce("no inline event handlers (onclick=…)")
        if re.search(r"(src|href)\s*=\s*['\"]\s*(https?:)?//", frag, re.I) or re.search(r"url\(\s*['\"]?https?:", frag, re.I):
            ce("remote URL found — download assets into public/ (fetch_logo.py) and use relative paths")
        styles = re.findall(r"<style[^>]*>(.*?)</style>", frag, re.S | re.I)
        markup = re.sub(r"<style[^>]*>.*?</style>", "", frag, flags=re.S | re.I).strip()
        markup = expand_sketches(markup, wd, cid, sketches_used, ce)
        markup = re.sub(r'(<svg\b(?=[^>]*\bclass\s*=\s*"[^"]*\bboard\b)(?![^>]*\bviewBox\b)[^>]*?)>',
                        rf'\1 viewBox="0 0 {box["w"]} {box["h"]}">', markup, flags=re.I)
        css = "\n".join(scope_css(st, scope, cw) for st in styles)
        # var(--x, #fallback) is the design colour: its fallback only matters when a sketch is opened on its own
        # only declarations, because a selector like #c02-a would read as a colour
        coloured = " ".join(re.findall(r"\{([^{}]*)\}", css)) + " " + " ".join(re.findall(r'(?:stroke|fill|color)\s*=\s*"([^"]*)"', markup))
        for hx in set(re.findall(r"#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b", re.sub(r"var\([^()]*\)", "", coloured))):
            if hx.lower() not in palette and hx.lower() not in ("#fff", "#ffffff", "#000", "#000000"):
                cw(f"colour {hx} is not in the design system — use var(--accent-N)/var(--text)/…")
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
            if n.tag == "text" and any(x.attrs.get("data-anim") == "pen-draw" for x in _ancestors(n)):
                ce("SVG <text> has no strokes for the marker to follow — put the words in an HTML element with pen-write")
            if n.tag in ("image", "foreignobject"):
                cw(f"<{n.tag}> inside a drawing can't be drawn stroke by stroke")

        # ---- compile data-anim
        anims = []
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
                ce(f"#{nid}: '{kind}' splits letters and BREAKS Arabic joining — use 'pen-write', 'words', "
                   "'mask-reveal' or 'blur-in' for Arabic/mixed text")
                continue
            is_pen = kind in PEN_KINDS
            follow = "data-anim-follow" in n.attrs
            # timing. A drawing starts on the word itself; the old pop-in animations fire a little early
            cue_word = None
            if "data-anim-word" in n.attrs:
                wi = int(num(n.attrs["data-anim-word"], -1))
                if not (0 <= wi < len(words)):
                    ce(f"#{nid}: data-anim-word={n.attrs['data-anim-word']} is not a word index in transcript.json")
                    continue
                cue_word = wi
                t = words[wi]["start"] - num(n.attrs.get("data-anim-lead"), 0.0 if is_pen else 0.12)
                if not (s - 0.05 <= t <= e):
                    cw(f"#{nid}: cue word w{wi} ({tc(words[wi]['start'])}) is outside the card window "
                       f"{tc(s)}–{tc(e)}")
            else:
                t = s + num(n.attrs.get("data-anim-at"), 0.0)
            t = q(max(s, min(t, e - 0.2)), fps)
            if is_pen:
                pen_events.append({"id": nid, "kind": PEN_KINDS[kind], "t": None if follow else t,
                                   "d": num(n.attrs["data-anim-duration"], None) if "data-anim-duration" in n.attrs else None,
                                   "group": n.attrs.get("data-anim-group"), "groupDur": num(n.attrs.get("data-anim-group-duration"), None),
                                   "dir": n.attrs.get("data-anim-from", "auto"), "card": cid, "cardStart": s, "cardEnd": e, "word": cue_word})
                anims.append(t)
                js_lines.append(f"// {cid} #{nid} {kind} @ {tc(t)}")
                continue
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

        if not any(x.attrs.get("data-drawing") for x in tree.root.walk()) and \
                any(x.attrs.get("data-anim") == "pen-draw" for x in tree.root.walk()):
            inline_drawings += 1
        if anims and min(anims) - s > 1.0:
            cw(f"first drawing starts {min(anims) - s:.1f}s after the board appears — a blank board that long reads as a "
               "mistake; start the card later or draw something at once")
        # editable controls + stable ids + clickable text, for HyperFrames Studio / SYRA Studio (controls.py)
        used = set(all_dom_ids)
        ctl = apply_controls(markup, cid, scope, tokens, used, ce, cw, at=controls_at)
        for nid in used - set(all_dom_ids):
            all_dom_ids[nid] = cid
        markup = ctl["markup"]
        if ctl["css"]:
            css = f"{css}\n{ctl['css']}"
        variables.extend(ctl["variables"])
        enter = c.get("enter", "none")
        if enter not in ENTERS:
            cw(f"enter '{enter}' unknown — using none")
            enter = "none"
        exit_ = c.get("exit", "erase")
        if exit_ not in EXITS:
            cw(f"exit '{exit_}' unknown — using erase")
            exit_ = "erase"
        compiled_cards.append({"id": cid, "start": s, "end": e, "box": box, "css": css, "markup": markup, "enter": enter,
                               "exit": exit_, "zone": zone, "rtl": frag_ar,
                               "hash": hashlib.sha1(frag.encode("utf-8")).hexdigest()[:12]})

    # ---------------- board lifecycle
    host_js = []
    for cc in compiled_cards:
        sel = js(f'.card-host[data-card-id="{cc["id"]}"]')
        s, e = cc["start"], cc["end"]
        din = min(base_d, (e - s) / 3)
        host_js.append(f"tl.set({sel},{{visibility:'visible'}},{s});")
        frm, to = {"fade": ("{opacity:0}", "{opacity:1"),
                   "slide-up": ("{opacity:0,y:40}", "{opacity:1,y:0"),
                   "slide-left": ("{opacity:0,x:60}", "{opacity:1,x:0"),
                   "slide-right": ("{opacity:0,x:-60}", "{opacity:1,x:0"),
                   "scale": ("{opacity:0,scale:0.92}", "{opacity:1,scale:1"),
                   "mask": ("{opacity:1,clipPath:'inset(0 0 100% 0)'}", "{opacity:1,clipPath:'inset(0% 0% 0% 0%)'"),
                   "pan-up": (f"{{opacity:1,y:{H}}}", "{opacity:1,y:0"),
                   "pan-left": (f"{{opacity:1,x:{W}}}", "{opacity:1,x:0"),
                   "pan-right": (f"{{opacity:1,x:{-W}}}", "{opacity:1,x:0"),
                   "none": ("{opacity:1}", "{opacity:1")}[cc["enter"]]
        if cc["enter"].startswith("pan-"):
            host_js.append(f"tl.fromTo({sel},{frm},{to},duration:{PAN},ease:'power2.inOut'}},{s});")
        else:
            dur = 0.01 if cc["enter"] == "none" else (q(din, fps) or 0.01)
            host_js.append(f"tl.fromTo({sel},{frm},{to},duration:{dur},ease:{js(ease)}}},{s});")
        if e < duration - 0.02:
            if cc["exit"].startswith("pan-"):
                away = {"pan-up": f"y:{-H}", "pan-left": f"x:{-W}", "pan-right": f"x:{W}"}[cc["exit"]]
                host_js.append(f"tl.to({sel},{{{away},duration:{PAN},ease:'power2.inOut'}},{q(max(s, e - PAN), fps)});")
            elif cc["exit"] == "fade":
                host_js.append(f"tl.to({sel},{{opacity:0,duration:0.3,ease:'power2.in'}},{q(max(s, e - 0.3), fps)});")
            elif cc["exit"] == "erase":     # the board is wiped clean, in reading direction
                gone = "inset(0% 0% 0% 100%)" if not cc["rtl"] else "inset(0% 100% 0% 0%)"
                host_js.append(f"tl.fromTo({sel},{{clipPath:'inset(0% 0% 0% 0%)'}},{{clipPath:{js(gone)},duration:0.4,ease:'power1.inOut'}},{q(max(s, e - 0.4), fps)});")
            host_js.append(f"tl.set({sel},{{visibility:'hidden'}},{e});")

    if not pen_events and compiled_cards:
        warn("nothing is drawn by the marker in this video — is it meant to be a whiteboard?")
    lib_n = sum(1 for u in sketches_used if u["source"] == "library")
    drawings = len(sketches_used) + inline_drawings
    if drawings and lib_n / drawings > 0.5:
        warn(f"{lib_n} of {drawings} drawings come from the library — this skill draws fresh by default; use the library "
             "when a piece is asked for or truly fits")

    if errors:
        print("\n".join(f"[ERROR] {m}" for m in errors))
        print("\n".join(f"[warn]  {m}" for m in warnings))
        print(f"[build] {len(errors)} error(s) — nothing written. Fix and re-run.")
        return 1

    # ---------------- assemble
    pub = wd / "public"
    (pub / "vendor").mkdir(parents=True, exist_ok=True)
    shutil.copy2(SKILL_DIR / "assets" / "vendor" / "gsap.min.js", pub / "vendor" / "gsap.min.js")
    shutil.copy2(SKILL_DIR / "assets" / "vendor" / "whiteboard.js", pub / "vendor" / "whiteboard.js")
    if (design_dir / "fonts").exists():
        shutil.copytree(design_dir / "fonts", pub / "fonts", dirs_exist_ok=True)
    if not (pub / "voice.m4a").exists():
        print("[ERROR] public/voice.m4a missing — run prepare.py first")
        return 1

    fams = ", ".join(f'"{f}"' for f in design.get("concrete_families", ["Inter"]))
    hosts = []
    for cc in compiled_cards:
        b = cc["box"]
        hosts.append(
            f'<div id="{cc["id"]}-host" class="card-host clip" data-card-id="{cc["id"]}" data-zone="{cc["zone"]}" data-start="{cc["start"]}" '
            f'data-duration="{q(cc["end"] - cc["start"], fps)}" data-track-index="2" '
            f'style="left:{b["x"]}px;top:{b["y"]}px;width:{b["w"]}px;height:{b["h"]}px;visibility:hidden;opacity:0;">\n'
            f'<div class="card">\n{cc["markup"]}\n</div></div>')
    card_css = "\n".join(cc["css"] for cc in compiled_cards)
    timeline = "\n".join(host_js + js_lines)
    texture = board.get("texture", "grain")
    ink = board.get("ink", "rough")
    if ink not in ("rough", "clean"):
        warn(f"board.ink '{ink}' unknown — using rough")
        ink = "rough"
    if texture not in ("none", "grain", "grid", "lines"):
        warn(f"board.texture '{texture}' unknown — using grain")
        texture = "grain"
    tex_el = {
        "none": "",
        "grain": f'<svg id="wb-texture" width="{W}" height="{H}" aria-hidden="true"><rect width="100%" height="100%" filter="url(#wb-grain)"/></svg>',
        "grid": '<div id="wb-texture" class="wb-grid"></div>',
        "lines": '<div id="wb-texture" class="wb-lines"></div>',
    }[texture]
    pen_cfg = {k: board[k2] for k, k2 in (("drawSpeed", "draw_speed"), ("writeSpeed", "write_speed")) if k2 in board}
    pen_scale = num(board.get("pen_scale"), 1.0)
    # board.pen_file: an SVG (relative to the work dir) drawn with its marker tip at (0,0), pointing straight up.
    # It replaces the default marker; board.pen_rotate (degrees, default -28) tilts it like a hand from the bottom-right.
    marker_el = MARKER.format(scale=pen_scale)
    if board.get("pen_file"):
        pf = (wd / str(board["pen_file"])).resolve()
        if not pf.exists():
            warn(f"board.pen_file {pf} not found — using the default marker")
        else:
            src = pf.read_text(encoding="utf-8")
            m = re.search(r"<svg\b[^>]*>(.*)</svg>", src, re.S | re.I)
            inner = m.group(1) if m else src
            rot = num(board.get("pen_rotate"), -28.0)
            marker_el = (f'<svg id="wb-pen" width="1" height="1" aria-hidden="true">'
                         f'<g transform="rotate({rot}) scale({pen_scale})">{inner}</g></svg>')
    ink_rule ="" if ink == "clean" else (
        ".card-host svg.board { filter:url(#wb-ink); }\n"
        '.card-host [data-anim="pen-write"] { filter:url(#wb-ink-text); }')

    page = f"""<!doctype html>
<html lang="en"{variables_attr(variables)}>
<head>
<meta charset="utf-8" />
<!-- generated by animate-whiteboard/scripts/build_composition.py — edit storyboard.json / cards/*.html / sketches/*.svg, not this file -->
<style>
{tokens_css}
* {{ box-sizing: border-box; }}
html, body {{ margin:0; padding:0; width:{W}px; height:{H}px; overflow:hidden; background: var(--bg);
  font-family: {fams}, sans-serif; color: var(--text); }}
#stage {{ position:relative; width:{W}px; height:{H}px; overflow:hidden; background: var(--bg);
  --safe-top:{safe["top"]}px; --safe-bottom:{safe["bottom"]}px; --safe-left:{safe["left"]}px; --safe-right:{safe["right"]}px; }}
#wb-texture {{ position:absolute; left:0; top:0; width:100%; height:100%; pointer-events:none; }}
.wb-grid {{ background-image:linear-gradient(var(--stroke) 2px, transparent 2px), linear-gradient(90deg, var(--stroke) 2px, transparent 2px); background-size:64px 64px; }}
.wb-lines {{ background-image:linear-gradient(var(--stroke) 2px, transparent 2px); background-size:100% 72px; }}
#wb-pen {{ position:absolute; left:0; top:0; overflow:visible; opacity:0; z-index:50; pointer-events:none; }}
.card-host {{ position:absolute; pointer-events:none; z-index:2; }}
.card-host [data-editable] {{ pointer-events:auto; }}
.card-host .card {{ position:relative; width:100%; height:100%; }}
.card-host .w, .card-host .char {{ display:inline-block; }}
.card-host .safe {{ position:absolute; left:var(--safe-left); right:var(--safe-right); top:var(--safe-top); bottom:var(--safe-bottom); }}
.card-host svg.board {{ position:absolute; left:0; top:0; width:100%; height:100%; overflow:visible;
  fill:none; stroke:var(--text); stroke-width:7; stroke-linecap:round; stroke-linejoin:round; }}
{ink_rule}
.hl {{ background-image: linear-gradient(var(--hl-color, var(--accent-0)), var(--hl-color, var(--accent-0)));
  background-repeat:no-repeat; background-size:0% 100%; background-position:0 100%; padding:0 .12em; border-radius:.12em; }}
.ar .hl, .hl.ar, [dir="rtl"] .hl {{ background-position:100% 100%; }}
{card_css}
</style>
</head>
<body>
<div id="stage" data-composition-id="whiteboard" data-start="0" data-duration="{duration}" data-fps="{int(fps) if fps == int(fps) else fps}" data-width="{W}" data-height="{H}">
{INK.format(big=num(board.get("wobble"), 7), fine=1.6)}
{tex_el}
<audio id="voice" src="voice.m4a" data-start="0" data-duration="{round(voice_len, 4)}" data-track-index="1" data-volume="1"></audio>
{chr(10).join(hosts)}
{marker_el}
<script src="vendor/gsap.min.js"></script>
<script src="vendor/whiteboard.js"></script>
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
  WB.start({{ stage: "#stage", timeline: tl, width: {W}, height: {H}, duration: {duration}, pen: {js(pen_cfg)},
    events: {js(pen_events)} }}).then(function () {{
    window.__timelines = window.__timelines || {{}};
    window.__timelines["whiteboard"] = tl;
    window.__wbReady = true;
  }});
}})();
</script>
</div>
</body>
</html>
"""
    (pub / "index.html").write_text(page, encoding="utf-8")

    motion = {"duration": duration, "assertions": []}
    for cc in compiled_cards:
        sel = f'.card-host[data-card-id="{cc["id"]}"]'
        motion["assertions"].append({"kind": "appearsBy", "selector": sel,
                                     "bySec": round(min(cc["end"], cc["start"] + 0.6), 3)})
    save_json(pub / "index.motion.json", motion)

    report = {
        "duration": duration, "voice_duration": voice_len, "fps": fps, "width": W, "height": H, "safe_area": safe, "cards": len(compiled_cards),
        "pen_events": len(pen_events),
        "drawings": {"fresh_files": sum(1 for u in sketches_used if u["source"] == "fresh"), "library": lib_n, "inline_boards": inline_drawings},
        "sketches": sketches_used,
        # a board is finished just before it leaves, and half drawn in the middle
        "hero_times": sorted({round(max(cc["start"], cc["end"] - 0.45), 2) for cc in compiled_cards} |
                             {round((cc["start"] + cc["end"]) / 2, 2) for cc in compiled_cards}),
        "card_hashes": {cc["id"]: cc["hash"] for cc in compiled_cards},
        "warnings": warnings,
        "controls": [v["id"] for v in variables], "controls_at": controls_at,
    }
    save_json(wd / "build_report.json", report)
    for m in warnings:
        print(f"[warn]  {m}")
    print(f"[build] OK — {len(compiled_cards)} boards, {len(pen_events)} pen events, "
          f"{report['drawings']['fresh_files']} fresh + {lib_n} library drawings + {inline_drawings} board(s) drawn inline, "
          f"{len(variables)} control(s), {W}x{H}, length {tc(duration)} (voice {tc(voice_len)}). Wrote public/index.html")
    if controls_at:
        print(f"[build] QA build: every control at its {controls_at}. Check it with `render.py --check-only` and look at "
              "the snapshots, then build again without --controls before rendering (render.py refuses this build)")
    if strict and warnings:
        print("[build] --strict: warnings present")
        return 1
    return 0


def _ancestors(n):
    p = n.parent
    while p is not None:
        yield p
        p = p.parent


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("workdir")
    ap.add_argument("--design-dir", default=str(SKILL_DIR / "design"))
    ap.add_argument("--strict", action="store_true")
    ap.add_argument("--controls", choices=["max", "min"],
                    help="QA build with every editable control at its limit (never render this build)")
    a = ap.parse_args()
    sys.exit(build(Path(a.workdir).resolve(), Path(a.design_dir).resolve(), a.strict, a.controls))


if __name__ == "__main__":
    main()
