#!/usr/bin/env python3
"""Check that this machine can run the animate skill. Prints what is missing and how to fix it.

  python doctor.py
"""
from __future__ import annotations

import importlib
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import SKILL_DIR, load_config  # noqa: E402

ok = True


def line(good: bool, what: str, fix: str = "") -> None:
    global ok
    ok &= good
    print(f"  [{'ok' if good else '!!'}] {what}" + ("" if good else f"\n       -> {fix}"))


def ver(cmd: list[str]) -> str:
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=20).stdout.strip().splitlines()[0]
    except Exception:
        return ""


print(f"animate skill doctor — {SKILL_DIR}")
print(f"python: {sys.executable} ({sys.version.split()[0]})")
line(sys.version_info >= (3, 10), "Python 3.10+", "use Python 3.10-3.12 (your rough-cut .venv312 works)")
line(bool(shutil.which("ffmpeg")) and bool(shutil.which("ffprobe")), "ffmpeg + ffprobe on PATH",
     "winget install Gyan.FFmpeg  (then reopen the terminal)")
node = ver(["node", "--version"])
line(node.startswith("v") and int(node[1:].split(".")[0]) >= 22, f"Node.js 22+ ({node or 'missing'})",
     "install Node 22 LTS from nodejs.org — HyperFrames needs it")
line(bool(shutil.which("npx") or shutil.which("npx.cmd")), "npx", "comes with Node.js")
for mod, fix in [("faster_whisper", "pip install faster-whisper   (or run scripts with the rough-cut venv Python)"),
                 ("numpy", "pip install numpy"), ("cv2", "pip install opencv-python")]:
    try:
        importlib.import_module(mod)
        line(True, f"python module {mod}")
    except ImportError:
        line(False, f"python module {mod}", fix)
try:
    import ctranslate2
    n = ctranslate2.get_cuda_device_count()
    print(f"  [..] CUDA devices for Whisper: {n} " + ("(GPU transcription)" if n else "(CPU — large-v2 is slow: ~1x-3x realtime)"))
except Exception:
    pass
cfg = load_config()
print(f"  [..] whisper model: {cfg['whisper_model']}, language: {cfg['whisper_language']}")
dd = SKILL_DIR / "design"
line((dd / "tokens.resolved.json").exists(), "design system built (design/tokens.css)",
     "run the Design step: save DESIGN.md into design/, write tokens.json, `python design.py build`")
print("  [..] HyperFrames: `npx hyperframes doctor` checks Chrome/render deps (first run downloads the CLI)")
print("ALL GOOD" if ok else "Fix the [!!] items above.")
sys.exit(0 if ok else 1)
