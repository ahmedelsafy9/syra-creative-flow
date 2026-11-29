"""Shared helpers for the animate-whiteboard skill scripts.

Every script in this folder is plain Python 3.10+ and works the same on
Windows, macOS and Linux. Nothing here depends on a particular agent or LLM.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parent.parent
CONFIG_PATH = SKILL_DIR / "config.json"
# this machine only (python interpreter and other local paths) — overrides config.json, never committed
LOCAL_CONFIG_PATH = SKILL_DIR / "config.local.json"

# Make Windows consoles print Arabic instead of crashing on cp1252.
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass


def _refresh_windows_path() -> None:
    """A tool installed a moment ago (winget ffmpeg) is in the registry PATH, but not in this process until the
    app that started us restarts. Read the registry so that doesn't look like a missing tool."""
    if os.name != "nt":
        return
    try:
        import winreg
        seen = set(os.environ.get("PATH", "").split(os.pathsep))
        extra = []
        for root, key in ((winreg.HKEY_CURRENT_USER, "Environment"),
                          (winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment")):
            with winreg.OpenKey(root, key) as k:
                for p in os.path.expandvars(winreg.QueryValueEx(k, "Path")[0]).split(os.pathsep):
                    if p and p not in seen:
                        seen.add(p)
                        extra.append(p)
        if extra:
            os.environ["PATH"] = os.pathsep.join([os.environ.get("PATH", ""), *extra])
    except OSError:
        pass


_refresh_windows_path()

DEFAULT_CONFIG = {
    "whisper_model": "large-v2",
    "whisper_device": "auto",
    "whisper_compute_type": "auto",
    "whisper_language": "auto",
    "glossary": [],
    "canvas": {"width": 1080, "height": 1920, "fps": 30},
}


def load_config() -> dict:
    """Built-in defaults, then config.json (shared settings), then config.local.json (this machine)."""
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    for path in (CONFIG_PATH, LOCAL_CONFIG_PATH):
        if not path.exists():
            continue
        try:
            user = json.loads(path.read_text(encoding="utf-8"))
            for k, v in user.items():
                if isinstance(v, dict) and isinstance(cfg.get(k), dict):
                    cfg[k].update(v)
                else:
                    cfg[k] = v
        except Exception as e:  # pragma: no cover
            print(f"[warn] could not read {path.name}: {e}", file=sys.stderr)
    return cfg


def require_bin(name: str) -> str:
    path = shutil.which(name)
    if not path:
        sys.exit(f"[error] '{name}' was not found on PATH. Install it first (see README.md).")
    return path


def cuda_libraries_load() -> bool:
    """A GPU can be visible while the CUDA runtime is missing; the crash would only come at the first encode."""
    if os.name != "nt":
        return True
    try:
        import ctypes
        ctypes.WinDLL("cublas64_12.dll")
        return True
    except OSError:
        return False


def node() -> str:
    return require_bin("node")


def hyperframes(*args: str) -> list[str]:
    """The HyperFrames version pinned in package.json, from this skill's node_modules."""
    cli = SKILL_DIR / "node_modules" / "hyperframes" / "bin" / "hyperframes.mjs"
    if not cli.exists():
        sys.exit(f"[error] HyperFrames is not installed. Run `npm install` in {SKILL_DIR}")
    return [node(), str(cli), *args]


def run(cmd: list[str], check: bool = True, capture: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(
        cmd,
        check=check,
        capture_output=capture,
        text=True,
        encoding="utf-8",
        errors="replace",
    )


def probe(path: str | Path) -> dict:
    """Duration / size / fps / audio presence of a media file."""
    require_bin("ffprobe")
    out = run([
        "ffprobe", "-v", "error", "-print_format", "json",
        "-show_format", "-show_streams", str(path),
    ]).stdout
    data = json.loads(out)
    v = next((s for s in data["streams"] if s.get("codec_type") == "video"), None)
    a = next((s for s in data["streams"] if s.get("codec_type") == "audio"), None)
    fps = 30.0
    if v is not None:
        num, _, den = (v.get("avg_frame_rate") or v.get("r_frame_rate") or "30/1").partition("/")
        try:
            fps = float(num) / float(den or 1)
        except (ValueError, ZeroDivisionError):
            fps = 30.0
        if not fps or fps > 240:
            num, _, den = v.get("r_frame_rate", "30/1").partition("/")
            fps = float(num) / float(den or 1)
    return {
        "path": str(Path(path).resolve()),
        "duration": float(data["format"]["duration"]),
        "width": int(v["width"]) if v else 0,
        "height": int(v["height"]) if v else 0,
        "fps": round(fps, 3),
        "has_audio": a is not None,
        "audio_rate": int(a["sample_rate"]) if a else 0,
    }


# ---------------------------------------------------------------- text utils
_AR = re.compile(r"[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]")
_LAT = re.compile(r"[A-Za-z]")
_DIG = re.compile(r"[0-9٠-٩۰-۹]")


def script_of(text: str) -> str:
    """'ar', 'en', 'num', 'mixed' or 'other' — based on the characters, not on Whisper's guess."""
    ar, lat, dig = bool(_AR.search(text)), bool(_LAT.search(text)), bool(_DIG.search(text))
    if ar and lat:
        return "mixed"
    if ar:
        return "ar"
    if lat:
        return "en"
    if dig:
        return "num"
    return "other"


def has_arabic(text: str) -> bool:
    return bool(_AR.search(text))


def tc(sec: float, ms: bool = True) -> str:
    """Seconds -> m:ss.cc (or h:mm:ss.cc)."""
    sec = max(0.0, sec)
    h, rem = divmod(sec, 3600)
    m, s = divmod(rem, 60)
    if ms:
        body = f"{int(m):02d}:{s:05.2f}" if h else f"{int(m)}:{s:05.2f}"
    else:
        body = f"{int(m):02d}:{int(s):02d}" if h else f"{int(m)}:{int(s):02d}"
    return f"{int(h)}:{body}" if h else body


def parse_tc(text: str) -> float:
    """'1:15', '01:02:03', '75', '1:15.5', '75s' -> seconds."""
    t = text.strip().lower().rstrip("s")
    parts = t.split(":")
    total = 0.0
    for p in parts:
        total = total * 60 + float(p)
    return total


def load_json(path: str | Path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def save_json(path: str | Path, data, indent: int | None = 2) -> None:
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(data, ensure_ascii=False, indent=indent), encoding="utf-8")


def workdir_for(source: str | Path) -> Path:
    """The single folder that holds every intermediate file for one video."""
    v = Path(source).resolve()
    return v.parent / f"{v.stem}_whiteboard"
