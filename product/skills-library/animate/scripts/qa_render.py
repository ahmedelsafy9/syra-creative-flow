#!/usr/bin/env python3
"""Check a render the way an editor would, before showing it to the user.

  1. length     render length == cut length (± 1.5 frames), 1920x1080, has audio
  2. sync       audio of render vs cut cross-correlated at 3 points — voice must not drift
  3. face       at every card's hero moment + start/middle/end: if the talent's face is visible in
                the cut but not found in the render, the frame is flagged (covered / cropped out)
  4. frames     writes qa/contact_sheet_XX.png (labelled thumbnails) for you to LOOK at,
                plus full-size frames in qa/frames/ for anything flagged

Usage:
  python qa_render.py <workdir> <render.mp4> [--cut path/to/cut.mp4] [--times 12.5,40]
Exit code 1 if a hard check fails (length / audio / sync).
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import face_detector, load_json, probe, require_bin, save_json, tc  # noqa: E402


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
    ap.add_argument("--cut", help="the cut video (default: metadata.json path)")
    ap.add_argument("--times", default="", help="extra comma-separated seconds to inspect")
    a = ap.parse_args()
    require_bin("ffmpeg")
    wd, render = Path(a.workdir).resolve(), Path(a.render).resolve()
    meta = load_json(wd / "metadata.json")
    cut = Path(a.cut or meta["path"])
    qa = wd / "qa"
    (qa / "frames").mkdir(parents=True, exist_ok=True)
    hard, soft = [], []

    r = probe(render)
    fps = meta["fps"] or 30
    if abs(r["duration"] - meta["duration"]) > 1.5 / fps:
        hard.append(f"length mismatch: render {r['duration']:.3f}s vs cut {meta['duration']:.3f}s")
    if (r["width"], r["height"]) != (1920, 1080):
        hard.append(f"render is {r['width']}x{r['height']}, expected 1920x1080")
    if not r["has_audio"]:
        hard.append("render has NO audio")

    sync = []
    if r["has_audio"] and meta.get("has_audio"):
        try:
            for frac in (0.1, 0.5, 0.88):
                st = max(0.0, meta["duration"] * frac - 4)
                lg = lag_ms(pcm(cut, st, 8), pcm(render, st, 8))
                if lg is not None:
                    sync.append({"at": tc(st), "lag_ms": round(lg, 1)})
                    if abs(lg) > 1000 / fps * 1.5:
                        hard.append(f"audio drift {lg:.0f} ms at {tc(st)}")
        except ImportError:
            soft.append("numpy missing — audio sync not measured")

    times = [0.6, meta["duration"] / 2, max(0.0, meta["duration"] - 0.6)]
    br = wd / "build_report.json"
    if br.exists():
        times += load_json(br).get("hero_times", [])
    times += [float(x) for x in a.times.split(",") if x.strip()]
    times = sorted({round(t, 2) for t in times if 0 <= t < meta["duration"]})

    checks = []
    try:
        import cv2
        import numpy as np
        detect = face_detector()
        if detect is None:
            soft.append("no face-detection backend — face-cover check skipped, check the contact sheet by eye")
        cr, cc = cv2.VideoCapture(str(render)), cv2.VideoCapture(str(cut))
        thumbs = []
        for t in times:
            fr, fc = grab(cr, t), grab(cc, t)
            if fr is None:
                soft.append(f"could not read render frame at {tc(t)}")
                continue
            status = "ok"
            if detect and fc is not None and detect(fc) and not detect(fr):
                status = "FACE?"
                soft.append(f"{tc(t)}: face visible in the cut but not found in the render — covered or "
                            f"cropped? look at qa/frames/{t:08.2f}.png")
                cv2.imwrite(str(qa / "frames" / f"{t:08.2f}.png"), fr)
            checks.append({"t": t, "status": status})
            th = cv2.resize(fr, (480, 270))
            color = (0, 0, 255) if status != "ok" else (255, 255, 255)
            cv2.rectangle(th, (0, 0), (480, 30), (0, 0, 0), -1)
            cv2.putText(th, f"{tc(t)}  {status}", (8, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.6, color, 2)
            thumbs.append(th)
        cr.release()
        cc.release()
        for k in range(0, len(thumbs), 16):
            batch = thumbs[k:k + 16]
            while len(batch) % 4:
                batch.append(np.zeros_like(thumbs[0]))
            rows = [np.hstack(batch[i:i + 4]) for i in range(0, len(batch), 4)]
            out = qa / f"contact_sheet_{k // 16 + 1:02d}.png"
            cv2.imwrite(str(out), np.vstack(rows))
            print(f"[qa] contact sheet: {out}")
    except ImportError:
        soft.append("opencv-python missing — no frame checks (pip install opencv-python)")

    report = {"render": str(render), "cut": str(cut), "render_duration": r["duration"],
              "cut_duration": meta["duration"], "sync": sync, "frames": checks,
              "hard_failures": hard, "to_check": soft}
    save_json(qa / "report.json", report)
    for m in hard:
        print(f"[FAIL] {m}")
    for m in soft:
        print(f"[check] {m}")
    print(f"[qa] length {r['duration']:.2f}s vs cut {meta['duration']:.2f}s, sync {sync}, "
          f"{len(checks)} frames checked -> {qa / 'report.json'}")
    print("[qa] now LOOK at the contact sheet(s): text off-screen? graphic on the face? wrong colours/fonts? "
          "Arabic letters disconnected or reversed?")
    sys.exit(1 if hard else 0)


if __name__ == "__main__":
    main()
