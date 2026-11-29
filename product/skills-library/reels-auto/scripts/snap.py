#!/usr/bin/env python3
"""Stills of the built reel, before rendering: the start, middle and end of every beat and the closing.

  python snap.py <reel> [--at 3.2,7.5] [--beats b02,b05]

Writes <reel>/snaps/ (one PNG per moment) and snaps/contact-sheet.jpg. A snapshot takes seconds and a
render takes minutes: look at every still before rendering.
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_json, tc  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("workdir")
    ap.add_argument("--at", default="")
    ap.add_argument("--beats", default="", help="only these beats (and 'closing'): after a small fix, re-capture just what changed")
    a = ap.parse_args()
    wd = Path(a.workdir).resolve()
    rep = load_json(wd / "build_report.json")
    times = []
    only = {x.strip() for x in a.beats.split(",") if x.strip()}
    for b in rep["beats"]:
        if only and b["id"] not in only:
            continue
        s, e = b["start"], b["end"]
        times += [s + min(0.35, (e - s) / 4), (s + e) / 2, e - min(0.3, (e - s) / 4)]
    c = rep["closing"]
    if not only or "closing" in only:
        times += [c["start"] + 0.6, max(c["start"], rep["duration"] - 0.3)]
    times += [float(x) for x in a.at.split(",") if x.strip()]
    times = sorted({round(t, 2) for t in times if 0 <= t < rep["duration"]})
    out = wd / "snaps"
    if out.exists():
        shutil.rmtree(out)
    npx = shutil.which("npx") or shutil.which("npx.cmd")
    if not npx:
        sys.exit("[error] npx not found — install Node.js 22+")
    rc = subprocess.call([npx, "hyperframes", "snapshot", str(wd / "public"), "--at", ",".join(f"{t:.2f}" for t in times),
                          "--no-end", "--describe", "false", "-o", str(out)])
    if rc != 0:
        sys.exit("[error] snapshot failed")
    print(f"[snap] {len(times)} stills -> {out} (contact-sheet*.jpg). Times: " + ", ".join(tc(t) for t in times))


if __name__ == "__main__":
    main()
