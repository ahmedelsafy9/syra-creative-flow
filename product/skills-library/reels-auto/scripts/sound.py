#!/usr/bin/env python3
"""The reel's sound: VO + bed + effects + the brand signature, mixed to the platform loudness.

  python sound.py <reel> [--no-bed]

Everything is free and local. reel.json → sound:
  "bed": {"root": "D", "scale": "aeolian", "tension": 0.3, "brightness": 0.35, "motion": 0.2,
          "level_db": -10, "swells": [[t0, t1]], "seed": 7}
      a generated ambient bed: slow, sparse, made to sit under a voice. root/scale set the colour,
      tension (0–1) the unease, brightness (0–1) the air, motion (0–1) how much it moves. Different
      settings (and a different seed) give a different bed; every reel can have its own.
  "file": "sound/bed.mp3"      your own licensed track instead of the generated bed (looped/trimmed, faded)
  "events": [{"word": 40, "sfx": "click"}, {"at": 12.3, "sfx": "room", "dur": 3}, {"at": 20, "file": "sound/x.wav"}]
      built-in: click, key, tick, thud, room. Or any file (e.g. CC0 sounds from freesound.py)
      "gain_db" (default per sound) and "offset" (s, for "word") are optional
  "silence": [[t0, t1]]        windows where the bed drops out entirely (a held breath)

The bed ducks under the voice (brand.json → sound.duck_db) and leaves before the closing frame, where the
brand signature plays. Writes public/audio/mix.wav (loudness-normalised to brand.json → sound.loudness_lufs)
and sound/stems/*.wav for checking.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_brand, require_bin, save_json  # noqa: E402
from reellib import load_reel, load_words, timeline  # noqa: E402

SR = 48000
NOTES = {"C": 0, "C#": 1, "Db": 1, "D": 2, "D#": 3, "Eb": 3, "E": 4, "F": 5, "F#": 6, "Gb": 6, "G": 7,
         "G#": 8, "Ab": 8, "A": 9, "A#": 10, "Bb": 10, "B": 11}
SCALES = {"aeolian": [0, 2, 3, 5, 7, 8, 10], "dorian": [0, 2, 3, 5, 7, 9, 10], "phrygian": [0, 1, 3, 5, 7, 8, 10],
          "ionian": [0, 2, 4, 5, 7, 9, 11], "lydian": [0, 2, 4, 6, 7, 9, 11], "mixolydian": [0, 2, 4, 5, 7, 9, 10]}


# ---------------------------------------------------------------- dsp
def np_():
    import numpy as np
    return np


def tvec(d: float):
    return np_().arange(int(d * SR)) / SR


def spectral(x, fn):
    np = np_()
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(X * fn(f), len(x))


def lowpass(x, fc):
    return spectral(x, lambda f: 1 / np_().sqrt(1 + (f / fc) ** 4))


def highpass(x, fc):
    return spectral(x, lambda f: 1 / np_().sqrt(1 + (fc / np_().maximum(f, 1e-3)) ** 4))


def fft_convolve(x, h):
    """Linear convolution of a 1-D signal with a 1-D kernel, cut to len(x)."""
    np = np_()
    n = len(x) + len(h) - 1
    size = 1 << (n - 1).bit_length()
    return np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(h, size), size)[: len(x)]


def room_ir(seconds: float = 4.0, rt60: float = 3.6, seed: int = 11):
    """A synthetic stereo hall: decorrelated noise with a short pre-delay, the highs dying faster than the lows."""
    np = np_()
    rng = np.random.default_rng(seed)
    n = int(seconds * SR)
    t = np.arange(n) / SR
    ir = np.zeros((n, 2))
    for ch in range(2):
        noise = rng.standard_normal(n)
        lo = lowpass(noise, 900)
        hi = noise - lo
        ir[:, ch] = lo * np.exp(-6.9 * t / rt60) + 0.5 * hi * np.exp(-6.9 * t / (rt60 * 0.35))
    pre = int(0.024 * SR)
    ir = np.vstack([np.zeros((pre, 2)), ir])[:n]
    ramp = int(0.01 * SR)
    ir[pre:pre + ramp] *= np.linspace(0, 1, ramp)[:, None]
    return ir / np.sqrt((ir ** 2).sum(axis=0, keepdims=True))


def reverb(x, mix=0.35, rt60=3.6, seed=11):
    """Stereo convolution reverb. x: mono (n,) or stereo (n,2) -> stereo (n,2), wet level matched to dry."""
    np = np_()
    st = x if x.ndim == 2 else np.stack([x, x], axis=1)
    ir = room_ir(min(5.0, rt60 * 1.2), rt60, seed)
    wet = np.stack([fft_convolve(st[:, ch], ir[:, ch]) for ch in range(2)], axis=1)
    dry_rms = np.sqrt(np.mean(st ** 2)) + 1e-12
    wet *= dry_rms / (np.sqrt(np.mean(wet ** 2)) + 1e-12)
    return st * (1 - mix) + wet * mix


def db(v: float) -> float:
    return 10 ** (v / 20)


# ---------------------------------------------------------------- bed
def _voices(f: float, n: int, rng, cents=(-7.0, 0.0, 7.0)):
    """One sustained note as a warm stereo stack: detuned saw + sine voices, spread left/right."""
    np = np_()
    t = np.arange(n) / SR
    out = np.zeros((n, 2))
    for k, c in enumerate(cents):
        fk = f * 2 ** (c / 1200)
        ph = rng.random()
        saw = 2 * ((fk * t + ph) % 1.0) - 1
        sine = np.sin(2 * np.pi * (fk * t + ph))
        v = 0.45 * saw + 0.55 * sine
        pan = (k - (len(cents) - 1) / 2) * 0.7
        out[:, 0] += v * np.cos((pan + 1) * np.pi / 4)
        out[:, 1] += v * np.sin((pan + 1) * np.pi / 4)
    return out / len(cents)


def bed(duration: float, p: dict, seed: int):
    """A slow, sparse pad that sits under a voice: voice-led chords from the reel's scale, swelling in and out,
    in a convolution hall. Stereo (n, 2), peak 1."""
    np = np_()
    rng = np.random.default_rng(seed)
    root = NOTES.get(str(p.get("root", "D")), 2)
    scale = SCALES.get(str(p.get("scale", "aeolian")), SCALES["aeolian"])
    tension = float(p.get("tension", 0.3))
    bright = float(p.get("brightness", 0.35))
    motion = float(p.get("motion", 0.2))
    n = int(duration * SR)
    t = np.arange(n) / SR
    midi_root = 48 + root

    def hz(m):
        return 440.0 * 2 ** ((m - 69) / 12)

    walk = [0] + [int(x) for x in rng.choice([5, 3, 6, 4], size=8)]
    change = 9.0 - 3.0 * motion
    overlap = 3.5
    prev = []
    pad = np.zeros((n, 2))
    bass = np.zeros(n)
    for ci, deg in enumerate(walk):
        t0 = ci * change
        if t0 >= duration:
            break
        t1 = min(duration, t0 + change + overlap)
        i0, i1 = int(t0 * SR), int(t1 * SR)
        seg = i1 - i0
        tt = np.arange(seg) / SR
        att, rel = 2.8, 3.2
        env = (np.minimum(1, tt / att) * np.clip((t1 - t0 - tt) / rel, 0, 1)) ** 1.5
        triad = [scale[(deg + k) % 7] + 12 * ((deg + k) // 7) for k in (0, 2, 4)]
        if tension < 0.5:
            triad.append(scale[(deg + 1) % 7] + 12 * ((deg + 1) // 7) + 12)  # an added ninth: open, unresolved
        notes = []
        for s_ in triad:
            m = midi_root + 12 + s_
            centre = (sum(prev) / len(prev)) if prev else 62
            while m - centre > 6:
                m -= 12
            while centre - m > 6:
                m += 12
            notes.append(m)
        prev = notes
        for m in notes:
            pad[i0:i1] += _voices(hz(m), seg, rng) * env[:, None] * 0.5
        # a soft octave above the top note: the part of the bed a phone speaker can actually play
        pad[i0:i1] += _voices(hz(max(notes) + 12), seg, rng, cents=(-4.0, 4.0)) * env[:, None] * 0.22
        b_m = midi_root - 12 + scale[deg % 7]
        bass[i0:i1] += np.sin(2 * np.pi * hz(b_m) * tt) * env * 0.18
    cutoff = 380 + 1700 * bright
    pad = np.stack([lowpass(pad[:, ch], cutoff) for ch in range(2)], axis=1)
    if tension > 0.4:  # a thin, high unease: the tonic's minor second, far away
        f = hz(midi_root + 25)
        drone = np.sin(2 * np.pi * f * t) * (0.5 + 0.5 * np.sin(2 * np.pi * 0.07 * t)) * 0.05 * tension
        pad += np.stack([drone * 0.8, drone], axis=1)
    air = np.stack([highpass(lowpass(rng.standard_normal(n), 7000), 3000) for _ in range(2)], axis=1) * (0.004 + 0.01 * bright)
    x = pad + bass[:, None] + air
    x = reverb(x, mix=0.45, rt60=4.2, seed=seed % 97)
    # phones and laptop speakers play almost nothing under ~110 Hz: keep the bed where it can be heard
    x = np.stack([highpass(x[:, ch], 110) for ch in range(2)], axis=1)
    x /= max(1e-9, np.abs(x).max())
    fade = np.minimum(1, t / 2.5)
    return x * fade[:, None]


# ---------------------------------------------------------------- effects
def sfx(name: str, dur: float, rng):
    np = np_()
    if name == "click":
        tt = tvec(0.06)
        x = highpass(rng.standard_normal(len(tt)), 1800) * np.exp(-tt / 0.004) + 0.4 * np.sin(2 * np.pi * 2400 * tt) * np.exp(-tt / 0.006)
        return x, -16
    if name == "key":
        tt = tvec(0.08)
        x = lowpass(highpass(rng.standard_normal(len(tt)), 700), 6000) * np.exp(-tt / 0.012)
        return x, -20
    if name == "tick":
        tt = tvec(0.05)
        return np.sin(2 * np.pi * 3200 * tt) * np.exp(-tt / 0.007), -22
    if name == "thud":
        tt = tvec(0.9)
        f = 45 + 70 * np.exp(-tt / 0.06)
        return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt / 0.35), -14
    if name == "room":
        tt = tvec(max(0.5, dur))
        x = lowpass(rng.standard_normal(len(tt)), 900) + 0.3 * lowpass(highpass(rng.standard_normal(len(tt)), 2000), 6000)
        e = np.minimum(1, tt / 0.4) * np.minimum(1, (tt[-1] - tt) / 0.4)
        return x * e / max(1e-9, np.abs(x).max()), -34
    raise ValueError(f"unknown sfx '{name}' (built-in: click, key, tick, thud, room)")


def signature(sig: dict):
    """The brand's sound mark: two soft mallet notes (inharmonic partials, a felt attack) in a long hall. Stereo."""
    np = np_()
    L = float(sig["length_s"])
    out = np.zeros(int((L + 3.0) * SR))
    partials = ((1.0, 1.0, 1.0), (2.0, 0.42, 0.55), (3.01, 0.2, 0.33), (4.17, 0.1, 0.22), (5.43, 0.05, 0.15))
    for k, f in enumerate(sig["notes_hz"]):
        tt = np.arange(int(L * SR)) / SR
        v = np.zeros_like(tt)
        for ratio, amp, dec in partials:
            v += amp * np.sin(2 * np.pi * f * ratio * tt) * np.exp(-tt / (dec * L))
        v *= np.minimum(1, tt / 0.012)
        v += sig.get("shimmer", 0.3) * 0.15 * np.sin(2 * np.pi * f * 2.0 * 1.003 * tt) * np.exp(-tt / (0.6 * L))
        i = int(k * sig["gap_s"] * SR)
        out[i:i + len(tt)] += v * (0.85 if k else 1.0)
    out = lowpass(out, 5000)
    st = reverb(out, mix=0.5, rt60=3.4, seed=5)
    return st / max(1e-9, np.abs(st).max())


# ---------------------------------------------------------------- io
def read(p: Path):
    np = np_()
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(p), "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).astype(np.float64)


def write(p: Path, x) -> None:
    np = np_()
    p.parent.mkdir(parents=True, exist_ok=True)
    st = x if x.ndim == 2 else np.stack([x, x], axis=1)
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-",
                    "-c:a", "pcm_s16le", str(p)], input=st.astype("<f4").tobytes(), check=True)


def place(track, x, t: float, gain: float):
    i = int(max(0.0, t) * SR)
    if i >= len(track):
        return
    x = x[: len(track) - i]
    track[i:i + len(x)] += x * gain


def envelope(x, win=0.05):
    np = np_()
    n = int(win * SR)
    e = np.sqrt(np.convolve(x ** 2, np.ones(n) / n, mode="same"))
    return e


def smooth(g, attack=0.03, release=0.45):
    """One-pole attack/release on a control signal, decimated for speed."""
    np = np_()
    step = 240  # 5 ms
    c = g[::step].copy()
    a_up, a_dn = np.exp(-step / (attack * SR)), np.exp(-step / (release * SR))
    y, s = np.empty_like(c), c[0]
    for i, v in enumerate(c):
        a = a_up if v > s else a_dn
        s = a * s + (1 - a) * v
        y[i] = s
    return np.repeat(y, step)[: len(g)]


def loudnorm(src: Path, dst: Path, lufs: float, tp: float) -> dict:
    r = subprocess.run(["ffmpeg", "-v", "info", "-i", str(src), "-af", f"loudnorm=I={lufs}:TP={tp}:LRA=11:print_format=json",
                        "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    m = json.loads(re.findall(r"\{[^{}]*\"input_i\"[^{}]*\}", r.stderr)[-1])
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(src), "-af",
                    f"loudnorm=I={lufs}:TP={tp}:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:"
                    f"measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true",
                    "-ar", str(SR), "-c:a", "pcm_s16le", str(dst)], check=True)
    return m


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("workdir")
    ap.add_argument("--no-bed", action="store_true")
    a = ap.parse_args()
    require_bin("ffmpeg")
    np = np_()
    wd = Path(a.workdir).resolve()
    reel = load_reel(wd)
    brand = load_brand(reel.get("brand"))
    words, retimed = load_words(wd)
    tl = timeline(wd, reel, words)
    if tl["errors"]:
        sys.exit("[error] " + "\n[error] ".join(tl["errors"]))
    D = tl["duration"]
    n = int(D * SR)
    snd = reel.get("sound") or {}
    sb = brand["sound"]
    rng = np.random.default_rng(int((snd.get("bed") or {}).get("seed", sum(map(ord, wd.name)))))

    vo_p = wd / "vo" / ("retimed.wav" if retimed else "original.wav")
    vo = np.zeros(n)
    v = read(vo_p)[:n]
    vo[: len(v)] = v
    speech_rms = float(np.sqrt(np.mean(v[np.abs(v) > 0.02] ** 2))) if np.any(np.abs(v) > 0.02) else 0.1

    def when(ev):
        if ev.get("at") is not None:
            return float(ev["at"])
        i = int(ev.get("word", -1))
        if not 0 <= i < len(words):
            raise SystemExit(f"[error] sound event word {i} is not in the transcript")
        return words[i]["start"] + float(ev.get("offset", 0))

    # bed
    bedtrack = np.zeros((n, 2))
    cs = tl["closing"]["start"]
    if not a.no_bed:
        if snd.get("file"):
            b = read((wd / snd["file"]).resolve())
            reps = int(np.ceil(n / max(1, len(b))))
            b = np.tile(b, reps)[:n]
            b /= max(1e-9, np.abs(b).max())
            b = np.stack([b, b], axis=1)
        else:
            b = bed(D, snd.get("bed") or sb["default_bed"], int(rng.integers(1 << 30)))
        level = db(float((snd.get("bed") or {}).get("level_db", -10)))
        # scale by average loudness, not peak: a soft reverberant bed has a low RMS for its peak
        active = b[np.abs(b).max(axis=1 if b.ndim == 2 else 0) > 1e-4] if b.ndim == 2 else b
        b = b / max(1e-9, float(np.sqrt(np.mean(active ** 2))))
        tt = np.arange(n) / SR
        g = np.ones(n)
        for s0, s1 in (snd.get("bed") or {}).get("swells", []):
            g *= 1 + 0.9 * np.clip(np.minimum((tt - s0) / max(0.1, (s1 - s0) / 2), (s1 - tt) / max(0.1, (s1 - s0) / 2)), 0, 1)
        for s0, s1 in snd.get("silence", []):
            g *= np.clip(np.maximum((s0 - tt) / 0.35, (tt - s1) / 0.35), 0, 1)
        g *= np.clip((cs + 0.3 - tt) / 0.9, 0, 1)  # the bed leaves before the closing frame
        # duck under the voice
        env = envelope(vo)
        speaking = np.clip(env / max(1e-6, speech_rms * 0.35), 0, 1)
        # between lines the bed sits at level_db under the voice; while speaking it drops to duck_db under
        duck = db(-(sb["duck_db"] - abs(float((snd.get("bed") or {}).get("level_db", -10)))))
        g *= 1 - smooth(speaking) * (1 - duck)
        bedtrack = b * (g * level * speech_rms)[:, None]

    fx = np.zeros(n)
    for ev in snd.get("events", []):
        t = when(ev)
        if ev.get("file"):
            x = read((wd / ev["file"]).resolve())
            x /= max(1e-9, np.abs(x).max())
            g0 = -14
        else:
            x, g0 = sfx(ev.get("sfx", ""), float(ev.get("dur", 1.0)), rng)
            x = x / max(1e-9, np.abs(x).max())
        place(fx, x, t, db(float(ev.get("gain_db", g0))) * speech_rms * 3)

    sigtrack = np.zeros((n, 2))
    sg = brand["signature"]
    sig_at = (tl["closing"].get("image_at") if tl["closing"].get("image_at") is not None else cs) + 0.05  # with the brand mark when it shows
    if sg.get("enabled", True):  # a brand sound mark is the company's decision: brand.json → signature.enabled
        place(sigtrack, signature(sg), sig_at, db(sg["gain_db"]) * speech_rms * 6)
    vo2, fx2 = np.stack([vo, vo], axis=1), np.stack([fx, fx], axis=1)

    stems = wd / "sound" / "stems"
    for name, x in (("vo", vo2), ("bed", bedtrack), ("fx", fx2), ("signature", sigtrack)):
        write(stems / f"{name}.wav", x)
    mix = vo2 + bedtrack + fx2 + sigtrack
    peak = np.abs(mix).max()
    if peak > 0.98:
        mix *= 0.98 / peak
    pre = stems / "_premaster.wav"
    write(pre, mix)
    out = wd / "public" / "audio" / "mix.wav"
    out.parent.mkdir(parents=True, exist_ok=True)
    m = loudnorm(pre, out, sb["loudness_lufs"], sb["true_peak_db"])
    pre.unlink(missing_ok=True)
    save_json(wd / "sound" / "mix.json", {"duration": D, "measured_input": m, "bed": "file" if snd.get("file") else
                                          ("off" if a.no_bed else snd.get("bed") or sb["default_bed"]),
                                          "events": len(snd.get("events", [])), "signature_at": round(sig_at, 3)})
    print(f"[sound] {D:.2f}s mix -> public/audio/mix.wav ({sb['loudness_lufs']} LUFS); stems in sound/stems/. "
          + (f"Signature at {sig_at:.2f}s. " if sg.get("enabled", True) else "No signature (off in brand.json). ") + "LISTEN to it before building.")


if __name__ == "__main__":
    main()
