"""Shared helpers for the animate skill scripts.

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

DEFAULT_CONFIG = {
    "whisper_model": "large-v2",
    "whisper_device": "auto",
    "whisper_compute_type": "auto",
    "whisper_language": "auto",
    "glossary": [],
    "canvas": {"width": 1920, "height": 1080, "fps": 30},
    "punch_in_scale": 1.12,
    "talent_position": "center",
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


def workdir_for(video: str | Path) -> Path:
    """The single folder that holds every intermediate file for one video."""
    v = Path(video).resolve()
    return v.parent / f"{v.stem}_animate"


# ---------------------------------------------------------------- face detection
YUNET_URL = ("https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/"
             "face_detection_yunet_2023mar.onnx")
YUNET_PATH = SKILL_DIR / "assets" / "models" / "face_detection_yunet_2023mar.onnx"


def face_detector():
    """Returns detect(frame_bgr) -> list[(x, y, w, h)] in pixels, or None if no backend works.

    1. OpenCV 4.x Haar cascades (ship inside opencv-python, no download)
    2. OpenCV YuNet (opencv 4.8+/5.x) — model downloaded once into assets/models/
    """
    try:
        import cv2
    except ImportError:
        return None
    hc = getattr(getattr(cv2, "data", None), "haarcascades", None)
    if hasattr(cv2, "CascadeClassifier") and hc and Path(hc, "haarcascade_frontalface_default.xml").exists():
        front = cv2.CascadeClassifier(str(Path(hc) / "haarcascade_frontalface_default.xml"))
        prof = cv2.CascadeClassifier(str(Path(hc) / "haarcascade_profileface.xml"))

        def detect_haar(frame):
            h, w = frame.shape[:2]
            s = 640.0 / w if w > 640 else 1.0
            small = cv2.resize(frame, None, fx=s, fy=s) if s != 1.0 else frame
            gray = cv2.equalizeHist(cv2.cvtColor(small, cv2.COLOR_BGR2GRAY))
            ms = max(24, int(min(gray.shape) * 0.06))
            f = list(front.detectMultiScale(gray, 1.1, 6, minSize=(ms, ms)))
            if not f:
                f = list(prof.detectMultiScale(gray, 1.1, 6, minSize=(ms, ms)))
            if not f:
                fl = prof.detectMultiScale(cv2.flip(gray, 1), 1.1, 6, minSize=(ms, ms))
                f = [(gray.shape[1] - x - fw, y, fw, fh) for (x, y, fw, fh) in fl]
            return [tuple(int(v / s) for v in b) for b in f]
        return detect_haar

    if hasattr(cv2, "FaceDetectorYN"):
        if not YUNET_PATH.exists():
            try:
                import urllib.request
                YUNET_PATH.parent.mkdir(parents=True, exist_ok=True)
                print(f"[face] downloading YuNet face model (~230 KB) -> {YUNET_PATH}")
                urllib.request.urlretrieve(YUNET_URL, YUNET_PATH)
                if YUNET_PATH.stat().st_size < 10000:  # got an LFS pointer, not the model
                    YUNET_PATH.unlink()
            except Exception as e:
                print(f"[face] could not download YuNet model: {e}")
        if YUNET_PATH.exists():
            det = cv2.FaceDetectorYN.create(str(YUNET_PATH), "", (320, 320), 0.7, 0.3, 5000)

            def detect_yunet(frame):
                h, w = frame.shape[:2]
                s = 640.0 / w if w > 640 else 1.0
                small = cv2.resize(frame, None, fx=s, fy=s) if s != 1.0 else frame
                det.setInputSize((small.shape[1], small.shape[0]))
                _, faces = det.detect(small)
                if faces is None:
                    return []
                return [tuple(int(v / s) for v in f[:4]) for f in faces]
            return detect_yunet
    return None
