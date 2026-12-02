#!/usr/bin/env python3
"""Compose a calm, loopable music bed for an educational course (numpy only), when neither the user nor SYRA
Studio's library has one that fits. It is a fallback: a real track the user gives, or a fitting one from the team's
sound folder, comes first (references/sound.md -> Music).

  python compose_bed.py --out <course>/_course/style/chrome/music-bed.wav
  python compose_bed.py --out bed.wav --key F --bpm 88 --mood warm --bars 32 --seed 3

Moods (all soft, under a voice, nothing that competes with speech):
  bright   major, I–V–vi–IV, light plucked arpeggio, shaker         (default; practical skills, "you can do this")
  warm     major-7th colours, I–iii–IV–V, slower, felt piano-ish    (people skills, reflection)
  focus    minor-ish, vi–IV–I–V, steady pulse, a little darker      (safety, compliance, technical)

The piece has three sections (sparse, full, lighter) so it breathes, and wraps its reverb tail back to the start so
it loops without a seam. 48 kHz stereo 16-bit WAV, peak −3 dBFS. Listen-free checks: ffprobe for length,
`ffmpeg -i bed.wav -af volumedetect -f null -` for level, showspectrumpic for its shape.
"""
from __future__ import annotations

import argparse
import wave
from pathlib import Path

import numpy as np

SR = 48000
NOTE = {"C": 0, "C#": 1, "Db": 1, "D": 2, "D#": 3, "Eb": 3, "E": 4, "F": 5, "F#": 6, "Gb": 6, "G": 7, "G#": 8,
        "Ab": 8, "A": 9, "A#": 10, "Bb": 10, "B": 11}
MAJOR = [0, 2, 4, 5, 7, 9, 11]
MOODS = {
    # degrees (0-based scale steps) per bar of a 4-bar cycle, sevenths on/off, pulse on/off
    "bright": {"prog": [0, 4, 5, 3], "seventh": False, "pulse": True, "arp": [0, 2, 4, 7, 9, 7, 4, 2]},
    "warm": {"prog": [0, 2, 3, 4], "seventh": True, "pulse": False, "arp": [0, 4, 2, 7, 4, 9, 7, 4]},
    "focus": {"prog": [5, 3, 0, 4], "seventh": False, "pulse": True, "arp": [0, 2, 4, 2, 7, 4, 2, 4]},
}


def hz(midi: float) -> float:
    return 440.0 * 2 ** ((midi - 69) / 12)


def chord(root_midi: int, degree: int, seventh: bool) -> list[int]:
    """Scale-degree triad (or 7th) in the major key whose tonic is root_midi."""
    steps = [degree, degree + 2, degree + 4] + ([degree + 6] if seventh else [])
    out = []
    for s in steps:
        octave, idx = divmod(s, 7)
        out.append(root_midi + MAJOR[idx] + 12 * octave)
    return out


def env_adsr(n: int, a: float, r: float) -> np.ndarray:
    e = np.ones(n)
    na, nr = max(1, int(a * SR)), max(1, int(r * SR))
    e[:na] = np.linspace(0, 1, na) ** 1.5
    if nr < n:
        e[-nr:] *= np.linspace(1, 0, nr) ** 2
    return e


def additive(f: float, n: int, harmonics: int, tilt: float, decay: float | None = None,
             detune_cents: float = 0.0, phase: float = 0.0) -> np.ndarray:
    t = np.arange(n) / SR
    f = f * 2 ** (detune_cents / 1200)
    y = np.zeros(n)
    for h in range(1, harmonics + 1):
        if f * h > SR / 2.4:
            break
        amp = (1.0 / h) ** tilt
        part = amp * np.sin(2 * np.pi * f * h * t + phase * h)
        if decay is not None:
            part *= np.exp(-t * (decay * (1 + 0.9 * (h - 1))))
        y += part
    return y


def place(buf: np.ndarray, sig: np.ndarray, at: int, pan: float = 0.0, gain: float = 1.0) -> None:
    end = min(len(buf), at + len(sig))
    if end <= at:
        return
    l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    buf[at:end, 0] += sig[:end - at] * l * gain
    buf[at:end, 1] += sig[:end - at] * r * gain


def reverb(x: np.ndarray, seconds: float, rng: np.random.Generator, mix: float) -> np.ndarray:
    n = int(seconds * SR)
    t = np.arange(n) / SR
    out = np.zeros_like(x)
    for ch in range(2):
        ir = rng.standard_normal(n) * np.exp(-t * (6.9 / seconds))
        ir[: int(0.012 * SR)] = 0  # predelay
        # darken the tail
        ir = np.convolve(ir, np.ones(24) / 24, mode="same")
        ir /= np.sqrt(np.sum(ir ** 2)) + 1e-9
        size = 1 << int(np.ceil(np.log2(len(x) + n)))
        wet = np.fft.irfft(np.fft.rfft(x[:, ch], size) * np.fft.rfft(ir, size), size)[: len(x)]
        out[:, ch] = x[:, ch] * (1 - mix) + wet * mix
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", required=True)
    ap.add_argument("--key", default="D")
    ap.add_argument("--bpm", type=float, default=92)
    ap.add_argument("--mood", choices=sorted(MOODS), default="bright")
    ap.add_argument("--bars", type=int, default=32, help="a multiple of 4; 32 bars at 92 bpm is about 83 s")
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args()
    rng = np.random.default_rng(a.seed)
    mood = MOODS[a.mood]
    bpm = a.bpm * (0.9 if a.mood == "warm" else 1.0)
    beat = 60.0 / bpm
    bar = 4 * beat
    bars = max(8, a.bars - a.bars % 4)
    total = int(bars * bar * SR)
    tail = int(3.0 * SR)
    mix = np.zeros((total + tail, 2))
    tonic = 48 + NOTE[a.key]  # C3-ish
    sec_a, sec_c = bars // 4, bars - bars // 4  # sparse intro, full middle, lighter last quarter

    for b in range(bars):
        deg = mood["prog"][b % 4]
        notes = chord(tonic, deg, mood["seventh"])
        at = int(b * bar * SR)
        n_bar = int(bar * SR)
        section = 0 if b < sec_a else (1 if b < sec_c else 2)

        # pad: 3 detuned voices per note, wide, slow attack, overlapping release
        n_pad = n_bar + int(1.2 * SR)
        e = env_adsr(n_pad, 0.7, 1.4)
        lfo = 1 + 0.06 * np.sin(2 * np.pi * 0.21 * np.arange(n_pad) / SR + b)
        for k, m in enumerate([notes[0] + 12] + [x + 12 for x in notes[1:]]):
            for dc, pan in ((-7, -0.6), (0, 0.0), (7, 0.6)):
                sig = additive(hz(m), n_pad, 9, 1.6, detune_cents=dc + rng.uniform(-1.5, 1.5),
                               phase=rng.uniform(0, 6.28)) * e * lfo
                place(mix, sig, at, pan, 0.028)

        # sub bass on the root
        n_sub = n_bar + int(0.3 * SR)
        sub = additive(hz(notes[0] - 12), n_sub, 2, 2.0) * env_adsr(n_sub, 0.05, 0.4)
        place(mix, sub, at, 0.0, 0.10 if section else 0.06)

        # plucked arpeggio, 8ths (sparse in the first section)
        for s, step in enumerate(mood["arp"]):
            if section == 0 and s % 2:
                continue
            if section == 2 and s in (3, 7):
                continue
            octave, idx = divmod(deg + step, 7)
            m = tonic + 24 + MAJOR[idx] + 12 * octave
            n_pl = int(1.6 * SR)
            sig = additive(hz(m), n_pl, 7, 1.1, decay=2.6 if a.mood != "warm" else 1.8)
            sig *= env_adsr(n_pl, 0.004, 0.2)
            vel = 0.75 + 0.25 * (s % 4 == 0) + rng.uniform(-0.08, 0.08)
            place(mix, sig, at + int(s * beat / 2 * SR), -0.35 if s % 2 else 0.35, 0.05 * vel)

        # pulse: a felt kick on 1 and 3, a soft shaker on the off-16ths (middle section only, and lighter at the end)
        if mood["pulse"] and section >= 1:
            for k in (0, 2):
                n_k = int(0.28 * SR)
                t = np.arange(n_k) / SR
                f = 50 + 70 * np.exp(-t * 30)
                kick = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 14)
                place(mix, kick, at + int(k * beat * SR), 0.0, 0.10 if section == 1 else 0.06)
            for s in range(16):
                if s % 2 == 0:
                    continue
                n_s = int(0.06 * SR)
                noise = np.diff(rng.standard_normal(n_s + 1)) * np.exp(-np.arange(n_s) / SR * 70)
                place(mix, noise, at + int(s * beat / 4 * SR), 0.25 if s % 4 == 1 else -0.25,
                      (0.012 if s % 4 == 3 else 0.007) * (1.0 if section == 1 else 0.6))

    mix = reverb(mix, 2.2, rng, 0.28)
    # wrap the tail onto the start so the loop is seamless
    out = mix[:total].copy()
    out[:tail] += mix[total:total + tail]
    # gentle high shelf down + DC removal
    out -= out.mean(axis=0)
    peak = np.max(np.abs(out)) + 1e-9
    out *= 10 ** (-3 / 20) / peak
    pcm = (np.clip(out, -1, 1) * 32767).astype(np.int16)
    p = Path(a.out)
    p.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(p), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    print(f"[compose_bed] {p}  {a.mood}, key {a.key}, {bpm:.0f} bpm, {bars} bars, {total / SR:.1f} s (loops seamlessly)")


if __name__ == "__main__":
    main()
