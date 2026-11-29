#!/usr/bin/env python3
"""Check that this machine can run the reels skill. Prints what is missing and how to fix it.

  python doctor.py
"""
from __future__ import annotations

import importlib
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import SKILL_DIR, load_brand, load_config  # noqa: E402

ok = True


def line(good: bool, what: str, fix: str = "") -> None:
    global ok
    ok &= good
    print(f"  [{'ok' if good else '!!'}] {what}" + ("" if good else f"\n       -> {fix}"))


def ver(cmd: list[str]) -> str:
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=30).stdout.strip().splitlines()[0]
    except Exception:
        return ""


print(f"reels skill doctor — {SKILL_DIR}")
print(f"python: {sys.executable} ({sys.version.split()[0]})")
line(sys.version_info >= (3, 10), "Python 3.10+", "install Python 3.10–3.12")
cfg = load_config()
cfg_py = cfg.get("python")
if cfg_py:
    cfg_p = Path(cfg_py)
    if cfg_p.exists():
        if Path(sys.executable).resolve() != cfg_p.resolve():
            print(f"  [..] configured in config.json: {cfg_py}")
            print(f"       (active interpreter differs; run with: & \"{cfg_py}\" ...)")
    else:
        line(False, f"config.local.json -> python ({cfg_py})", "path does not exist on disk")
line(bool(shutil.which("ffmpeg")) and bool(shutil.which("ffprobe")), "ffmpeg + ffprobe on PATH",
     "Windows: winget install Gyan.FFmpeg · macOS: brew install ffmpeg · Linux: your package manager")
node = ver(["node", "--version"])
line(node.startswith("v") and int(node[1:].split(".")[0]) >= 22, f"Node.js 22+ ({node or 'missing'})", "install Node 22 LTS from nodejs.org")
line(bool(shutil.which("npx") or shutil.which("npx.cmd")), "npx (for HyperFrames)", "comes with Node.js")
for mod, fix in [("numpy", "pip install numpy"),
                 ("faster_whisper", "pip install faster-whisper (a CUDA GPU makes it fast; CPU works, slower)")]:
    try:
        importlib.import_module(mod)
        line(True, f"python module {mod}")
    except ImportError:
        line(False, f"python module {mod}", fix)
try:
    import ctranslate2
    n = ctranslate2.get_cuda_device_count()
    print(f"  [..] CUDA devices for Whisper: {n} " + ("(GPU)" if n else "(CPU — slower but fine for a 30–60 s VO)"))
except Exception:
    pass
from qa_reel import find_chrome  # noqa: E402
c = find_chrome()
line(bool(c), f"Google Chrome for the safe-zone check ({c or 'missing'})", "install Chrome, or set config.local.json → chrome")
b = load_brand(cfg.get("brand"))
fonts = [f["file"] for f in b["fonts"]["faces"] if not (b["_dir"] / "fonts" / f["file"]).exists()]
line(not fonts, f"brand '{b['name']}' and its fonts", f"missing in brand/{cfg.get('brand')}/fonts: {', '.join(fonts)}")
print(f"  [..] generator: {cfg['generator']['name']} ({', '.join(str(x) for x in cfg['generator']['lengths'])} s, {cfg['generator']['aspect']})")
print(f"  [..] Freesound key (optional, free, CC0 sound effects): {'set' if cfg.get('freesound_api_key') else 'not set'}")
print("  [..] HyperFrames: run `npx hyperframes doctor` once (the first run downloads the CLI and its browser)")

# ---- Google Flow through flow-mcp (the autopilot's generator)
import flowapi  # noqa: E402
fc = flowapi.cfg()
d = fc.get("mcp_dir") or ""
line(bool(d) and (Path(d) / "dist" / "index.js").exists(), f"flow-mcp installed ({d or 'config.local.json → flow.mcp_dir not set'})",
     "run setup.py to clone, build, and configure flow-mcp automatically")
if flowapi.health():
    try:
        s = flowapi.session()
        line(s["ok"], "Flow session (signed in, project open)" + (f", {s['credits']} credits left" if s["credits"] is not None else ""),
             s["hint"] or "open the Flow Chrome window and check it (run: python flowapi.py open)")
    except flowapi.FlowError as e:
        line(False, "Flow session", str(e))
else:
    print("  [..] flow-mcp is not running now — fine; autopilot starts its driver when needed "
          "(to open the Chrome window for Google sign-in: run `python flowapi.py open` or `python setup.py`)")
if ok:
    print("ALL GOOD")
else:
    print("Fix the [!!] items above.")
    print("Tip: Run `python setup.py` to automatically install dependencies, clone/build flow-mcp, configure config.json, and launch the Flow window.")
sys.exit(0 if ok else 1)
