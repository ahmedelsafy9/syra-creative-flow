#!/usr/bin/env python3
"""Check that this machine can run the animate-whiteboard skill. Prints what is missing and how to fix it.

  python doctor.py
"""
from __future__ import annotations

import importlib
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import SKILL_DIR, cuda_libraries_load, load_config  # noqa: E402

ok = True


def line(good: bool, what: str, fix: str = "") -> None:
    global ok
    ok &= good
    print(f"  [{'ok' if good else '!!'}] {what}" + ("" if good else f"\n       -> {fix}"))


def ver(cmd: list[str]) -> str:
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=30).stdout.strip().splitlines()[-1]
    except Exception:
        return ""


print(f"animate-whiteboard doctor — {SKILL_DIR}")
print(f"python: {sys.executable} ({sys.version.split()[0]})")
line(sys.version_info >= (3, 10), "Python 3.10+", "install Python 3.10 or newer")
line(bool(shutil.which("ffmpeg")) and bool(shutil.which("ffprobe")), "ffmpeg + ffprobe on PATH",
     "winget install Gyan.FFmpeg  (then reopen the terminal)")
nv = ver(["node", "--version"])
line(nv.startswith("v") and int(nv[1:].split(".")[0]) >= 22, f"Node.js 22+ ({nv or 'missing'})",
     "install Node 22 LTS from nodejs.org — HyperFrames needs it")
cli = SKILL_DIR / "node_modules" / "hyperframes" / "bin" / "hyperframes.mjs"
line(cli.exists(), "HyperFrames in the skill folder", f"run `npm install` in {SKILL_DIR}")
if cli.exists():
    chrome = ver(["node", str(cli), "browser", "path"])
    line(bool(chrome) and Path(chrome).exists(), "HyperFrames' Chrome", f"run `node \"{cli}\" browser ensure` (downloads Chrome)")
for mod, fix in [("faster_whisper", "pip install faster-whisper"), ("numpy", "pip install numpy"), ("cv2", "pip install opencv-python")]:
    try:
        importlib.import_module(mod)
        line(True, f"python module {mod}")
    except ImportError:
        line(False, f"python module {mod}", fix)
cfg = load_config()
try:
    import ctranslate2
    n = ctranslate2.get_cuda_device_count()
    if n and cuda_libraries_load():
        print(f"  [..] Whisper runs on the GPU ({n} CUDA device)")
    else:
        why = "a GPU is present but the CUDA 12 libraries aren't" if n else "no CUDA GPU"
        print(f"  [..] Whisper runs on the CPU ({why}): large-v2 takes about 3-4x the voice's length")
except Exception:
    pass
hub = Path.home() / ".cache" / "huggingface" / "hub" / f"models--Systran--faster-whisper-{cfg['whisper_model']}"
line(hub.exists(), f"Whisper model {cfg['whisper_model']} downloaded", "the first transcription downloads it (about 3 GB)")
dd = SKILL_DIR / "design"
line((dd / "tokens.resolved.json").exists(), "design system built (design/tokens.css)",
     "run the Design step: save DESIGN.md into design/, write tokens.json, `python design.py build`")
print("ALL GOOD" if ok else "Fix the [!!] items above.")
sys.exit(0 if ok else 1)
