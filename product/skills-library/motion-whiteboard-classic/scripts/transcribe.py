#!/usr/bin/env python3
"""Word-level timings for a narration (optional helper for analyze-audio.mjs --words).

  python transcribe.py <audio file> <out dir> [--model small] [--language auto] [--device auto]

Writes <out dir>/words.json   [{"i": 0, "text": "Every", "start": 0.42, "end": 0.71, "prob": 0.98}, ...]
       <out dir>/transcript.txt  one line per sentence / pause, with the word index range in front

Needs faster-whisper (pip install faster-whisper). Language is detected per 30 s window by default,
so a speaker may switch between Arabic and English. Fix recognition mistakes by editing "text" only;
never change "start", "end" or "i": beats in the storyboard point at them.
"""
import argparse
import json
import sys
from pathlib import Path


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("audio")
    ap.add_argument("out_dir")
    ap.add_argument("--model", default="small", help="tiny, base, small, medium, large-v2, large-v3 (bigger = slower, more accurate)")
    ap.add_argument("--language", default="auto")
    ap.add_argument("--device", default="auto")
    ap.add_argument("--prompt", default=None, help="names and terms to expect, to keep their spelling")
    ap.add_argument("--ffmpeg", default="ffmpeg")
    a = ap.parse_args()

    try:
        from faster_whisper import WhisperModel
    except ImportError:
        sys.exit("[error] faster-whisper is not installed: pip install faster-whisper")

    # Decode with FFmpeg ourselves (16 kHz mono float): it reads every format and does not depend on
    # the PyAV version faster-whisper happens to be installed with.
    import subprocess

    import numpy as np
    raw = subprocess.run([a.ffmpeg, "-v", "error", "-i", a.audio, "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    audio = np.frombuffer(raw, dtype=np.float32)

    lang = None if a.language == "auto" else a.language

    def transcribe(device: str, compute: str):
        model = WhisperModel(a.model, device=device, compute_type=compute)
        kwargs = dict(language=lang, task="transcribe", word_timestamps=True, vad_filter=True,
                      vad_parameters=dict(min_silence_duration_ms=300), condition_on_previous_text=False,
                      initial_prompt=a.prompt)
        if lang is None:
            kwargs["multilingual"] = True
        try:
            segments, info = model.transcribe(audio, **kwargs)
        except TypeError:  # older faster-whisper without `multilingual`
            kwargs.pop("multilingual", None)
            segments, info = model.transcribe(audio, **kwargs)
        words, lines = [], []
        for seg in segments:  # the work happens here: segments is a generator
            first = len(words)
            for w in seg.words or []:
                text = w.word.strip()
                if not text:
                    continue
                words.append({"i": len(words), "text": text, "start": round(w.start, 3), "end": round(w.end, 3),
                              "prob": round(w.probability, 3)})
            if len(words) > first:
                lines.append(f"[{first:>3}–{len(words) - 1:<3}] {words[first]['start']:7.2f}s  "
                             + " ".join(x["text"] for x in words[first:]))
        return words, lines, info

    try:
        words, lines, info = transcribe(a.device, "auto")
    except RuntimeError as e:  # a GPU was detected but its CUDA libraries are missing: use the CPU
        if a.device == "cpu":
            raise
        print(f"[words] GPU not usable ({str(e).splitlines()[0][:90]}); using the CPU instead")
        words, lines, info = transcribe("cpu", "int8")

    out = Path(a.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    (out / "words.json").write_text(json.dumps(words, ensure_ascii=False, indent=1), encoding="utf-8")
    (out / "transcript.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    low = [w for w in words if w["prob"] < 0.45]
    print(f"[words] {len(words)} words, language {info.language} ({info.language_probability:.2f}), "
          f"{len(low)} low-confidence -> {out / 'words.json'}")
    for line in lines:
        print("        " + line)
    if low:
        print("[words] check these against the audio: " + ", ".join(f"{w['i']}:{w['text']}" for w in low[:20]))


if __name__ == "__main__":
    main()
