#!/usr/bin/env python3
"""Check a render the way an editor would, before showing it to the user.

  1. length     render length == voice + tail (± 1.5 frames), the canvas size, has audio
  2. sync       audio of render vs the voice cross-correlated at 3 points — the voice must not drift
  3. frames     writes qa/contact_sheet_XX.png (labelled thumbnails) for you to LOOK at: start, middle,
                end, and every board half drawn and finished

Usage:
  python qa_render.py <workdir> <render.mp4> [--voice path/to/voice] [--times 12.5,40]
Exit code 1 if a hard check fails (length / size / audio / sync).
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_json, probe, require_bin, save_json, tc  # noqa: E402


def pcm(path: Path, start: float, dur: float, sr: int = 8000):
    import subprocess

    import numpy as np
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{start:.3f}", "-t", f"{dur:.3f}", "-i", str(path),
                          "-vn", "-ac", "1", "-ar", str(sr), "-f", "s16le", "-"], capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.int16).astype("float32")


def lag_ms(a, b, sr=8000) -> float | None:
    import numpy as np
    n = min(len(a), len(b))
    if n < sr:
        return None
    a, b = a[:n] - a[:n].mean(), b[:n] - b[:n].mean()
    if not a.any() or not b.any():
        return None
    size = 1 << (2 * n - 1).bit_length()
    corr = np.fft.irfft(np.fft.rfft(a, size) * np.conj(np.fft.rfft(b, size)), size)
    corr = np.concatenate((corr[-(n - 1):], corr[:n]))
    return (int(np.argmax(corr)) - (n - 1)) / sr * 1000.0


def grab(cap, t):
    import cv2
    cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000.0)
    ok, frame = cap.read()
    return frame if ok else None


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("workdir")
    ap.add_argument("render")
    ap.add_argument("--voice", help="the voice file (default: metadata.json path)")
    ap.add_argument("--times", default="", help="extra comma-separated seconds to inspect")
    a = ap.parse_args()
    require_bin("ffmpeg")
    wd, render = Path(a.workdir).resolve(), Path(a.render).resolve()
    meta = load_json(wd / "metadata.json")
    rep = load_json(wd / "build_report.json")
    voice = Path(a.voice or meta["path"])
    qa = wd / "qa"
    qa.mkdir(parents=True, exist_ok=True)
    hard, soft = [], []

    r = probe(render)
    fps = rep.get("fps", 30)
    if abs(r["duration"] - rep["duration"]) > 1.5 / fps:
        hard.append(f"length mismatch: render {r['duration']:.3f}s vs expected {rep['duration']:.3f}s")
    if (r["width"], r["height"]) != (rep["width"], rep["height"]):
        hard.append(f"render is {r['width']}x{r['height']}, expected {rep['width']}x{rep['height']}")
    if not r["has_audio"]:
        hard.append("render has NO audio")

    sync = []
    if r["has_audio"]:
        try:
            for frac in (0.1, 0.5, 0.88):
                st = max(0.0, meta["duration"] * frac - 4)
                lg = lag_ms(pcm(voice, st, 8), pcm(render, st, 8))
                if lg is not None:
                    sync.append({"at": tc(st), "lag_ms": round(lg, 1)})
                    if abs(lg) > 1000 / fps * 1.5:
                        hard.append(f"audio drift {lg:.0f} ms at {tc(st)}")
        except ImportError:
            soft.append("numpy missing — audio sync not measured")

    planned = sorted({round(t, 2) for t in [0.6, rep["duration"] / 2, max(0.0, rep["duration"] - 0.3), *rep.get("hero_times", [])]
                      if 0 <= t < rep["duration"]})
    spaced: list[float] = []
    for t in planned:                 # two thumbnails a moment apart show the same thing
        if not spaced or t - spaced[-1] >= 0.5:
            spaced.append(t)
    asked = [float(x) for x in a.times.split(",") if x.strip()]
    times = sorted({*spaced, *(round(t, 2) for t in asked if 0 <= t < rep["duration"])})

    shown = []
    try:
        import cv2
        import numpy as np
        cap = cv2.VideoCapture(str(render))
        tw = 270 if rep["height"] > rep["width"] else 480
        th_h = round(tw * rep["height"] / rep["width"])
        per_row = 6 if rep["height"] > rep["width"] else 4
        thumbs = []
        for t in times:
            fr = grab(cap, t)
            if fr is None:
                soft.append(f"could not read render frame at {tc(t)}")
                continue
            th = cv2.resize(fr, (tw, th_h))
            cv2.rectangle(th, (0, 0), (tw, 30), (0, 0, 0), -1)
            cv2.putText(th, tc(t), (8, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2)
            thumbs.append(th)
            shown.append(t)
        cap.release()
        page = per_row * 3
        for k in range(0, len(thumbs), page):
            batch = thumbs[k:k + page]
            while len(batch) % per_row:
                batch.append(np.zeros_like(thumbs[0]))
            rows = [np.hstack(batch[i:i + per_row]) for i in range(0, len(batch), per_row)]
            out = qa / f"contact_sheet_{k // page + 1:02d}.png"
            cv2.imwrite(str(out), np.vstack(rows))
            print(f"[qa] contact sheet: {out}")
    except ImportError:
        soft.append("opencv-python missing — no contact sheets (pip install opencv-python)")

    report = {"render": str(render), "voice": str(voice), "render_duration": r["duration"],
              "expected_duration": rep["duration"], "sync": sync, "frames": shown,
              "hard_failures": hard, "to_check": soft}
    save_json(qa / "report.json", report)
    for m in hard:
        print(f"[FAIL] {m}")
    for m in soft:
        print(f"[check] {m}")
    print(f"[qa] length {r['duration']:.2f}s vs expected {rep['duration']:.2f}s, sync {sync}, "
          f"{len(shown)} frames -> {qa / 'report.json'}")
    print("[qa] now LOOK at the contact sheet(s): does each drawing read? text off-screen? wrong colours/fonts? "
          "Arabic letters disconnected or reversed?")
    sys.exit(1 if hard else 0)


if __name__ == "__main__":
    main()
