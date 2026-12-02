#!/usr/bin/env python3
"""The two previews the user approves before the lesson sessions start (references/orchestrate.md -> Phase A).

  --frame  checkpoint 1, the course frame: the intro, a few seconds of body (one simple scene, the background and
           the logo overlay), then the outro, with lesson N's words. Work dir <course>/_course/frame/.
  default  checkpoint 2, the sample: a few seconds of one real lesson's body, made like a whole lesson.

The user approves it before the lesson sessions start (references/orchestrate.md -> Phase A). It goes through the
same road as every lesson (cards -> build -> check -> SYRA Studio -> sound and music -> SYRA render), so a problem with
any part shows up while the user is still at the PC.

  python sample.py <course folder> --frame --lesson 1 [--at 0 --length 3]
  python sample.py <course folder> --lesson 2 --at 41.5 [--length 3]

`--at` is a time in that lesson's raw voiceover (its raw/transcript.txt): pick a moment with something worth showing
(a key term, a number, a short list), starting on a word and ending after one. Writes the work dir
<course>/_course/sample/: the cut voiceover as public/voiceover.wav, metadata.json, chrome.json (body only: no intro
or outro, the background and the logo overlay on), and the transcript of those seconds. Then write its storyboard and
cards and go on as for a lesson. Renders go to <course>/output/_sample_vN.mp4.
"""
from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (chrome_timing, load_config, load_json, load_style, probe, require_bin, run,  # noqa: E402
                    save_json, shift_transcript, tc)


def main() -> None:
    cfg = load_config()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("course")
    ap.add_argument("--lesson", type=int, required=True)
    ap.add_argument("--at", type=float, required=True, help="start, in the lesson's raw voiceover seconds")
    ap.add_argument("--length", type=float, default=3.0)
    ap.add_argument("--fresh", action="store_true", help="delete an earlier work dir first")
    ap.add_argument("--frame", action="store_true", help="the frame preview: intro + body + outro")
    a = ap.parse_args()
    course = Path(a.course).resolve()
    cd = course / "_course"
    c = load_json(cd / "course.json")
    l = next((x for x in c["lessons"] if x["n"] == a.lesson), None)
    if not l:
        sys.exit(f"[error] no lesson {a.lesson}")
    style = Path(c["style"])
    if not (style / "style.json").exists():
        sys.exit("[error] the course style has no style.json yet")
    raw = Path(l["workdir"]) / "raw"
    if not (raw / "transcript.json").exists():
        sys.exit(f"[error] {l['id']} isn't transcribed yet ({raw}) — wait for transcribe_all.py, or pick a lesson "
                 "that is done (course.py status)")
    wd = cd / ("frame" if a.frame else "sample")
    if a.fresh and wd.exists():
        shutil.rmtree(wd)
    (wd / "public").mkdir(parents=True, exist_ok=True)

    fps = float(cfg["canvas"]["fps"])
    src = probe(l["vo"])
    if a.at < 0 or a.at + 0.5 > src["duration"]:
        sys.exit(f"[error] --at {a.at} is outside the voiceover (0–{src['duration']:.1f}s)")
    length = min(a.length, src["duration"] - a.at)
    length = round(int(length * fps + 1e-6) / fps, 4)
    master = wd / "public" / "voiceover.wav"
    require_bin("ffmpeg")
    if a.frame:
        timing = chrome_timing(load_style(style), length)
    else:
        timing = {"voice_offset": 0.0, "pad_end": 0.0, "duration": length, "intro": None, "outro": None,
                  "body": [0.0, length]}
    pad0, pad1 = timing["voice_offset"], timing["pad_end"]
    # a 40 ms fade at each end so the cut doesn't click; delayed past the intro and padded for the outro (--frame)
    af = f"afade=t=in:d=0.04,afade=t=out:st={max(0.0, length - 0.06):.3f}:d=0.06"
    if pad0 > 0:
        af += f",adelay={round(pad0 * 1000)}:all=1"
    if pad1 > 0:
        af += f",apad=pad_dur={pad1:.4f}"
    run(["ffmpeg", "-y", "-v", "error", "-ss", f"{a.at:.3f}", "-t", f"{length:.4f}", "-i", l["vo"], "-vn",
         "-af", af, "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", str(master)])
    duration = round(int(probe(master)["duration"] * fps + 1e-6) / fps, 4)
    if a.frame:
        timing = chrome_timing(load_style(style), duration - pad0 - pad1)

    meta = {
        "path": l["vo"], "master": str(master), "duration": duration, "voice_duration": duration, "voice_offset": 0.0,
        "width": cfg["canvas"]["width"], "height": cfg["canvas"]["height"], "fps": fps, "has_audio": True,
        "audio_rate": 48000, "style": str(style), "style_dir": str(style),
        "output_base": str(Path(c["output"]) / ("_frame" if a.frame else "_sample")),
        "sample": {"lesson": l["id"], "n": l["n"], "at": a.at, "length": length, "frame": a.frame},
    }
    if not a.frame:
        timing = {"voice_offset": 0.0, "pad_end": 0.0, "duration": duration, "intro": None, "outro": None,
                  "body": [0.0, duration]}
    meta["voice_offset"] = timing["voice_offset"]
    save_json(wd / "metadata.json", meta)
    save_json(wd / "chrome.json", timing)
    n = shift_transcript(raw, wd, timing["voice_offset"], duration, f"{Path(l['vo']).name} {tc(a.at)}+{length:.1f}s",
                         window=(a.at, a.at + length))
    kind = "frame" if a.frame else "sample"
    print(f"[{kind}] {l['id']} {tc(a.at)}–{tc(a.at + length)} -> {wd}  ({n} words, timeline {tc(duration)})")
    for k in ("intro", "body", "outro"):
        if timing.get(k):
            print(f"[{kind}]   {k:5s} {tc(timing[k][0])}–{tc(timing[k][1])}")
    print(f"[{kind}] chrome.fields: python course.py fields <course> {l['n']}")
    print((wd / "transcript.txt").read_text(encoding="utf-8"))


if __name__ == "__main__":
    main()
