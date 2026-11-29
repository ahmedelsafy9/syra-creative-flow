#!/usr/bin/env python3
"""Prepare a cut video for animation. Run once per video, after transcribe.py.

Does four things in the work dir (<video>_animate/):
  1. metadata.json          duration / size / fps / audio
  2. public/input-video.mp4 re-encoded copy with a keyframe every frame-second, so HyperFrames
                            can seek it without freezing (the original file is never touched)
  3. face.json              where the talent's face is over time (OpenCV, no download needed)
                            + recommended graphics side and panel crop, so graphics never cover the face
  4. cuts.json              jump-cut times found in the cut (ffmpeg scene detection) — used for
                            punch-in zooms that hide jump cuts, YouTube-style

Usage:
  python prepare.py path/to/cut.mp4
  python prepare.py cut.mp4 --cut-threshold 5 --skip-encode
"""
from __future__ import annotations

import argparse
import re
import statistics
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import face_detector, load_config, probe, require_bin, run, save_json, tc, workdir_for  # noqa: E402


def encode(video: Path, out: Path, fps: float) -> None:
    require_bin("ffmpeg")
    out.parent.mkdir(parents=True, exist_ok=True)
    g = max(1, round(fps))
    print(f"[prepare] re-encoding for frame-accurate seeking (GOP={g}) -> {out.name}")
    run(["ffmpeg", "-y", "-v", "error", "-i", str(video),
         "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-g", str(g), "-keyint_min", str(g),
         "-pix_fmt", "yuv420p", "-movflags", "+faststart",
         "-c:a", "aac", "-b:a", "256k", str(out)])


def face_track(video: Path, meta: dict, every: float = 0.5) -> dict:
    try:
        import cv2
    except ImportError:
        print("[prepare] opencv-python not installed — skipping face tracking (pip install opencv-python)")
        return {"available": False}
    detect = face_detector()
    if detect is None:
        print("[prepare] no face-detection backend (need opencv-python 4.x, or the YuNet model) — "
              "set talent_position in config.json instead")
        return {"available": False}
    cap = cv2.VideoCapture(str(video))
    fps = cap.get(cv2.CAP_PROP_FPS) or meta["fps"]
    W, H = meta["width"], meta["height"]
    step = max(1, int(round(fps * every)))
    samples, idx = [], 0
    while True:
        if not cap.grab():
            break
        if idx % step == 0:
            ok, frame = cap.retrieve()
            if not ok:
                break
            found = detect(frame)
            t = round(idx / fps, 2)
            if found:
                x, y, w, h = max(found, key=lambda f: f[2] * f[3])
                samples.append({"t": t, "box": [round(x / W, 4), round(y / H, 4), round(w / W, 4), round(h / H, 4)]})
            else:
                samples.append({"t": t, "box": None})
        idx += 1
    cap.release()

    found = [s["box"] for s in samples if s["box"]]
    if not found:
        print("[prepare] no face detected — graphics placement falls back to 'center talent' assumptions")
        return {"available": True, "coverage": 0.0, "samples": samples}
    cx = statistics.median(b[0] + b[2] / 2 for b in found)
    cy = statistics.median(b[1] + b[3] / 2 for b in found)
    bw = statistics.median(b[2] for b in found)
    bh = statistics.median(b[3] for b in found)
    # head + shoulders "keep-clear" box, generous on purpose
    keep = [max(0, cx - bw * 1.4), max(0, cy - bh * 1.1), min(1, cx + bw * 1.4), min(1, cy + bh * 2.2)]
    side = "right" if cx < 0.45 else "left" if cx > 0.55 else "either"
    summary = {
        "available": True,
        "coverage": round(len(found) / len(samples), 3),
        "face_center": [round(cx, 4), round(cy, 4)],
        "face_size": [round(bw, 4), round(bh, 4)],
        "keep_clear_box": [round(v, 4) for v in keep],  # x0,y0,x1,y1 as fraction of frame
        "talent_side": "left" if cx < 0.45 else "right" if cx > 0.55 else "center",
        "graphics_side_in_full_layout": side,
        "object_position": f"{round(cx * 100, 1)}% {round(min(max(cy * 100, 20), 50), 1)}%",
        "samples": samples,
    }
    print(f"[prepare] face found in {summary['coverage']*100:.0f}% of samples; talent is "
          f"{summary['talent_side']} (center x={cx:.2f}); keep-clear box={summary['keep_clear_box']}")
    return summary


def detect_cuts(video: Path, threshold: float, min_gap: float) -> list[float]:
    require_bin("ffmpeg")
    res = run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(video), "-an",
               "-vf", f"scale=320:-2,scdet=threshold={threshold}", "-f", "null", "-"], check=False)
    times = []
    for m in re.finditer(r"lavfi\.scd\.score:\s*([\d.]+),\s*lavfi\.scd\.time:\s*([\d.]+)", res.stderr):
        t = float(m.group(2))
        if not times or t - times[-1] >= min_gap:
            times.append(round(t, 3))
    return times


def main() -> None:
    cfg = load_config()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video")
    ap.add_argument("--workdir")
    ap.add_argument("--skip-encode", action="store_true")
    ap.add_argument("--cut-threshold", type=float, default=6.0,
                    help="scdet threshold; lower finds subtler jump cuts (default 6)")
    ap.add_argument("--face-every", type=float, default=0.5, help="seconds between face samples")
    a = ap.parse_args()

    video = Path(a.video).resolve()
    wd = Path(a.workdir).resolve() if a.workdir else workdir_for(video)
    wd.mkdir(parents=True, exist_ok=True)
    meta = probe(video)
    save_json(wd / "metadata.json", meta)
    print(f"[prepare] {video.name}: {meta['width']}x{meta['height']} @ {meta['fps']}fps, {tc(meta['duration'])}, "
          f"audio={'yes' if meta['has_audio'] else 'NO'}")
    canvas = cfg["canvas"]
    if meta["width"] * canvas["height"] != meta["height"] * canvas["width"]:
        print(f"[prepare] note: source is not {canvas['width']}x{canvas['height']} aspect — "
              "video will be cover-cropped; check face.json object_position")
    if not meta["has_audio"]:
        print("[prepare] WARNING: the cut has no audio stream.")

    if not a.skip_encode:
        encode(video, wd / "public" / "input-video.mp4", meta["fps"])

    face = face_track(video, meta, a.face_every)
    save_json(wd / "face.json", face)

    cuts = detect_cuts(video, a.cut_threshold, 0.8)
    save_json(wd / "cuts.json", {"threshold": a.cut_threshold, "cuts": cuts})
    print(f"[prepare] {len(cuts)} jump cuts detected" + (f": {', '.join(tc(c) for c in cuts[:12])}"
                                                        + (' …' if len(cuts) > 12 else '') if cuts else ""))
    print(f"[prepare] wrote {wd}")


if __name__ == "__main__":
    main()
