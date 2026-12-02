#!/usr/bin/env python3
"""Word-level transcription of the voiceover with faster-whisper (large-v2 by default).

Built for code-switched speech: a narrator who speaks Egyptian/Levantine/Gulf Arabic and
drops English words mid-sentence ("هنفتح الـ dashboard ونعمل export"). Nothing is
locked to one language:

  * language is auto-detected (override with --language ar|en|... only if detection is wrong)
  * multilingual=True lets faster-whisper re-detect language per 30 s window
  * a mixed Arabic/English initial prompt + your glossary nudges Whisper to keep English
    terms in Latin script instead of transliterating or translating them
  * every word is tagged by its *characters* (ar / en / num / mixed), not by Whisper's guess,
    so the graphics step knows which words need RTL handling

Outputs (in the work dir, default <video>_animate/):
  transcript.json        flat word array [{i,text,start,end,prob,script,lang}] (HyperFrames-compatible)
  segments.json          sentence-level chunks with word index ranges
  transcript.txt         readable, indexed transcript for the agent (S### start→end | w#–w# | text)
  transcript.srt         subtitles, handy for checking in any player
  transcript.report.json model, language, timings, low-confidence words to double-check

Two ways to run it:
  * raw (course-animate): `--raw --workdir <lesson>/raw` transcribes the voiceover file itself, before the course
    style exists, so all lessons can be transcribed in the background (transcribe_all.py does this). prepare.py
    later moves the words onto the lesson's timeline (the intro's offset).
  * on a prepared work dir: after prepare.py, transcribes its master sound track (times already on the timeline).

Usage:
  python transcribe.py lesson01.wav --raw --workdir D:/course/_course/lessons/L01/raw --language en
  python transcribe.py path/to/voiceover.wav          (after prepare.py --style …)
  python transcribe.py voiceover.wav --glossary "Syra,CapCut,HyperFrames,Claude"
  python transcribe.py voiceover.wav --model large-v2 --device cuda --compute-type float16
"""
from __future__ import annotations

import argparse
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (TERMINAL_RE, heavy_slot, load_config, load_json, probe, require_bin, run, script_of,  # noqa: E402
                    tc, workdir_for, write_transcript_files)

# A neutral Egyptian-Arabic sentence with English terms in Latin script: keeps code-switched terms in English.
MIXED_PROMPT = (
    "النهارده في الدرس ده هنتكلم عن إزاي نقدم presentation قدام مجموعة، والـ body language، والـ eye contact. "
    "هنشوف الأرقام والخطوات واحدة واحدة: 3 نصايح، و 5 دقايق، و 40% من الناس."
)
EN_PROMPT = "In this lesson, we'll look at the key ideas step by step, with clear examples and a short summary."
TERMINAL = TERMINAL_RE


def pick_device(device: str, compute_type: str) -> tuple[str, str]:
    if device == "auto":
        try:
            import ctranslate2
            device = "cuda" if ctranslate2.get_cuda_device_count() > 0 else "cpu"
        except Exception:
            device = "cpu"
    if compute_type == "auto":
        compute_type = "float16" if device == "cuda" else "int8"
    return device, compute_type


def extract_audio(video: Path, wd: Path) -> Path:
    require_bin("ffmpeg")
    wav = wd / "audio_16k.wav"
    run(["ffmpeg", "-y", "-v", "error", "-i", str(video), "-vn", "-ac", "1", "-ar", "16000",
         "-c:a", "pcm_s16le", str(wav)])
    return wav


def build_prompt(glossary: list[str], extra: str | None, language: str | None = None) -> str:
    parts = [EN_PROMPT if language == "en" else MIXED_PROMPT]
    if glossary:
        parts.append("Names and terms: " + ", ".join(glossary) + ".")
    if extra:
        parts.append(extra)
    # Whisper only keeps the last ~224 tokens of the prompt.
    return " ".join(parts)[-800:]


def group_segments(words: list[dict], raw_segments: list[tuple[int, int]],
                   max_gap: float = 0.7, max_len: float = 8.0) -> list[dict]:
    """Split Whisper segments further at pauses / sentence ends so each chunk is one idea."""
    out = []
    for a, b in raw_segments:
        start = a
        for k in range(a, b + 1):
            w = words[k]
            last = k == b
            gap = (words[k + 1]["start"] - w["end"]) if not last else 0
            long_enough = w["end"] - words[start]["start"] >= max_len
            if last or gap >= max_gap or TERMINAL.search(w["text"]) or long_enough:
                chunk = words[start:k + 1]
                text = " ".join(x["text"] for x in chunk).strip()
                scripts = {x["script"] for x in chunk}
                out.append({
                    "id": f"S{len(out) + 1:03d}",
                    "start": chunk[0]["start"],
                    "end": chunk[-1]["end"],
                    "w0": chunk[0]["i"],
                    "w1": chunk[-1]["i"],
                    "text": text,
                    "mixed": ("ar" in scripts or "mixed" in scripts) and ("en" in scripts or "mixed" in scripts),
                })
                start = k + 1
    return out



def _add_cuda_dll_dirs() -> None:
    """Windows: CTranslate2 needs cublas64_12.dll / cudnn*.dll. They usually ship inside the
    venv's torch/lib or nvidia/*/bin wheels, which aren't on the DLL search path by default."""
    import os
    if os.name != "nt":
        return
    import site
    roots = [Path(p) for p in site.getsitepackages() + [site.getusersitepackages()]]
    for root in roots:
        cands = [root / "torch" / "lib", root / "ctranslate2"] + list((root / "nvidia").glob("*/bin"))
        for d in cands:
            if d.is_dir():
                try:
                    os.add_dll_directory(str(d))
                except OSError:
                    pass
                os.environ["PATH"] = str(d) + os.pathsep + os.environ.get("PATH", "")

def main() -> None:
    cfg = load_config()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video")
    ap.add_argument("--workdir")
    ap.add_argument("--model", default=cfg["whisper_model"])
    ap.add_argument("--language", default=cfg["whisper_language"],
                    help="auto (default) or a code like ar/en. Only force it if auto-detect picks wrong.")
    ap.add_argument("--glossary", default="", help="comma-separated names/terms said in the video")
    ap.add_argument("--prompt", default=None, help="extra context sentence for Whisper")
    ap.add_argument("--device", default=cfg["whisper_device"])
    ap.add_argument("--compute-type", default=cfg["whisper_compute_type"])
    ap.add_argument("--beam-size", type=int, default=5)
    ap.add_argument("--no-multilingual", action="store_true",
                    help="detect language once for the whole file instead of per window")
    ap.add_argument("--raw", action="store_true",
                    help="transcribe the voiceover file itself (no prepare.py needed); times are the file's own")
    args = ap.parse_args()

    try:
        _add_cuda_dll_dirs()
        from faster_whisper import WhisperModel
    except ImportError:
        sys.exit("[error] faster-whisper is not installed in this Python. "
                 "Use the Python from your rough-cut venv or: pip install faster-whisper")

    video = Path(args.video).resolve()
    if not video.exists():
        sys.exit(f"[error] not found: {video}")
    wd = Path(args.workdir).resolve() if args.workdir else workdir_for(video)
    if args.raw:
        wd.mkdir(parents=True, exist_ok=True)
        duration = probe(video)["duration"]
    else:
        if not (wd / "metadata.json").exists():
            sys.exit(f"[error] {wd / 'metadata.json'} missing — run prepare.py --style <course>/_course/style first (or use --raw): "
                     "the transcript is made from its master sound track, so word times are on the video's timeline")
        meta = load_json(wd / "metadata.json")
        video = Path(meta["master"])  # the voiceover, shifted by the style's intro
        duration = meta["duration"]

    glossary = [g.strip() for g in (args.glossary.split(",") if args.glossary else []) if g.strip()]
    glossary = list(dict.fromkeys(cfg.get("glossary", []) + glossary))
    device, compute_type = pick_device(args.device, args.compute_type)
    language = None if args.language in ("auto", "", None) else args.language
    prompt = build_prompt(glossary, args.prompt, language)

    print(f"[transcribe] {video.name}  ({tc(duration)})  model={args.model} device={device}/{compute_type} "
          f"language={language or 'auto'} multilingual={not args.no_multilingual}")
    wav = extract_audio(video, wd)

    slot = heavy_slot(wd, "gpu", 1).__enter__()  # one Whisper at a time on this PC, across every course
    t0 = time.time()
    model = WhisperModel(args.model, device=device, compute_type=compute_type)
    kwargs = dict(
        language=language,
        task="transcribe",               # never translate
        beam_size=args.beam_size,
        word_timestamps=True,
        vad_filter=True,
        vad_parameters=dict(min_silence_duration_ms=300, speech_pad_ms=200),
        condition_on_previous_text=False,  # stops language "lock-in" and repetition loops
        initial_prompt=prompt,
        hallucination_silence_threshold=2.0,
        temperature=[0.0, 0.2, 0.4, 0.6],
    )
    if not args.no_multilingual:
        kwargs["multilingual"] = True
    # Decode the 16 kHz mono WAV ourselves: some faster-whisper/PyAV version pairs
    # crash inside decode_audio (av.open() got an unexpected keyword 'metadata_errors').
    import wave
    import numpy as np
    with wave.open(str(wav), "rb") as wf:
        assert wf.getframerate() == 16000 and wf.getsampwidth() == 2, "audio_16k.wav must be 16 kHz 16-bit"
        pcm = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16)
        if wf.getnchannels() > 1:
            pcm = pcm.reshape(-1, wf.getnchannels()).mean(axis=1)
    audio = (pcm.astype(np.float32) / 32768.0)
    try:
        segments, info = model.transcribe(audio, **kwargs)
    except TypeError:
        # older faster-whisper without multilingual / hallucination_silence_threshold
        kwargs.pop("multilingual", None)
        kwargs.pop("hallucination_silence_threshold", None)
        segments, info = model.transcribe(audio, **kwargs)

    words: list[dict] = []
    raw_segments: list[tuple[int, int]] = []
    suspicious: list[dict] = []
    for seg in segments:
        seg_lang = getattr(seg, "language", None) or info.language
        first = len(words)
        for w in (seg.words or []):
            text = w.word.replace("\ufeff", "").replace("\u200b", "").strip()
            if not text:
                continue
            start = max(0.0, min(float(w.start), duration))
            end = max(start, min(float(w.end), duration))
            if words and start < words[-1]["start"]:
                start = words[-1]["start"]
            words.append({
                "i": len(words),
                "text": text,
                "start": round(start, 3),
                "end": round(max(end, start + 0.02), 3),
                "prob": round(float(w.probability), 3),
                "script": script_of(text),
                "lang": seg_lang,
            })
        if len(words) > first:
            raw_segments.append((first, len(words) - 1))
            if getattr(seg, "no_speech_prob", 0) > 0.6 and getattr(seg, "avg_logprob", 0) < -1.0:
                suspicious.append({"start": seg.start, "end": seg.end, "text": seg.text.strip(),
                                   "why": "high no_speech_prob — possible hallucination"})
        print(f"\r[transcribe] {tc(seg.end)} / {tc(duration)}", end="", flush=True)
    print()
    elapsed = time.time() - t0
    del model
    slot.__exit__(None, None, None)
    if not words:
        sys.exit("[error] Whisper returned no words. Is there speech in this file?")

    # repeated-phrase loops are a classic Whisper failure on silence/music
    texts = [w["text"] for w in words]
    for n in (3, 4, 5):
        for k in range(0, len(texts) - 3 * n):
            if texts[k:k + n] == texts[k + n:k + 2 * n] == texts[k + 2 * n:k + 3 * n]:
                suspicious.append({"start": words[k]["start"], "end": words[k + 3 * n - 1]["end"],
                                   "text": " ".join(texts[k:k + n]), "why": "phrase repeated 3x — check"})
                break

    segs = group_segments(words, raw_segments)
    low = [w for w in words if w["prob"] < 0.45]

    by_script: dict[str, int] = {}
    for w in words:
        by_script[w["script"]] = by_script.get(w["script"], 0) + 1
    report = {
        "video": str(video),
        "model": args.model,
        "device": f"{device}/{compute_type}",
        "detected_language": info.language,
        "language_probability": round(float(info.language_probability), 3),
        "forced_language": language,
        "glossary": glossary,
        "duration": duration,
        "seconds_taken": round(elapsed, 1),
        "words": len(words),
        "segments": len(segs),
        "words_by_script": by_script,
        "low_confidence_words": [{"i": w["i"], "text": w["text"], "at": tc(w["start"]), "prob": w["prob"]}
                                 for w in low][:200],
        "suspicious": suspicious,
    }
    if args.raw:
        report["raw"] = True
    write_transcript_files(wd, words, segs, report, video.name)

    print(f"[transcribe] done in {elapsed:.0f}s — {len(words)} words, {len(segs)} segments, "
          f"scripts={by_script}, detected={info.language} ({info.language_probability:.2f})")
    print(f"[transcribe] {len(low)} low-confidence words, {len(suspicious)} suspicious spans — "
          f"see transcript.report.json")
    print(f"[transcribe] wrote {wd}")


if __name__ == "__main__":
    main()
