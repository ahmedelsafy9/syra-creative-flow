#!/usr/bin/env python3
"""Fit the course's music bed to one lesson: the same music in every lesson, cut to this lesson's length.

  python music_bed.py <workdir>

Reads the course style's `music` (style.json, references/course-style.md):

  "music": { "file": "chrome/music-bed.wav", "from": "intro", "to": "end", "volume_db": -22,
             "fade_in": 1.5, "fade_out": 3.0, "duck_db": -12 }

`from`: "intro" (0 s), "body" (when the voice starts) or seconds. `to`: "end" (the timeline's end), "body" (when
the body ends) or seconds. A bed shorter than that is looped with a 2 s crossfade. Writes
<workdir>/sounds/music-bed.wav (48 kHz stereo, faded in and out, NOT level-adjusted: volume and ducking are set in
SYRA Studio) and prints where it starts on the timeline and the settings to use there:

  import_media([<that file>], {"folder": "sounds"}) -> add_clip(<its path>, <start>, <a music track>)
  -> set_clip_audio(<clip>, volumeDb=<volume_db>) -> duck_music(<clip>, <duck_db>)
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_json, load_style, probe, require_bin, run, save_json, style_dir  # noqa: E402


def anchor(v, timing: dict, default: float) -> float:
    if isinstance(v, (int, float)):
        return float(v)
    if v == "intro":
        return 0.0
    if v == "body":
        return float(timing["body"][0])
    if v == "body-end":
        return float(timing["body"][1])
    if v == "end":
        return float(timing["duration"])
    return default


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("workdir")
    a = ap.parse_args()
    wd = Path(a.workdir).resolve()
    meta = load_json(wd / "metadata.json")
    timing = load_json(wd / "chrome.json")
    style = load_style(meta["style"])
    m = style.get("music")
    if not m or not m.get("file"):
        sys.exit("[error] the course style has no music (style.json -> music)")
    bed = style_dir(meta["style"]) / m["file"]
    if not bed.exists():
        sys.exit(f"[error] {bed} missing")
    start = anchor(m.get("from", "intro"), timing, 0.0)
    to = m.get("to", "end")
    end = anchor("body-end" if to == "body" else to, timing, float(timing["duration"]))
    length = max(0.5, end - start)
    fin, fout = float(m.get("fade_in", 1.5)), float(m.get("fade_out", 3.0))
    blen = probe(bed)["duration"]
    out = wd / "sounds" / "music-bed.wav"
    out.parent.mkdir(parents=True, exist_ok=True)
    require_bin("ffmpeg")
    if blen >= length + 0.05:
        src_args = ["-i", str(bed)]
        chain = f"[0:a]atrim=0:{length:.4f},asetpts=N/SR/TB"
    else:
        # loop with a crossfade: enough copies chained by acrossfade
        xf = min(2.0, blen / 4)
        copies = int((length - xf) // (blen - xf)) + 2
        src_args = []
        for _ in range(copies):
            src_args += ["-i", str(bed)]
        parts, prev = [], "[0:a]"
        for k in range(1, copies):
            lab = f"[x{k}]"
            parts.append(f"{prev}[{k}:a]acrossfade=d={xf:.3f}:c1=tri:c2=tri{lab}")
            prev = lab
        chain = ";".join(parts) + f";{prev}atrim=0:{length:.4f},asetpts=N/SR/TB"
    chain += (f",afade=t=in:d={fin:.3f},afade=t=out:st={max(0.0, length - fout):.3f}:d={fout:.3f}"
              ",aformat=sample_rates=48000:channel_layouts=stereo[out]")
    run(["ffmpeg", "-y", "-v", "error", *src_args, "-filter_complex", chain, "-map", "[out]",
         "-c:a", "pcm_s16le", str(out)])
    info = {"file": str(out), "start": round(start, 3), "duration": round(length, 3),
            "volume_db": m.get("volume_db", -22), "duck_db": m.get("duck_db", -12)}
    save_json(wd / "sounds" / "music-bed.json", info)
    print(f"[music] {out}  start {start:.2f}s  length {length:.2f}s  -> in SYRA Studio: volume "
          f"{info['volume_db']} dB, duck_music {info['duck_db']} dB")


if __name__ == "__main__":
    main()
