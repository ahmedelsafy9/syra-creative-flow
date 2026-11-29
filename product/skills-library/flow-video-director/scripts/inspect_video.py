#!/usr/bin/env python3
"""Report what a video file actually is: container, picture, frame rate, duration, audio.

    python inspect_video.py renders/clip01.mp4
    python inspect_video.py final/video.mp4 --json qa/final.inspect.json
"""
import argparse
import json
import shutil
import subprocess
import sys
from fractions import Fraction
from pathlib import Path


def inspect(path):
    if not shutil.which("ffprobe"):
        raise SystemExit("ffprobe not found. Install FFmpeg and make sure it is on PATH.")
    cmd = ["ffprobe", "-v", "error", "-show_entries",
           "format=duration,format_name,size,bit_rate:"
           "stream=index,codec_type,codec_name,width,height,pix_fmt,r_frame_rate,avg_frame_rate,nb_frames,"
           "duration,sample_rate,channels,bit_rate",
           "-of", "json", str(path)]
    data = json.loads(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout)
    fmt = data.get("format", {})
    video = next((s for s in data.get("streams", []) if s.get("codec_type") == "video"), None)
    audio = next((s for s in data.get("streams", []) if s.get("codec_type") == "audio"), None)

    def num(value):
        try:
            return float(value)
        except (TypeError, ValueError):
            return None

    def rate(value):
        try:
            return round(float(Fraction(value)), 3) if value and not value.endswith("/0") else None
        except (ValueError, ZeroDivisionError):
            return None

    out = {
        "file": str(Path(path).resolve()),
        "container": fmt.get("format_name"),
        "duration_seconds": round(num(fmt.get("duration")) or 0.0, 3),
        "size_bytes": int(fmt["size"]) if fmt.get("size") else None,
        "video": None,
        "audio": None,
        "problems": [],
    }
    if video:
        w, h = video.get("width"), video.get("height")
        ratio = None
        if w and h:
            r = w / h
            ratio = "16:9" if abs(r - 16 / 9) < 0.02 else "9:16" if abs(r - 9 / 16) < 0.02 else \
                "1:1" if abs(r - 1) < 0.02 else "4:3" if abs(r - 4 / 3) < 0.02 else f"{r:.3f}:1"
        out["video"] = {
            "codec": video.get("codec_name"), "width": w, "height": h, "aspect_ratio": ratio,
            "pix_fmt": video.get("pix_fmt"), "fps": rate(video.get("avg_frame_rate")) or rate(video.get("r_frame_rate")),
            "frames": int(video["nb_frames"]) if str(video.get("nb_frames", "")).isdigit() else None,
            "duration_seconds": round(num(video.get("duration")) or out["duration_seconds"], 3),
        }
    else:
        out["problems"].append("no video stream")
    if audio:
        out["audio"] = {
            "codec": audio.get("codec_name"),
            "sample_rate": int(audio["sample_rate"]) if audio.get("sample_rate") else None,
            "channels": audio.get("channels"),
            "duration_seconds": round(num(audio.get("duration")) or out["duration_seconds"], 3),
        }
        if out["video"]:
            out["audio_minus_video_seconds"] = round(
                out["audio"]["duration_seconds"] - out["video"]["duration_seconds"], 3)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video", type=Path)
    ap.add_argument("--json", type=Path)
    a = ap.parse_args()
    if not a.video.is_file():
        raise SystemExit(f"Not found: {a.video}")
    result = inspect(a.video)
    if a.json:
        a.json.parent.mkdir(parents=True, exist_ok=True)
        a.json.write_text(json.dumps(result, indent=2), encoding="utf-8")
    json.dump(result, sys.stdout, indent=2)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
