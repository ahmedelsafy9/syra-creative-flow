#!/usr/bin/env python3
"""Take the human's generated clips into the reel: check, conform, grade, choose the window.

  python ingest.py <reel> [--only s01,s03] [--no-grade]

For every AI shot in reel.json it looks for inserts/<shot id>.(mp4|mov|webm|mkv) and writes:
  public/inserts/<id>.mp4   1080x1920, 30 fps, no audio, a keyframe every 15 frames, BT.709,
                            with the brand's house grade (brand.json → grade, set by reel.json → light)
  inserts/<id>.json         duration, the chosen in-point, sharpness per 0.25 s
  inserts/<id>-sheet.png    the first / middle / last frame of the window that will be used — LOOK at it

The in-point: shot.in from reel.json if you set it, else the steadiest sharp stretch after the
model's first 0.3 s (generated clips often settle in).
"""
from __future__ import annotations

import argparse
import math
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_brand, load_config, probe, require_bin, save_json  # noqa: E402
from reellib import load_reel, load_words, timeline  # noqa: E402

EXTS = (".mp4", ".mov", ".webm", ".mkv", ".m4v")


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def grade_filter(brand: dict, light: float) -> str:
    g = brand["grade"]
    d, b = g["dark"], g["bright"]
    k = {key: lerp(d[key], b[key], light) for key in d}
    cool = g.get("cool_highlights", 0.0)
    floor = g.get("black_floor", 0.0)
    return (f"eq=contrast={k['contrast']:.3f}:brightness={k['brightness']:.3f}:saturation={k['saturation']:.3f}:gamma={k['gamma']:.3f},"
            f"colorbalance=rh={-cool / 2:.3f}:bh={cool:.3f}:bm={cool / 2:.3f},"
            f"curves=all='0/0 {floor:.3f}/0 1/1',"
            f"vignette=angle={k['vignette'] * 0.9:.3f},"
            f"noise=alls={int(g.get('grain', 0))}:allf=t+u")


def sharpness(path: Path, fps: float = 4.0) -> list[float]:
    import numpy as np
    w, h = 270, 480
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-vf", f"fps={fps},scale={w}:{h},format=gray",
                          "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
    frames = np.frombuffer(raw, dtype=np.uint8).reshape(-1, h, w).astype(np.float32)
    out = []
    for f in frames:
        out.append(float(np.abs(np.diff(f, axis=0)).mean() + np.abs(np.diff(f, axis=1)).mean()))
    return out


def pick_in(sharp: list[float], fps: float, need: float, dur: float) -> float:
    if dur - need <= 0.3:
        return max(0.0, dur - need)
    n = max(1, int(round(need * fps)))
    best, best_t = -1.0, 0.3
    for i in range(int(math.ceil(0.3 * fps)), max(int(0.3 * fps) + 1, len(sharp) - n + 1)):
        win = sharp[i:i + n]
        if len(win) < n:
            break
        score = sum(win) / n - 0.5 * (max(win) - min(win))  # sharp and steady
        if score > best:
            best, best_t = score, i / fps
    return round(min(best_t, dur - need), 3)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("workdir")
    ap.add_argument("--only", default="")
    ap.add_argument("--no-grade", action="store_true")
    a = ap.parse_args()
    require_bin("ffmpeg")
    wd = Path(a.workdir).resolve()
    cfg = load_config()
    reel = load_reel(wd)
    brand = load_brand(reel.get("brand"))
    words, _ = load_words(wd)
    tl = timeline(wd, reel, words)
    W, H, FPS = cfg["canvas"]["width"], cfg["canvas"]["height"], cfg["canvas"]["fps"]
    light = max(0.0, min(1.0, float(reel.get("light", 0.5))))
    only = {x.strip() for x in a.only.split(",") if x.strip()}

    need: dict = {}
    spec: dict = {}
    for b in tl["beats"]:
        if b.get("medium") != "ai":
            continue
        sh = b.get("shot") or {}
        sid = str(sh.get("id") or b["id"])
        need[sid] = max(need.get(sid, 0), (b["end"] - b["start"]) * float(sh.get("speed", 1.0) or 1.0))
        spec[sid] = sh
    (wd / "public" / "inserts").mkdir(parents=True, exist_ok=True)
    missing, done = [], 0
    for sid, n in need.items():
        if only and sid not in only:
            continue
        src = next((wd / "inserts" / f"{sid}{e}" for e in EXTS if (wd / "inserts" / f"{sid}{e}").exists()), None)
        if not src:
            missing.append(sid)
            continue
        info = probe(src)
        notes = []
        if info["width"] and abs(info["width"] / info["height"] - 9 / 16) > 0.02:
            notes.append(f"not 9:16 ({info['width']}x{info['height']}) — centre-cropped to fill the frame; check the sheet")
        if info["height"] < 1280:
            notes.append(f"only {info['height']} px tall — will look soft at 1920; regenerate at higher resolution if possible")
        if info["duration"] + 0.05 < spec[sid].get("length", 0):
            notes.append(f"{info['duration']:.2f}s but the brief asked for {spec[sid].get('length')}s")
        out = wd / "public" / "inserts" / f"{sid}.mp4"
        vf = f"scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},fps={FPS}"
        if not a.no_grade:
            vf += "," + grade_filter(brand, light)
        vf += ",format=yuv420p"
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(src), "-an", "-vf", vf, "-c:v", "libx264", "-crf", "16",
                        "-preset", "medium", "-g", "15", "-keyint_min", "15", "-sc_threshold", "0",
                        "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", "tv",
                        "-movflags", "+faststart", str(out)], check=True)
        dur = probe(out)["duration"]
        sharp = sharpness(out)
        cin = float(spec[sid]["in"]) if spec[sid].get("in") is not None else pick_in(sharp, 4.0, n, dur)
        if cin + n > dur + 0.05:
            notes.append(f"the edit needs {n:.2f}s from {cin:.2f}s but the clip is {dur:.2f}s — it will hold its last frame")
        sheet = wd / "inserts" / f"{sid}-sheet.png"
        times = [cin + 0.05, cin + n / 2, max(cin, min(dur, cin + n) - 0.1)]
        parts = []
        for i, t in enumerate(times):
            p = wd / "inserts" / f"_{sid}_{i}.png"
            subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", f"{t:.3f}", "-i", str(out), "-frames:v", "1",
                            "-vf", "scale=360:640", str(p)], check=True)
            parts.append(p)
        subprocess.run(["ffmpeg", "-y", "-v", "error", *sum((["-i", str(p)] for p in parts), []),
                        "-filter_complex", "hstack=inputs=3", str(sheet)], check=True)
        for p in parts:
            p.unlink(missing_ok=True)
        save_json(wd / "inserts" / f"{sid}.json", {"source": src.name, "duration": round(dur, 3), "in": cin,
                                                   "needed": round(n, 3), "light": light, "graded": not a.no_grade,
                                                   "sharpness_4fps": [round(x, 2) for x in sharp], "notes": notes})
        done += 1
        print(f"[ingest] {sid}: {dur:.2f}s, using {cin:.2f}–{cin + n:.2f}s -> public/inserts/{sid}.mp4  (sheet: {sheet.name})")
        for m in notes:
            print(f"[check]  {sid}: {m}")
    if missing:
        print(f"[ingest] still missing: {', '.join(missing)} (expected inserts/<id>.mp4)")
    print(f"[ingest] {done} clip(s) ready. LOOK at every inserts/*-sheet.png, then run sound.py and build_reel.py")


if __name__ == "__main__":
    main()
