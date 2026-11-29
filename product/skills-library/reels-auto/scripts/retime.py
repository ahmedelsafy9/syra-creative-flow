#!/usr/bin/env python3
"""Re-space the voiceover: add (or shorten) pauses between words, as reel.json → timing asks.

  python retime.py <reel>

reel.json → timing:
  "lead_in": 0.25                      silence before the first word (the generated VO's own lead is trimmed first)
  "tail": 0.0                          extra time after the last word (the closing frame adds its own)
  "pauses": [{"after_word": 7, "sec": 0.6}, {"after_word": 19, "sec": -0.2}]
      + adds that much silence after word 7; − shortens an existing gap (never below 0.06 s)

The cut is made at the quietest point between the two words, with short fades, so no syllable is
clipped. Writes vo/retimed.wav and transcript.retimed.json (every word at its new time; indices are
unchanged, so beats keep pointing at the same words). Run it again after every timing change.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_json, save_json, tc  # noqa: E402
from reellib import load_reel  # noqa: E402

SR = 48000


def read_wav(p: Path):
    import numpy as np
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(p), "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()


def write_wav(p: Path, x) -> None:
    import numpy as np
    pcm = (np.clip(x, -1, 1) * 32767).astype("<i2").tobytes()
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "s16le", "-ar", str(SR), "-ac", "2", "-i", "-",
                    str(p)], input=pcm, check=True)


def quietest(x, a: float, b: float) -> float:
    """Time of the quietest 10 ms window in [a, b]."""
    import numpy as np
    i0, i1 = int(a * SR), int(b * SR)
    if i1 - i0 < 480:
        return (a + b) / 2
    m = np.abs(x[i0:i1]).mean(axis=1)
    w = 480
    k = np.convolve(m, np.ones(w) / w, mode="valid")
    return (i0 + int(np.argmin(k)) + w // 2) / SR


def main() -> None:
    import numpy as np
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    wd = Path(sys.argv[1]).resolve()
    reel = load_reel(wd)
    words = load_json(wd / "transcript.json")
    x = read_wav(wd / "vo" / "original.wav")
    tm = reel.get("timing") or {}
    fade = int(0.008 * SR)

    # trim the VO's own leading silence to ~0.05 s, then add lead_in
    first = words[0]["start"] if words else 0.0
    head_cut = max(0.0, first - 0.05)
    edits = {}  # cut time (original) -> seconds (+ insert / − remove)
    for p in tm.get("pauses", []):
        i, sec = int(p["after_word"]), float(p["sec"])
        if not (0 <= i < len(words) - 1):
            sys.exit(f"[error] pause after_word {i}: needs a word that has a next word (0–{len(words) - 2})")
        a, b = words[i]["end"], words[i + 1]["start"]
        if b < a:
            a, b = b, a
        t = quietest(x, max(a - 0.03, 0), b + 0.03) if b - a > 0.02 else (a + b) / 2
        if sec < 0:
            gap = b - a
            sec = -min(-sec, max(0.0, gap - 0.06))
        edits[round(t, 4)] = edits.get(round(t, 4), 0) + sec

    pieces, cursor, shift_points = [], int(head_cut * SR), []
    out_t = float(tm.get("lead_in", 0.25))
    pieces.append(np.zeros((int(out_t * SR), 2), dtype=np.float32))
    total_shift = out_t - head_cut
    shift_points.append((head_cut, total_shift))
    for t in sorted(edits):
        sec = edits[t]
        ci = int(t * SR)
        if sec >= 0:
            seg = x[cursor:ci].copy()
            if len(seg) > fade:
                seg[-fade:] *= np.linspace(1, 0, fade)[:, None]
            pieces += [seg, np.zeros((int(sec * SR), 2), dtype=np.float32)]
            cursor = ci
            nxt = x[cursor:cursor + fade]
            # fade-in is applied when the next piece is appended
        else:
            rm = int(-sec * SR)
            seg = x[cursor:ci - rm // 2].copy()
            if len(seg) > fade:
                seg[-fade:] *= np.linspace(1, 0, fade)[:, None]
            pieces.append(seg)
            cursor = ci + (rm - rm // 2)
        total_shift += sec
        shift_points.append((t, total_shift))
        nxt = x[cursor:cursor + fade]
        if len(nxt) == fade:
            x[cursor:cursor + fade] = nxt * np.linspace(0, 1, fade)[:, None]
    pieces.append(x[cursor:])
    y = np.concatenate(pieces)
    tail = float(tm.get("tail", 0) or 0)
    if tail > 0:
        y = np.concatenate([y, np.zeros((int(tail * SR), 2), dtype=np.float32)])
    write_wav(wd / "vo" / "retimed.wav", y)

    def shift(t):
        s = 0.0
        for at, sh in shift_points:
            if t >= at - 1e-6:
                s = sh
        return s

    new = []
    for w in words:
        sh = shift(w["start"])
        new.append(dict(w, start=round(w["start"] + sh, 3), end=round(w["end"] + sh, 3)))
    save_json(wd / "transcript.retimed.json", new)
    dur = len(y) / SR
    save_json(wd / "timeline.json", {"vo_duration": round(dur, 3), "original_duration": round(len(x) / SR, 3),
                                     "lead_in": out_t, "edits": [{"at_original": t, "sec": s} for t, s in sorted(edits.items())]})
    print(f"[retime] VO {len(x) / SR:.2f}s -> {dur:.2f}s ({len(edits)} pause edits, lead-in {out_t:.2f}s). "
          f"First word at {tc(new[0]['start']) if new else '-'}; wrote vo/retimed.wav + transcript.retimed.json")
    if new and new[0]["start"] > 1.0:
        print("[retime] note: the first word comes after 1 s — reels lose people fast; is the silence earning it?")


if __name__ == "__main__":
    main()
