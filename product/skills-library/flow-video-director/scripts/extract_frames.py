#!/usr/bin/env python3
"""Save the first and last frames of a video, plus evenly spaced frames in between.

    python extract_frames.py renders/clip01.mp4 --out frames            # first + last
    python extract_frames.py renders/clip01.mp4 --out frames --count 5  # first, 3 in between, last

The last frame (<name>_last.png) is what to pass as start_frame of the next clip.
"""
import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path


def duration_of(video):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(video)],
                         capture_output=True, text=True, check=True).stdout.strip()
    return float(out)


def grab(video, target, seek=None, from_end=None):
    cmd = ["ffmpeg", "-y", "-loglevel", "error"]
    if from_end is not None:
        cmd += ["-sseof", f"-{from_end}"]
    elif seek:
        cmd += ["-ss", f"{seek:.3f}"]
    cmd += ["-i", str(video), "-frames:v", "1"]
    if from_end is not None:
        cmd += ["-update", "1"]
    cmd += [str(target)]
    subprocess.run(cmd, check=True)
    return target.is_file() and target.stat().st_size > 0


def extract(video, out_dir, count=2):
    video, out_dir = Path(video), Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    total = duration_of(video)
    stem = video.stem
    frames = []
    first = out_dir / f"{stem}_first.png"
    grab(video, first)
    frames.append({"label": "first", "time": 0.0, "path": str(first.resolve())})
    for i in range(1, max(2, count) - 1):
        t = total * i / (max(2, count) - 1)
        target = out_dir / f"{stem}_t{t:06.2f}.png"
        if grab(video, target, seek=t):
            frames.append({"label": f"t{t:.2f}", "time": round(t, 2), "path": str(target.resolve())})
    last = out_dir / f"{stem}_last.png"
    # Seek a little before the end and keep overwriting: whatever decodes last is the last frame
    ok = False
    for back in (0.25, 0.5, 1.0):
        if grab(video, last, from_end=min(back, max(total - 0.01, 0.05))):
            ok = True
            break
    if not ok:
        raise SystemExit(f"Could not read a final frame from {video}")
    frames.append({"label": "last", "time": round(total, 2), "path": str(last.resolve())})
    return {"video": str(video.resolve()), "duration_seconds": round(total, 3), "frames": frames}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video", type=Path)
    ap.add_argument("--out", type=Path, default=Path("frames"))
    ap.add_argument("--count", type=int, default=2, help="total frames to save (minimum 2: first and last)")
    a = ap.parse_args()
    if not a.video.is_file():
        raise SystemExit(f"Not found: {a.video}")
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        raise SystemExit("Install FFmpeg and make sure ffmpeg/ffprobe are on PATH.")
    json.dump(extract(a.video, a.out, a.count), sys.stdout, indent=2)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
