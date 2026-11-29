#!/usr/bin/env python3
"""Do two renders of the same board match? Compares them frame by frame (SSIM, via ffmpeg).

Local renders on Windows use screenshot capture, and HyperFrames only promises pixel-exact output in Docker,
so this allows tiny differences rather than demanding identical files. 1.0 means identical frames.

  python compare_renders.py a.mp4 b.mp4 [--min 0.995]
Exit code 1 if any frame falls below --min, or the two differ in frame count.
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import probe, require_bin, run, tc  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("a")
    ap.add_argument("b")
    ap.add_argument("--min", type=float, default=0.995, help="lowest SSIM allowed on any frame")
    a = ap.parse_args()
    require_bin("ffmpeg")
    pa, pb = probe(a.a), probe(a.b)
    if (pa["width"], pa["height"]) != (pb["width"], pb["height"]):
        sys.exit(f"[compare] different sizes: {pa['width']}x{pa['height']} vs {pb['width']}x{pb['height']}")
    res = run(["ffmpeg", "-hide_banner", "-nostats", "-i", a.a, "-i", a.b, "-lavfi", "[0:v][1:v]ssim=stats_file=-", "-f", "null", "-"], check=False)
    frames = [float(m.group(1)) for m in re.finditer(r"^n:\d+.*?All:([\d.]+)", res.stdout, re.M)]
    if not frames:
        sys.exit(f"[compare] ffmpeg gave no per-frame result:\n{res.stderr[-500:]}")
    worst = min(frames)
    fps = pa["fps"] or 30
    at = frames.index(worst) / fps
    below = sum(1 for f in frames if f < a.min)
    same_len = abs(pa["duration"] - pb["duration"]) <= 1.5 / fps
    print(f"[compare] {len(frames)} frames · mean SSIM {sum(frames) / len(frames):.5f} · worst {worst:.5f} at {tc(at)} · "
          f"{below} frame(s) below {a.min} · length {pa['duration']:.2f}s vs {pb['duration']:.2f}s")
    sys.exit(0 if below == 0 and same_len else 1)


if __name__ == "__main__":
    main()
