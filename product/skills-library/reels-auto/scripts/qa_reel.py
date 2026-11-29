#!/usr/bin/env python3
"""Check a reel the way a viewer's phone will show it.

  python qa_reel.py <reel> [render.mp4]

Always (no render needed):
  safe zones   every visible line of card text, sampled every 0.25 s, must sit inside the safe box
               (config.json → safe): the platform's buttons, caption and username cover the rest
With a render:
  length       == the built reel (± 1.5 frames), 1080x1920, has audio
  loudness     integrated LUFS within 1.5 of the brand target, true peak under 0 dBTP
  blank        no black stretch outside the closing frame
  sheet        qa/sheet.png: a frame from every beat and the closing, in order — LOOK at it
Writes qa/report.json. Exit 1 on a hard failure (length, size, audio).
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_brand, load_config, load_json, probe, save_json, tc  # noqa: E402

HERE = Path(__file__).resolve().parent


def find_chrome() -> str | None:
    cands = [load_config().get("chrome", "")]
    for env in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"):
        if os.environ.get(env):
            cands.append(str(Path(os.environ[env]) / "Google/Chrome/Application/chrome.exe"))
    cands += ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"] + \
        [shutil.which(x) or "" for x in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome")]
    return next((c for c in cands if c and Path(c).exists()), None)


def safe_zones(wd: Path, cfg: dict, rep: dict) -> list[str]:
    chrome = find_chrome()
    if not chrome or not shutil.which("node"):
        return ["safe-zone check skipped (needs Chrome and Node 22+) — check the sheet by eye"]
    times = []
    for b in rep["beats"]:
        t = b["start"] + 0.1
        while t < b["end"]:
            times.append(round(t, 2))
            t += 0.25
    opts = {"chrome": chrome, "page": str(wd / "public" / "index.html"), "times": times, "safe": cfg["safe"],
            "width": cfg["canvas"]["width"], "height": cfg["canvas"]["height"]}
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as f:
        json.dump(opts, f)
    try:
        r = subprocess.run(["node", str(HERE / "safezones.mjs"), f.name], capture_output=True, text=True,
                           encoding="utf-8", errors="replace", timeout=300)
    finally:
        Path(f.name).unlink(missing_ok=True)
    try:
        res = json.loads((r.stdout.strip().splitlines() or ["{}"])[-1])
    except json.JSONDecodeError:
        return [f"safe-zone check failed: {(r.stdout + r.stderr)[-300:]}"]
    if not res.get("ok"):
        return [f"safe-zone check failed: {res.get('error')}"]
    seen, out = {}, []
    for step in res["results"]:
        for it in step.get("issues", []):
            key = (it["card"], it["text"], tuple(it["edges"]))
            seen.setdefault(key, []).append(step["t"])
    for (card, text, edges), ts in seen.items():
        out.append(f"{card}: \"{text}\" crosses the safe {'/'.join(edges)} edge at {tc(min(ts))}–{tc(max(ts))} "
                   "(the platform UI covers it) — move it inside, unless it is meant to pass by")
    return out


def main() -> None:
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    wd = Path(sys.argv[1]).resolve()
    cfg = load_config()
    rep = load_json(wd / "build_report.json")
    reel = load_json(wd / "reel.json")
    brand = load_brand(reel.get("brand"))
    qa = wd / "qa"
    qa.mkdir(exist_ok=True)
    hard, soft = [], []
    soft += safe_zones(wd, cfg, rep)
    info = {}
    if len(sys.argv) == 3:
        render = Path(sys.argv[2]).resolve()
        info = probe(render)
        fps = rep["fps"]
        W, H = cfg["canvas"]["width"], cfg["canvas"]["height"]
        if abs(info["duration"] - rep["duration"]) > 1.5 / fps:
            hard.append(f"length {info['duration']:.3f}s, the reel is {rep['duration']:.3f}s")
        if (info["width"], info["height"]) != (W, H):
            hard.append(f"render is {info['width']}x{info['height']}, expected {W}x{H}")
        if not info["has_audio"]:
            hard.append("render has no audio")
        else:
            r = subprocess.run(["ffmpeg", "-v", "info", "-i", str(render), "-af", "ebur128=peak=true", "-f", "null", "-"],
                               capture_output=True, text=True, encoding="utf-8", errors="replace").stderr
            i = re.findall(r"I:\s+(-?[\d.]+) LUFS", r)
            p = re.findall(r"Peak:\s+(-?[\d.]+) dBFS", r)
            if i:
                lufs = float(i[-1])
                info["lufs"] = lufs
                target = brand["sound"]["loudness_lufs"]
                if abs(lufs - target) > 1.5:
                    soft.append(f"loudness {lufs:.1f} LUFS, target {target} — run sound.py (or check the mix)")
            if p and float(p[-1]) > 0:
                soft.append(f"true peak {p[-1]} dBTP — clipping risk")
        r = subprocess.run(["ffmpeg", "-v", "info", "-i", str(render), "-vf", "scale=108:-2,blackdetect=d=0.3:pix_th=0.04",
                            "-an", "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace").stderr
        cs = rep["closing"]["start"]
        for s, e in re.findall(r"black_start:([\d.]+) black_end:([\d.]+)", r):
            if float(s) < cs - 0.2:
                soft.append(f"black frames {tc(float(s))}–{tc(float(e))} before the closing — missing clip or empty card?")
        times = [round((b["start"] + b["end"]) / 2, 2) for b in rep["beats"]] + [round(max(cs, rep["duration"] - 0.5), 2)]
        parts = []
        for k, t in enumerate(times):
            pth = qa / f"_s{k:02d}.png"
            subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", f"{t:.3f}", "-i", str(render), "-frames:v", "1",
                            "-vf", "scale=270:480", str(pth)], check=True)
            parts.append(pth)
        cols = 4
        while len(parts) % cols:
            blank = qa / f"_s{len(parts):02d}.png"
            subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=0x1b1b1b:s=270x480", "-frames:v", "1",
                            str(blank)], check=True)
            parts.append(blank)
        subprocess.run(["ffmpeg", "-y", "-v", "error", *sum((["-i", str(p)] for p in parts), []), "-filter_complex",
                        f"{''.join(f'[{i}]' for i in range(len(parts)))}xstack=inputs={len(parts)}:grid={cols}x{len(parts) // cols}",
                        str(qa / "sheet.png")], check=True)
        for p in parts:
            p.unlink(missing_ok=True)
        info["sheet_times"] = times
        print(f"[qa] sheet: {qa / 'sheet.png'} (left→right, top→bottom: " + ", ".join(tc(t) for t in times) + ")")
    save_json(qa / "report.json", {"render": info, "hard_failures": hard, "to_check": soft})
    for m in hard:
        print(f"[FAIL]  {m}")
    for m in soft:
        print(f"[check] {m}")
    print(f"[qa] {len(hard)} failure(s), {len(soft)} thing(s) to check -> {qa / 'report.json'}")
    sys.exit(1 if hard else 0)


if __name__ == "__main__":
    main()
