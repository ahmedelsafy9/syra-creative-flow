"""Card fragments -> scoped CSS + one GSAP timeline. Shared contract with the animate skill.

A card is cards/<id>.html: an optional <style> plus markup. Motion is declared with data-anim-*
attributes (kinds in KINDS) and cued to spoken words with data-anim-word="<word index>". This module
validates a fragment and compiles it; it never decides what a card looks like.
"""
from __future__ import annotations

import html
import json
import re
from html.parser import HTMLParser

from common import has_arabic, tc
from controls import apply_controls

KINDS = {"fade-in", "fade-out", "slide-in", "scale-pop", "blur-in", "mask-reveal", "words", "chars",
         "count-up", "draw-path", "grow-x", "grow-y", "highlight", "morph-to", "float", "typewriter"}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}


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


def compile_card(frag: str, cid: str, s: float, e: float, box: dict, words: list, fps: float,
                 ease: str, base_d: float, palette: set, ce, cw, ids: dict, tokens: dict | None = None,
                 controls_at: str | None = None) -> dict:
    """Validate + compile one fragment shown from s to e inside box. ce/cw report errors/warnings.
    ids collects element ids across cards (must be unique). tokens maps palette token -> hex for colour
    controls (controls.py). Returns css, markup, js, anim_kinds, variables."""
    js_lines: list[str] = []
    scope = f'.card-host[data-card-id="{cid}"]'
    if re.search(r"<script", frag, re.I):
        ce("no <script> in cards — declare motion with data-anim-* attributes")
    if re.search(r"\son\w+\s*=", frag, re.I):
        ce("no inline event handlers (onclick=…)")
    if re.search(r"(src|href)\s*=\s*['\"]\s*(https?:)?//", frag, re.I) or re.search(r"url\(\s*['\"]?https?:", frag, re.I):
        ce("remote URL found — put assets in the reel's public/ folder and use relative paths")
    styles = re.findall(r"<style[^>]*>(.*?)</style>", frag, re.S | re.I)
    markup = re.sub(r"<style[^>]*>.*?</style>", "", frag, flags=re.S | re.I).strip()
    css = "\n".join(scope_css(st, scope, cw) for st in styles)
    for hx in set(re.findall(r"#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b", css)):
        if hx.lower() not in palette:
            cw(f"colour {hx} is not in the brand palette — use var(--text) / var(--silver) / … "
               "(or the reel's declared accent, var(--accent))")
    for ff in re.findall(r"font-family\s*:\s*([^;]+)", css):
        if "var(--font" not in ff:
            cw(f"font-family '{ff.strip()}' — use var(--font-display|mono|arabic)")
    tree = Tree()
    tree.feed(markup)
    frag_ar = has_arabic(tree.root.all_text())
    if frag_ar and not re.search(r'class\s*=\s*"[^"]*\b(ar|mixed)\b|lang\s*=\s*"ar"|dir\s*=\s*"rtl"', markup):
        cw("contains Arabic but no element has class=\"ar\"/\"mixed\", lang=\"ar\" or dir=\"rtl\"")
    if frag_ar and re.search(r"letter-spacing\s*:\s*(?!0|normal)", css):
        cw("letter-spacing on a card with Arabic breaks letter joining — keep Arabic in class=\"ar\"")
    for n in tree.root.walk():
        nid = n.attrs.get("id")
        if nid:
            if nid in ids:
                ce(f"id '{nid}' already used in {ids[nid]} — ids must be unique across cards")
            ids[nid] = cid
            if not nid.startswith(cid):
                cw(f"id '{nid}' should start with the card id '{cid}'")
        if n.tag == "img" and not n.attrs.get("src"):
            ce("<img> without src")

    anims, anim_kinds = [], []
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
                    anims.append(tt)  # every synced word is its own moment of change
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
            # morph-to is the general instrument: any property GSAP can tween (transforms incl. 3D, clip-path,
            # filter, colours, SVG attributes), optionally in stages, on many children, repeated.
            keys = None
            if "data-anim-keys" in n.attrs:
                try:
                    keys = json.loads(html.unescape(n.attrs["data-anim-keys"]))
                    assert isinstance(keys, list) and keys and all(isinstance(k, dict) for k in keys)
                except (json.JSONDecodeError, AssertionError):
                    ce(f"#{nid}: data-anim-keys must be a JSON list of property objects (one per stage)")
                    continue
                for k in keys:
                    k.setdefault("duration", round(d / len(keys), 3))
                props = {**props, "keyframes": keys}
            else:
                props["duration"] = d
            props["ease"] = ez
            if "data-anim-targets" in n.attrs:  # animate these descendants instead of the element itself
                S = f"#{nid} {n.attrs['data-anim-targets']}"
                raw = n.attrs.get("data-anim-stagger", "0.06")
                try:
                    props["stagger"] = json.loads(html.unescape(raw)) if raw.strip().startswith("{") else float(raw)
                except (json.JSONDecodeError, ValueError):
                    ce(f"#{nid}: data-anim-stagger must be seconds or a GSAP stagger object, e.g. {{\"each\":0.04,\"from\":\"center\"}}")
                    continue
            if "data-anim-repeat" in n.attrs:
                props["repeat"] = int(num(n.attrs["data-anim-repeat"], 0))
                props["yoyo"] = n.attrs.get("data-anim-yoyo", "false").lower() == "true"
            if "data-anim-from-props" in n.attrs:
                # an explicit start state, held from the card's first frame (never put transforms in CSS
                # on an element GSAP moves — GSAP replaces them and the result is wrong)
                try:
                    frm = json.loads(html.unescape(n.attrs["data-anim-from-props"]))
                except json.JSONDecodeError:
                    ce(f"#{nid}: data-anim-from-props is not valid JSON")
                    continue
                L.append(f"tl.set({js(S)},{js(frm)},{s});")
                L.append(f"tl.fromTo({js(S)},{js(frm)},{js(props)},{t});")
            else:
                L.append(f"tl.to({js(S)},{js(props)},{t});")
        elif kind == "float":
            period = num(n.attrs.get("data-anim-duration"), 2.2)
            reps = max(0, int((e - t) / period) - 1)
            L.append(f"tl.to({js(S)},{{y:-{dist if dist != 60 else 8},duration:{period},ease:'sine.inOut',yoyo:true,repeat:{reps}}},{t});")
        anims.append(t)
        anim_kinds.append(kind)
        js_lines.append(f"// {cid} #{nid} {kind} @ {tc(t)}")
        js_lines.extend(L)

    # editable controls + stable ids + clickable text, for HyperFrames Studio / SYRA Studio (controls.py)
    used = set(ids)
    ctl = apply_controls(markup, cid, scope, tokens or {}, used, ce, cw, at=controls_at)
    for nid in used - set(ids):
        ids[nid] = cid
    if ctl["css"]:
        css = f"{css}\n{ctl['css']}"
    return {"css": css, "markup": ctl["markup"], "js": js_lines, "anims": anims, "anim_kinds": anim_kinds,
            "tree": tree, "variables": ctl["variables"]}
