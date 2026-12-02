#!/usr/bin/env python3
"""Prepare a lesson's voiceover for animation in the course style. Run once per lesson, after the course style exists.

Does three things in the work dir (<voiceover>_animate/):
  1. public/voiceover.wav   the master sound track: the voiceover, delayed by the style's intro when the intro plays
                            "before" it and padded with silence for an outro that plays "after" it (48 kHz stereo
                            WAV). The original file is never touched.
  2. metadata.json          the master timeline: its length, the voice's offset, the style, the canvas
  3. chrome.json            where the style's fixed pieces sit on that timeline (intro, body, outro)

  4. transcript.*           when <workdir>/raw/ holds a transcript of the raw voiceover (transcribe_all.py), it is
                            moved onto the master timeline (every time + the intro's offset). Otherwise run
                            transcribe.py on the work dir after this.

Everything after this (transcript, storyboard, notes, SYRA Studio) uses the master timeline's seconds.

Usage (course.py prepare-all runs it for every lesson):
  python prepare.py lesson01.wav --style D:/course/_course/style --workdir D:/course/_course/lessons/L01
      --output-base "D:/course/output/L01 V1.2 Projection Without Shouting"      (one command, on one line)
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (chrome_timing, load_config, load_style, probe, require_bin, run, save_json,  # noqa: E402
                    shift_transcript, style_dir, tc, workdir_for)


def master_track(voice: Path, out: Path, pad_start: float, pad_end: float) -> None:
    require_bin("ffmpeg")
    out.parent.mkdir(parents=True, exist_ok=True)
    af = []
    if pad_start > 0:
        af.append(f"adelay={round(pad_start * 1000)}:all=1")
    if pad_end > 0:
        af.append(f"apad=pad_dur={pad_end:.4f}")
    cmd = ["ffmpeg", "-y", "-v", "error", "-i", str(voice), "-vn"]
    if af:
        cmd += ["-af", ",".join(af)]
    cmd += ["-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", str(out)]
    print(f"[prepare] master sound track -> {out.name} (voice starts at {pad_start:.2f}s, +{pad_end:.2f}s after it)")
    run(cmd)


def main() -> None:
    cfg = load_config()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("voiceover")
    ap.add_argument("--style", required=True, help="the course style's folder (<course>/_course/style)")
    ap.add_argument("--workdir")
    ap.add_argument("--output-base", default="", help="where renders go, without extension: <base>_vN.mp4")
    ap.add_argument("--retranscript", action="store_true",
                    help="move raw/ onto the timeline again even when transcript.json exists (overwrites text fixes)")
    a = ap.parse_args()

    voice = Path(a.voiceover).resolve()
    if not voice.exists():
        sys.exit(f"[error] not found: {voice}")
    style = load_style(a.style)
    wd = Path(a.workdir).resolve() if a.workdir else workdir_for(voice)
    wd.mkdir(parents=True, exist_ok=True)

    src = probe(voice)
    if not src["has_audio"]:
        sys.exit(f"[error] {voice.name} has no audio stream.")
    fps = float(cfg["canvas"]["fps"])
    timing = chrome_timing(style, src["duration"])
    master = wd / "public" / "voiceover.wav"
    master_track(voice, master, timing["voice_offset"], timing["pad_end"])
    # whole frames: the composition, the render and QA all use this length
    duration = round(int(probe(master)["duration"] * fps + 1e-6) / fps, 4)
    timing = chrome_timing(style, duration - timing["voice_offset"] - timing["pad_end"])

    meta = {
        "path": str(voice), "master": str(master), "duration": duration, "voice_duration": round(src["duration"], 4),
        "voice_offset": timing["voice_offset"], "width": cfg["canvas"]["width"], "height": cfg["canvas"]["height"],
        "fps": fps, "has_audio": True, "audio_rate": 48000,
        "style": str(style_dir(a.style)), "style_dir": str(style_dir(a.style)),
        "output_base": str(Path(a.output_base).resolve()) if a.output_base else "",
    }
    save_json(wd / "metadata.json", meta)
    save_json(wd / "chrome.json", timing)
    print(f"[prepare] {voice.name}: voice {tc(src['duration'])}, style {a.style}, master timeline {tc(duration)}")
    for k in ("intro", "body", "outro"):
        if timing.get(k):
            print(f"[prepare]   {k:5s} {tc(timing[k][0])}–{tc(timing[k][1])}")
    raw = wd / "raw"
    if (raw / "transcript.json").exists():
        if (wd / "transcript.json").exists() and not a.retranscript:
            print("[prepare] transcript.json exists already (kept; --retranscript moves raw/ onto the timeline again)")
        else:
            n = shift_transcript(raw, wd, timing["voice_offset"], duration, voice.name)
            print(f"[prepare] transcript: {n} words from raw/, moved +{timing['voice_offset']:.2f}s onto the timeline")
    else:
        print("[prepare] no raw/ transcript yet: run transcribe.py on this work dir next")
    print(f"[prepare] wrote {wd}")


if __name__ == "__main__":
    main()
