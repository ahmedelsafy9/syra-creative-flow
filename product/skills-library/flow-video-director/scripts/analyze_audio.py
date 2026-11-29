#!/usr/bin/env python3
"""Measure an audio file and find its pauses. Reads only; never changes the source.

    python analyze_audio.py voice.wav --json plan/audio.json
    python analyze_audio.py voice.mp3 --noise-db -30 --min-silence 0.25

Pauses come from FFmpeg's silencedetect. They are where a sentence boundary can be, not proof of one:
check the proposed cut points against the transcript.
"""
import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path


def need(tool):
    if not shutil.which(tool):
        raise SystemExit(f"{tool} not found. Install FFmpeg and make sure ffmpeg/ffprobe are on PATH.")


def probe(path):
    cmd = ["ffprobe", "-v", "error", "-show_entries",
           "format=duration,format_name,size,bit_rate:stream=codec_type,codec_name,sample_rate,channels,channel_layout",
           "-of", "json", str(path)]
    return json.loads(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout)


def find_silences(path, noise_db, min_silence):
    cmd = ["ffmpeg", "-hide_banner", "-nostats", "-i", str(path),
           "-af", f"silencedetect=noise={noise_db}dB:d={min_silence}", "-f", "null", "-"]
    err = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace").stderr
    starts = [float(x) for x in re.findall(r"silence_start:\s*(-?[\d.]+)", err)]
    ends = [float(x) for x in re.findall(r"silence_end:\s*(-?[\d.]+)", err)]
    return starts, ends


def analyze(path, noise_db=-35.0, min_silence=0.30):
    data = probe(path)
    duration = float(data.get("format", {}).get("duration") or 0)
    audio = next((s for s in data.get("streams", []) if s.get("codec_type") == "audio"), None)
    if audio is None:
        raise SystemExit(f"No audio stream in {path}")
    starts, ends = find_silences(path, noise_db, min_silence)
    pauses = []
    for i, start in enumerate(starts):
        start = max(0.0, start)
        end = ends[i] if i < len(ends) else duration  # a silence still open at the end of the file
        end = min(duration, end)
        if end <= start:
            continue
        pauses.append({
            "start": round(start, 3), "end": round(end, 3),
            "duration": round(end - start, 3), "mid": round((start + end) / 2, 3),
            "position": "leading" if start <= 0.05 else "trailing" if end >= duration - 0.05 else "inner",
        })
    # Speech = everything between the pauses
    speech, cursor = [], 0.0
    for p in pauses:
        if p["start"] - cursor > 0.05:
            speech.append({"start": round(cursor, 3), "end": p["start"], "duration": round(p["start"] - cursor, 3)})
        cursor = p["end"]
    if duration - cursor > 0.05:
        speech.append({"start": round(cursor, 3), "end": round(duration, 3), "duration": round(duration - cursor, 3)})
    inner = [p for p in pauses if p["position"] == "inner"]
    return {
        "file": str(Path(path).resolve()),
        "duration_seconds": round(duration, 3),
        "duration_mmss": f"{int(duration // 60):02d}:{duration % 60:06.3f}",
        "format": data.get("format", {}).get("format_name"),
        "codec": audio.get("codec_name"),
        "sample_rate": int(audio["sample_rate"]) if audio.get("sample_rate") else None,
        "channels": audio.get("channels"),
        "channel_layout": audio.get("channel_layout"),
        "detection": {"noise_db": noise_db, "min_silence_seconds": min_silence},
        "pauses": pauses,
        "cut_candidates": [{"time": p["mid"], "pause_seconds": p["duration"]} for p in inner],
        "speech_segments": speech,
        "notes": ([] if inner else ["No inner pauses found. Try a higher --noise-db (e.g. -28) or a shorter "
                                    "--min-silence; until then any cut point is a guess."]),
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("audio", type=Path)
    ap.add_argument("--json", type=Path, help="write the full result here")
    ap.add_argument("--noise-db", type=float, default=-35.0, help="level below which sound counts as silence (default -35)")
    ap.add_argument("--min-silence", type=float, default=0.30, help="shortest pause to report, seconds (default 0.30)")
    a = ap.parse_args()
    if not a.audio.is_file():
        raise SystemExit(f"Not found: {a.audio}")
    need("ffprobe")
    need("ffmpeg")
    result = analyze(a.audio, a.noise_db, a.min_silence)
    if a.json:
        a.json.parent.mkdir(parents=True, exist_ok=True)
        a.json.write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8")
    brief = {k: result[k] for k in ("file", "duration_seconds", "duration_mmss", "codec", "sample_rate", "channels")}
    brief["inner_pauses"] = len(result["cut_candidates"])
    brief["cut_candidates"] = result["cut_candidates"]
    brief["notes"] = result["notes"]
    json.dump(brief, sys.stdout, indent=2, ensure_ascii=False)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
