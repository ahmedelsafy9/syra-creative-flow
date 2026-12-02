#!/usr/bin/env python3
"""Step 3 (Direct): turn the user's timed notes into a precise fix plan, and prove that
only the listed things changed.

  python notes.py plan <workdir> notes.txt          (or pipe the notes on stdin: - )
      Parses lines like "0:42 - the title is too small", "1:15–1:20 make it shorter",
      "[02:30] stays too long", "01:02:03.5 ...". For each note writes, in direct/round-NN/:
        notes.json   parsed notes
        plan.md      per note: which scene(s) or style piece (intro, outro, overlay) are on screen,
                     the words being said, the scene's zone — so you edit exactly the right thing
        snapshot.json  hash of every card + storyboard entry before you touch anything

  python notes.py verify <workdir> [--round NN]
      After your edits: lists every card/storyboard entry that changed and whether a note
      targeted it. Untargeted changes are flagged — "change only what I listed".
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_json, parse_tc, save_json, tc  # noqa: E402

TC = r"(?:\d{1,2}:)?\d{1,2}:\d{2}(?:\.\d+)?|\d+(?:\.\d+)?s"
LINE = re.compile(rf"^\s*[-*•\d.)]*\s*\[?(?P<a>{TC})\]?(?:\s*(?:-|–|—|to|→)\s*\[?(?P<b>{TC})\]?)?\s*[-–—:|)\]]*\s*(?P<text>.+)$")


def parse(text: str) -> tuple[list[dict], list[str]]:
    notes, general = [], []
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        m = LINE.match(line)
        if m and m.group("text").strip():
            a = parse_tc(m.group("a"))
            b = parse_tc(m.group("b")) if m.group("b") else None
            notes.append({"n": len(notes) + 1, "t": a, "t_end": b, "text": m.group("text").strip(), "raw": line})
        elif not line.lower().startswith(("here are my notes", "change only")):
            general.append(line)
    return notes, general


def h(obj) -> str:
    return hashlib.sha1(json.dumps(obj, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()[:12]


def snapshot(wd: Path) -> dict:
    sb = load_json(wd / "storyboard.json")
    out = {"storyboard_other": h({k: v for k, v in sb.items() if k != "cards"}), "cards": {}}
    for c in sb.get("cards", []):
        p = wd / "cards" / f"{c['id']}.html"
        out["cards"][c["id"]] = {"entry": h(c), "html": hashlib.sha1(p.read_bytes()).hexdigest()[:12] if p.exists() else None}
    return out


def plan(wd: Path, src: str) -> None:
    text = sys.stdin.read() if src == "-" else Path(src).read_text(encoding="utf-8")
    notes, general = parse(text)
    if not notes:
        sys.exit("[notes] no timed notes found. Expected lines like '0:42 - move the title left'.")
    sb = load_json(wd / "storyboard.json")
    words = load_json(wd / "transcript.json")
    cards = sb.get("cards", [])
    chrome = load_json(wd / "chrome.json") if (wd / "chrome.json").exists() else {}
    rounds = sorted((wd / "direct").glob("round-*")) if (wd / "direct").exists() else []
    rd = wd / "direct" / f"round-{len(rounds) + 1:02d}"
    rd.mkdir(parents=True, exist_ok=True)

    md = [f"# Fix plan — {rd.name}", "", "Change ONLY what each note asks. Everything else stays byte-identical.",
          "After editing: `python notes.py verify <workdir>`, rebuild, render, QA the noted times.", ""]
    for n in notes:
        t0, t1 = n["t"], n["t_end"] if n["t_end"] is not None else n["t"]
        active = [c for c in cards if c["start"] - 0.25 <= t1 and c["end"] + 0.25 >= t0]
        if not active and cards:
            nearest = min(cards, key=lambda c: min(abs(c["start"] - t0), abs(c["end"] - t0)))
            active_note = f"no card on screen — nearest is {nearest['id']} ({tc(nearest['start'])}–{tc(nearest['end'])})"
        else:
            active_note = ", ".join(f"{c['id']} [{c.get('zone', 'full')}] "
                                    f"{tc(c['start'])}–{tc(c['end'])}" for c in active)
        style_pieces = [k for k in ("intro", "outro") if chrome.get(k) and chrome[k][0] - 0.25 <= t1 and chrome[k][1] + 0.25 >= t0]
        if style_pieces:
            active_note = "" if not active else active_note + "; "
            active_note += (f"the style's {' and '.join(style_pieces)} (the course style's chrome/ — the same in every "
                            "video of the style: change it there only if the note is about the style itself, "
                            "else the words in storyboard chrome.fields)")
        said = [w for w in words if t0 - 2.0 <= w["start"] <= t1 + 2.0]
        n["cards"] = [c["id"] for c in active]
        md += [f"## {n['n']}. {tc(t0)}" + (f"–{tc(t1)}" if n["t_end"] else "") + f" — {n['text']}",
               f"- on screen: {active_note}",
               f"- being said: " + (" ".join(f"{w['text']}" for w in said) or "(silence)"),
               f"- word indices: " + (f"w{said[0]['i']}–w{said[-1]['i']}" if said else "—"),
               "- fix: _(describe the exact edit before making it)_", ""]
    if general:
        md += ["## General notes (no timecode)", *[f"- {g}" for g in general], ""]
    save_json(rd / "notes.json", {"notes": notes, "general": general})
    save_json(rd / "snapshot.json", snapshot(wd))
    (rd / "plan.md").write_text("\n".join(md), encoding="utf-8")
    print("\n".join(md))
    print(f"[notes] wrote {rd}")


def verify(wd: Path, rnd: str | None) -> None:
    rounds = sorted((wd / "direct").glob("round-*"))
    if not rounds:
        sys.exit("[notes] no rounds yet — run `notes.py plan` first")
    rd = wd / "direct" / f"round-{int(rnd):02d}" if rnd else rounds[-1]
    before = load_json(rd / "snapshot.json")
    after = snapshot(wd)
    data = load_json(rd / "notes.json")
    targeted = {cid for n in data["notes"] for cid in n.get("cards", [])}
    bad = 0
    if before["storyboard_other"] != after["storyboard_other"]:
        print("[verify] storyboard top-level settings changed (video/canvas) — was that requested?")
    for cid in sorted(set(before["cards"]) | set(after["cards"])):
        b, a = before["cards"].get(cid), after["cards"].get(cid)
        if b == a:
            continue
        what = "added" if b is None else "removed" if a is None else \
            "html+timing" if b["html"] != a["html"] and b["entry"] != a["entry"] else \
            "html" if b["html"] != a["html"] else "timing/layout"
        ok = cid in targeted
        bad += not ok
        print(f"[verify] {'ok  ' if ok else 'FLAG'} {cid}: {what} changed" +
              ("" if ok else "  ← no note pointed at this card. Revert unless a note clearly requires it."))
    print(f"[verify] {bad} untargeted change(s)." if bad else "[verify] only targeted cards changed.")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("plan")
    p.add_argument("workdir")
    p.add_argument("notes", help="notes file, or - for stdin")
    v = sub.add_parser("verify")
    v.add_argument("workdir")
    v.add_argument("--round")
    a = ap.parse_args()
    wd = Path(a.workdir).resolve()
    plan(wd, a.notes) if a.cmd == "plan" else verify(wd, a.round)


if __name__ == "__main__":
    main()
