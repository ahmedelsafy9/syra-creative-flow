"""Editable controls for card fragments: the part of a card a person may change without code.

Shared by the reels-auto and animate skills (the file is identical in both). It turns a few attributes the
author writes on a card's elements into HyperFrames composition variables, so an editor (HyperFrames
Studio, SYRA Studio) can show safe controls for them:

  data-control="text color size"   any of the three, space-separated
  data-control-label="Title"       the label people see (default: from the id)
  data-control-color="--silver"    colour control: its default palette token (required for `color`)
  data-control-prop="color"        colour control: which property (color | background-color | fill | stroke | border-color)
  data-control-size="0.8 1.25"     size control: its min and max scale (default 0.8 1.25)
  data-control-maxlength="40"      text control: longest text allowed (default: 1.5× the current text)

It also does the plumbing an editor needs on every card, whether or not it has controls:

  * every element people may select (has its own text, or is an img / svg / video) gets a stable id
    (<card id>-t1, <card id>-img1, …) and a data-editable marker that makes it clickable;
  * it refuses combinations that can't work: a text control on an element GSAP rewrites, a colour
    control on a property an animation tweens, a size control on an element GSAP moves (GSAP 3.15 resets
    the CSS `scale` property on every element it animates; put the control on a wrapper).

The limits are enforced twice: in the variable declaration (min / max / maxLength / palette options, for
the editor) and in the CSS (clamp(), for anything that bypasses the editor, e.g. a render-time value).
"""
from __future__ import annotations

import html
import json
import re
from html.parser import HTMLParser

CONTROL_KINDS = ("text", "color", "size")
COLOR_PROPS = {"color": "color", "background-color": "backgroundColor", "fill": "fill", "stroke": "stroke",
               "border-color": "borderColor"}
VAR_ID = re.compile(r"^[A-Za-z_][A-Za-z0-9_-]*$")
TEXT_REWRITING_ANIMS = {"count-up", "words", "chars", "typewriter"}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
SPLIT_CLASSES = {"w", "char", "cw"}  # word/letter spans: selected through their container, never alone
SIZE_DEFAULT = (0.8, 1.25)


class _El:
    __slots__ = ("tag", "attrs", "start", "tag_text", "own_text", "children", "parent")

    def __init__(self, tag, attrs, start, tag_text, parent):
        self.tag, self.attrs, self.start, self.tag_text = tag, dict(attrs), start, tag_text
        self.own_text, self.children, self.parent = [], [], parent

    def classes(self):
        return set((self.attrs.get("class") or "").split())

    def text(self):
        return "".join(self.own_text).strip()

    def ancestors(self):
        p = self.parent
        while p is not None and p.tag != "#root":
            yield p
            p = p.parent

    def walk(self):
        yield self
        for c in self.children:
            yield from c.walk()


class _Parser(HTMLParser):
    """Records each start tag's exact offset in the source, so attributes can be added in place."""

    def __init__(self, src: str):
        super().__init__(convert_charrefs=True)
        self.line_starts = [0]
        for m in re.finditer("\n", src):
            self.line_starts.append(m.end())
        self.root = _El("#root", [], 0, "", None)
        self.stack = [self.root]

    def _offset(self):
        line, col = self.getpos()
        return self.line_starts[line - 1] + col

    def handle_starttag(self, tag, attrs):
        el = _El(tag, attrs, self._offset(), self.get_starttag_text() or "", self.stack[-1])
        self.stack[-1].children.append(el)
        if tag not in VOID:
            self.stack.append(el)

    def handle_startendtag(self, tag, attrs):
        self.stack[-1].children.append(_El(tag, attrs, self._offset(), self.get_starttag_text() or "", self.stack[-1]))

    def handle_endtag(self, tag):
        for k in range(len(self.stack) - 1, 0, -1):
            if self.stack[k].tag == tag:
                del self.stack[k:]
                break

    def handle_data(self, data):
        self.stack[-1].own_text.append(data)


def _anim_props(el: _El) -> set[str]:
    """Every property name an element's own data-anim JSON tweens."""
    keys: set[str] = set()
    for a in ("data-anim-props", "data-anim-from-props", "data-anim-keys"):
        raw = el.attrs.get(a)
        if not raw:
            continue
        try:
            v = json.loads(html.unescape(raw))
        except json.JSONDecodeError:
            continue
        for d in (v if isinstance(v, list) else [v]):
            if isinstance(d, dict):
                keys.update(d.keys())
    return keys


def _gsap_moves(el: _El) -> str | None:
    """Why GSAP animates this element (so a CSS `scale` on it would be reset), or None."""
    if el.attrs.get("data-anim"):
        return f"it has data-anim=\"{el.attrs['data-anim']}\""
    if el.classes() & SPLIT_CLASSES:
        return "it is a word/letter span that GSAP animates"
    for a in el.ancestors():
        if a.attrs.get("data-anim") and a.attrs.get("data-anim-targets"):
            return f"an ancestor animates its descendants (data-anim-targets=\"{a.attrs['data-anim-targets']}\")"
    return None


def _label(el_id: str, card_id: str, what: str, given: str | None) -> str:
    base = (given or el_id[len(card_id):].strip("-_") or el_id).replace("-", " ").replace("_", " ").strip()
    return f"{card_id} · {base} · {what}"


def _longest(text: str, maxlen: int) -> str:
    """The text repeated up to maxlen characters: the longest thing a person may type, for QA."""
    out = text
    while len(out) < maxlen:
        out = f"{out} {text}"
    return out[:maxlen].rstrip()


def apply_controls(markup: str, card_id: str, scope: str, palette: dict[str, str], used_ids: set[str],
                   err, warn, at: str | None = None) -> dict:
    """Add stable ids, clickability and declared controls to one card's markup.

    palette: token name ('--silver') -> hex, the only colours a colour control may take.
    used_ids: ids already used in the composition; new ids are added to it.
    at: None for a normal build; "max" / "min" for a QA build with every size control at that limit (and,
    for "max", every text control at its maxLength). The extreme values are written into the page itself
    (CSS fallbacks and the text), so a QA tool that loads the page without the HyperFrames runtime sees them.
    Returns {"markup", "css", "variables", "selectable"}.
    """
    p = _Parser(markup)
    p.feed(markup)
    p.close()
    els = [e for e in p.root.walk() if e.tag != "#root"]
    for e in els:
        if e.attrs.get("id"):
            used_ids.add(e.attrs["id"])

    inserts: list[tuple[int, str]] = []  # (offset where the start tag's '>' or '/>' begins, text to add)
    replaces: list[tuple[int, int, str]] = []  # (start, end, new text) — QA builds only

    def add_attrs(e: _El, text: str):
        t = e.tag_text
        cut = len(t) - (2 if t.endswith("/>") else 1)
        inserts.append((e.start + cut, text))

    counters = {"t": 0, "img": 0, "svg": 0, "vid": 0}

    def new_id(kind: str) -> str:
        while True:
            counters[kind] += 1
            cand = f"{card_id}-{kind}{counters[kind]}"
            if cand not in used_ids:
                used_ids.add(cand)
                return cand

    css: list[str] = []
    variables: list[dict] = []
    selectable: list[str] = []
    tokens = {k if k.startswith("--") else f"--{k}": v for k, v in palette.items()}
    options = [{"value": v, "label": k.lstrip("-")} for k, v in tokens.items()]

    for e in els:
        kinds = [k for k in (e.attrs.get("data-control") or "").split() if k]
        bad = [k for k in kinds if k not in CONTROL_KINDS]
        if bad:
            err(f"data-control=\"{e.attrs['data-control']}\": unknown control {bad} — use {' / '.join(CONTROL_KINDS)}")
            kinds = [k for k in kinds if k in CONTROL_KINDS]
        in_split = bool(e.classes() & SPLIT_CLASSES) or any(a.classes() & SPLIT_CLASSES for a in e.ancestors())
        own_text = bool(e.text()) and not in_split
        media = e.tag in ("img", "video") or (e.tag == "svg" and not any(a.tag == "svg" for a in e.ancestors()))
        if not (kinds or own_text or media):
            continue
        eid = e.attrs.get("id")
        added = []
        if not eid:
            eid = new_id("img" if e.tag == "img" else "svg" if e.tag == "svg" else "vid" if e.tag == "video" else "t")
            added.append(f' id="{eid}"')
        if not VAR_ID.match(eid):
            err(f"id \"{eid}\" must start with a letter and use only letters, digits, - and _ (it names the control)")
            continue
        if "data-editable" not in e.attrs:
            added.append(" data-editable")
        selectable.append(eid)
        sel = f"{scope} #{eid}"

        for k in kinds:
            vid = f"{eid}-{k}"
            label = _label(eid, card_id, k, e.attrs.get("data-control-label"))
            if k == "text":
                why = None
                if e.attrs.get("data-anim") in TEXT_REWRITING_ANIMS:
                    why = f"data-anim=\"{e.attrs['data-anim']}\" rewrites or splits this text"
                elif [c for c in e.children if c.tag != "br"]:
                    why = "it has child elements; put the control on the element that holds the plain text"
                elif not e.text():
                    why = "it has no text"
                if why:
                    err(f"#{eid}: text control impossible — {why}")
                    continue
                txt = e.text()
                mx = e.attrs.get("data-control-maxlength")
                try:
                    maxlen = int(mx) if mx else max(int(len(txt) * 1.5), len(txt) + 8)
                except ValueError:
                    err(f"#{eid}: data-control-maxlength must be a whole number")
                    continue
                added.append(f' data-var-text="{vid}"')
                if at == "max" and maxlen > len(txt):
                    txt = _longest(txt, maxlen)
                    t0 = e.start + len(e.tag_text)
                    t1 = markup.find("<", t0)
                    replaces.append((t0, len(markup) if t1 < 0 else t1, html.escape(txt, quote=False)))
                variables.append({"id": vid, "type": "string", "label": label, "default": txt, "maxLength": maxlen})
            elif k == "color":
                prop = e.attrs.get("data-control-prop", "color")
                if prop not in COLOR_PROPS:
                    err(f"#{eid}: data-control-prop \"{prop}\" — use one of {', '.join(COLOR_PROPS)}")
                    continue
                tok = e.attrs.get("data-control-color", "")
                tok = tok if tok.startswith("--") else f"--{tok}"
                if tok not in tokens:
                    err(f"#{eid}: colour control needs data-control-color set to a palette token "
                        f"({', '.join(tokens)}), got \"{e.attrs.get('data-control-color', '')}\"")
                    continue
                if {prop, COLOR_PROPS[prop]} & _anim_props(e):
                    err(f"#{eid}: an animation tweens {prop}, which the colour control owns — animate something else, "
                        "or move the control to a wrapper")
                    continue
                variables.append({"id": vid, "type": "enum", "label": label, "default": tokens[tok], "options": options})
                css.append(f"{sel}{{{prop}:var(--{vid},var({tok}))!important}}")
            elif k == "size":
                why = _gsap_moves(e)
                if why:
                    err(f"#{eid}: size control impossible here — {why}, and GSAP resets the CSS scale of every element "
                        "it animates. Wrap the element and put the size control on the wrapper")
                    continue
                raw = (e.attrs.get("data-control-size") or "").split()
                try:
                    lo, hi = (float(raw[0]), float(raw[1])) if raw else SIZE_DEFAULT
                except (ValueError, IndexError):
                    err(f"#{eid}: data-control-size must be two numbers, \"min max\" (e.g. \"0.8 1.25\")")
                    continue
                if not (0.5 <= lo < 1 < hi <= 2):
                    err(f"#{eid}: size range {lo}–{hi} — keep 0.5 ≤ min < 1 < max ≤ 2")
                    continue
                val = {"max": hi, "min": lo}.get(at or "", 1)
                variables.append({"id": vid, "type": "number", "label": label, "default": val, "min": lo, "max": hi,
                                  "step": 0.05})
                css.append(f"{sel}{{scale:clamp({lo},var(--{vid},{val}),{hi})}}")
        if added:
            add_attrs(e, "".join(added))

    # apply edits from the end of the markup backwards so earlier offsets stay valid
    edits = [(off, off, text) for off, text in inserts] + replaces
    out = markup
    for a, b, text in sorted(edits, key=lambda x: (x[0], x[1]), reverse=True):
        out = out[:a] + text + out[b:]
    return {"markup": out, "css": "\n".join(css), "variables": variables, "selectable": selectable}


def variables_attr(variables: list[dict]) -> str:
    """The data-composition-variables attribute for the root <html>, or '' when there are none."""
    if not variables:
        return ""
    raw = json.dumps(variables, ensure_ascii=False, separators=(",", ":"))
    return f" data-composition-variables='{raw.replace('&', '&amp;').replace(chr(39), '&#39;')}'"
