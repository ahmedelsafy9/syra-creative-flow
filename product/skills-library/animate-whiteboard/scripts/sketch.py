#!/usr/bin/env python3
"""The drawings: check them, look at them, keep the good ones.

Drawings are fresh by default: you write them for this video in <workdir>/sketches/<name>.svg.
library/sketches/ holds a few pieces that set the style, plus any the user decided to keep.

  python sketch.py check <file.svg> [more.svg]         can the marker draw this?
  python sketch.py preview <workdir> <name> [name…]    picture at 1/3, 2/3 and finished → <workdir>/qa/sketches.png
  python sketch.py library                             what is in the library
  python sketch.py keep <file.svg> [--name NAME]       copy into the library (only when the user says so)
"""
from __future__ import annotations

import argparse
import re
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import SKILL_DIR, node  # noqa: E402

LIBRARY = SKILL_DIR / "library" / "sketches"
HERE = Path(__file__).resolve().parent
SHAPE = re.compile(r"<(path|line|polyline|polygon|circle|ellipse|rect)\b", re.I)
BANNED = re.compile(r"<(script|text|image|foreignObject|style|use|a|animate\w*)\b|\son\w+\s*=|https?://(?!www\.w3\.org)", re.I)
PATH_D = re.compile(r"\bd\s*=\s*\"([^\"]*)\"")


def check(path: Path) -> list[str]:
    """Problems that would break the marker. Taste is for your eyes, on the preview."""
    src = path.read_text(encoding="utf-8")
    problems = []
    if not re.search(r"<svg\b[^>]*\bviewBox\s*=", src, re.I):
        problems.append("the <svg> needs a viewBox")
    n = len(SHAPE.findall(src))
    if n == 0:
        problems.append("no strokes in it")
    for m in BANNED.finditer(src):
        problems.append(f"{m.group(0).strip()} can't be drawn stroke by stroke, or isn't allowed")
    for d in PATH_D.findall(src):
        if not re.match(r"\s*[Mm]", d):
            problems.append(f"a path must start with M: {d[:30]}…")
        if re.search(r"[^MmLlHhVvCcSsQqTtAaZz\d\s,.eE+-]", d):
            problems.append(f"odd characters in a path: {d[:30]}…")
    # a closed outline traced around a shape looks like a stencil, not a drawing; a single line is what a marker makes
    filled = re.findall(r"\bfill\s*=\s*\"(?!none)([^\"]+)\"", src)
    if n and len(filled) > n / 2:
        problems.append(f"{len(filled)} of {n} strokes have a fill: draw with lines; add colour with a separate wash shape")
    parts = re.findall(r"data-part\s*=\s*\"([\w-]+)\"", src)
    if len(parts) != len(set(parts)):
        problems.append("two parts share a name")
    return problems


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("check")
    c.add_argument("files", nargs="+")
    p = sub.add_parser("preview")
    p.add_argument("workdir")
    p.add_argument("names", nargs="+")
    sub.add_parser("library")
    k = sub.add_parser("keep")
    k.add_argument("file")
    k.add_argument("--name")
    a = ap.parse_args()

    if a.cmd == "check":
        bad = 0
        for f in a.files:
            problems = check(Path(f))
            print(f"[sketch] {Path(f).name}: " + ("ok" if not problems else ""))
            for m in problems:
                print(f"  - {m}")
            bad += bool(problems)
        sys.exit(1 if bad else 0)
    if a.cmd == "preview":
        wd = Path(a.workdir).resolve()
        files = []
        for name in a.names:
            fresh, lib = wd / "sketches" / f"{name}.svg", LIBRARY / f"{name}.svg"
            f = fresh if fresh.exists() else lib
            if not f.exists():
                sys.exit(f"[error] no drawing '{name}' in {wd / 'sketches'} or the library")
            for m in check(f):
                print(f"[sketch] {name}: {m}")
            files.append(str(f))
        out = wd / "qa" / "sketches.png"
        rc = subprocess.call([node(), str(HERE / "wb_browser.mjs"), "sketch", str(out), *files,
                              "--bg", str(SKILL_DIR / "design" / "tokens.css")])
        sys.exit(rc)
    if a.cmd == "library":
        for f in sorted(LIBRARY.glob("*.svg")):
            print(f.stem)
        return
    if a.cmd == "keep":
        f = Path(a.file).resolve()
        problems = check(f)
        if problems:
            sys.exit("[sketch] not kept:\n  - " + "\n  - ".join(problems))
        dest = LIBRARY / f"{a.name or f.stem}.svg"
        if dest.exists():
            sys.exit(f"[sketch] the library already has {dest.name}; pick another --name")
        LIBRARY.mkdir(parents=True, exist_ok=True)
        shutil.copy2(f, dest)
        print(f"[sketch] kept {dest}")


if __name__ == "__main__":
    main()
