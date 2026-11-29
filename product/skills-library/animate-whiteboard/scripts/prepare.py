#!/usr/bin/env python3
"""Prepare a voice for the whiteboard. Run once per video, after transcribe.py.

Takes any audio or video file; only the voice is used. In the work dir (<source>_whiteboard/) it writes:
  1. metadata.json       duration and audio details
  2. public/voice.m4a    the voice for the composition (the original file is never touched)

Usage:
  python prepare.py path/to/voice.mp3
  python prepare.py recording.mp4 --workdir D:/videos/ep3_whiteboard
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import probe, require_bin, run, save_json, tc, workdir_for  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("source")
    ap.add_argument("--workdir")
    a = ap.parse_args()

    src = Path(a.source).resolve()
    if not src.exists():
        sys.exit(f"[error] not found: {src}")
    wd = Path(a.workdir).resolve() if a.workdir else workdir_for(src)
    wd.mkdir(parents=True, exist_ok=True)
    meta = probe(src)
    if not meta["has_audio"]:
        sys.exit(f"[error] {src.name} has no audio. This skill is timed by the voice, so it needs a recording.")
    save_json(wd / "metadata.json", meta)
    require_bin("ffmpeg")
    out = wd / "public" / "voice.m4a"
    out.parent.mkdir(parents=True, exist_ok=True)
    run(["ffmpeg", "-y", "-v", "error", "-i", str(src), "-vn", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", str(out)])
    print(f"[prepare] {src.name}: voice {tc(meta['duration'])} -> {out}")


if __name__ == "__main__":
    main()
