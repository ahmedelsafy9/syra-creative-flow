"""Shared helpers for the course-animate skill scripts.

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
}

STYLES_DIR = SKILL_DIR / "styles"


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


# ---------------------------------------------------------------- styles
# A course's style lives in the course folder (<course>/_course/style), so `--style` takes a folder path. A bare
# name still means <SKILL>/styles/<name> (kept for tools written for the series skills).
def style_dir(name: str | Path) -> Path:
    p = Path(name)
    if p.is_absolute() or len(p.parts) > 1 or (p.exists() and p.is_dir()):
        return p.resolve()
    return STYLES_DIR / str(name)


def list_styles() -> list[str]:
    return sorted(p.name for p in STYLES_DIR.iterdir() if (p / "style.json").exists()) if STYLES_DIR.exists() else []


def load_style(name: str | Path) -> dict:
    """<style folder>/style.json (schema: references/course-style.md). Exits when it's missing."""
    p = style_dir(name) / "style.json"
    if not p.exists():
        sys.exit(f"[error] no style.json in {p.parent}. The course style is made by the course session "
                 "(references/orchestrate.md -> Phase A).")
    st = load_json(p)
    st["name"] = str(name)
    return st


# ---------------------------------------------------------------- transcript files
TERMINAL_RE = re.compile(r"[.!?؟。…]$|[.!?؟]['\")\]]?$")


def srt_time(t: float) -> str:
    ms = int(round(t * 1000))
    h, ms = divmod(ms, 3600000)
    m, ms = divmod(ms, 60000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def write_transcript_files(wd: Path, words: list[dict], segs: list[dict], report: dict, title: str) -> None:
    """transcript.json, segments.json, transcript.txt, transcript.srt and transcript.report.json in `wd`."""
    wd = Path(wd)
    save_json(wd / "transcript.json", words, indent=None)
    save_json(wd / "segments.json", segs)
    lines = [f"# transcript of {title} — duration {tc(report.get('duration', 0))} — {len(words)} words",
             "# format: S### start→end | word-index range | text   (EN terms inside AR stay in Latin script)",
             "# use `python find_words.py <workdir> <term>` to get exact word times for cues", ""]
    for s in segs:
        flag = "  [AR+EN]" if s.get("mixed") else ""
        lines.append(f"{s['id']} {tc(s['start'])}→{tc(s['end'])} | w{s['w0']}–w{s['w1']} | {s['text']}{flag}")
    (wd / "transcript.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    srt = []
    for n, s in enumerate(segs, 1):
        srt += [str(n), f"{srt_time(s['start'])} --> {srt_time(s['end'])}", s["text"], ""]
    (wd / "transcript.srt").write_text("\n".join(srt), encoding="utf-8")
    save_json(wd / "transcript.report.json", report)


def shift_transcript(src: Path, dst: Path, offset: float, duration: float, title: str,
                     window: tuple[float, float] | None = None) -> int:
    """Copy a transcript made from the raw voiceover (src/) onto a work dir's timeline (dst/).

    Every time moves by `offset` (the voice's start on the master timeline). With `window` (raw seconds), only the
    words inside it are kept and re-numbered from 0 (the course sample). Returns the number of words written.
    """
    src, dst = Path(src), Path(dst)
    words = load_json(src / "transcript.json")
    segs = load_json(src / "segments.json") if (src / "segments.json").exists() else []
    report = load_json(src / "transcript.report.json") if (src / "transcript.report.json").exists() else {}
    if window:
        a, b = window
        keep = [w for w in words if w["start"] >= a - 1e-3 and w["end"] <= b + 0.15]
        renum = {w["i"]: k for k, w in enumerate(keep)}
        words = [dict(w, i=renum[w["i"]]) for w in keep]
        cut = []
        for s in segs:
            inside = [renum[i] for i in range(s["w0"], s["w1"] + 1) if i in renum]
            if inside:
                cut.append(dict(s, w0=inside[0], w1=inside[-1]))
        segs = cut
        offset = offset - a
    out_w = []
    for w in words:
        st = round(min(max(0.0, w["start"] + offset), duration), 3)
        out_w.append(dict(w, start=st, end=round(min(max(st + 0.02, w["end"] + offset), duration), 3)))
    out_s = []
    for k, s in enumerate(segs, 1):
        ws = out_w[s["w0"]:s["w1"] + 1]
        if not ws:
            continue
        out_s.append(dict(s, id=f"S{k:03d}", start=ws[0]["start"], end=ws[-1]["end"],
                          text=" ".join(w["text"] for w in ws).strip()))
    rep = dict(report, duration=duration, voice_offset=round(offset, 4), shifted_from=str(src))
    rep["low_confidence_words"] = [{"i": w["i"], "text": w["text"], "at": tc(w["start"]), "prob": w.get("prob", 1)}
                                   for w in out_w if w.get("prob", 1) < 0.45][:200]
    rep["words"], rep["segments"] = len(out_w), len(out_s)
    rep["suspicious"] = [dict(x, start=round(x["start"] + offset, 3), end=round(x["end"] + offset, 3))
                         for x in report.get("suspicious", [])
                         if not window or window[0] <= x["start"] <= window[1]]
    write_transcript_files(dst, out_w, out_s, rep, title)
    return len(out_w)


def chrome_timing(style: dict, voice_duration: float) -> dict:
    """Where the style's fixed pieces sit on the master timeline.

    The master timeline = [intro pad] + voiceover + [outro pad]. An intro placed "before" plays before the voice
    starts (the voice is delayed by its length); "over" plays over the voice's first seconds. Same for the outro
    ("after" / "over"). Every time in transcript.json, storyboard.json and the user's notes is on this timeline.
    """
    intro, outro = style.get("intro") or {}, style.get("outro") or {}
    d_in, d_out = float(intro.get("duration", 0) or 0), float(outro.get("duration", 0) or 0)
    pad_start = d_in if intro.get("placement", "before") == "before" else 0.0
    pad_end = d_out if outro.get("placement", "after") == "after" else 0.0
    total = pad_start + voice_duration + pad_end
    return {
        "voice_offset": round(pad_start, 4), "pad_end": round(pad_end, 4), "duration": round(total, 4),
        "intro": [0.0, round(d_in, 4)] if d_in else None,
        "outro": [round(total - d_out, 4), round(total, 4)] if d_out else None,
        "body": [round(d_in, 4), round(total - d_out, 4)],
    }


# ---------------------------------------------------------------- shared slots (parallel sessions, many courses)
def course_dir_of(path: str | Path) -> Path | None:
    """The course's _course/ folder when `path` is inside one (a lesson work dir, its raw/, the sample)."""
    p = Path(path).resolve()
    for q in [p, *p.parents][:6]:
        if q.name == "_course" and (q / "course.json").exists():
            return q
    return None


def machine_locks_dir() -> Path:
    """One folder of lock files for the whole PC (config.json -> locks_dir, default ~/.course-animate/locks).

    Several courses run at once, each with its lesson sessions, on one GPU, one SYRA Studio and one Styles view: the
    places for those are counted across every course, not per course.
    """
    d = load_config().get("locks_dir") or str(Path.home() / ".course-animate" / "locks")
    p = Path(os.path.expandvars(os.path.expanduser(d)))
    p.mkdir(parents=True, exist_ok=True)
    return p


# what each kind of slot is shared by: "machine" = every course on this PC, "course" = one course's sessions
SLOT_SCOPE = {"gpu": "machine", "check": "machine", "styles-view": "machine", "ideas": "course"}


class heavy_slot:
    """Take one of `slots` places for heavy work before starting it, wait while all are taken.

    Many lesson sessions run at once, of one course or several; Whisper on the GPU ("gpu", 1 place) and HyperFrames'
    headless-Chrome checks ("check", 3 places by default: config.json -> parallel_checks) would run out of memory
    together, so these are counted for the whole PC (machine_locks_dir). "ideas" is per course and does nothing outside
    one. A place left by a crashed process is freed after `stale_min` minutes.
    """

    def __init__(self, path: str | Path, what: str, slots: int, stale_min: float = 45.0):
        self.what, self.slots, self.stale = what, max(1, slots), stale_min * 60
        if SLOT_SCOPE.get(what, "machine") == "machine":
            self.dir: Path | None = machine_locks_dir()
        else:
            cd = course_dir_of(path)
            self.dir = cd / "locks" if cd else None
        self.lock: Path | None = None

    def __enter__(self):
        if not self.dir:
            return self
        import time
        d = self.dir
        d.mkdir(parents=True, exist_ok=True)
        t0, said = time.time(), 0.0
        while True:
            for k in range(self.slots):
                p = d / f"{self.what}-{k}.lock"
                try:
                    if p.exists() and time.time() - p.stat().st_mtime > self.stale:
                        p.unlink(missing_ok=True)
                    fd = os.open(str(p), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
                    os.write(fd, f"{os.getpid()} {time.ctime()}".encode())
                    os.close(fd)
                    self.lock = p
                    import atexit  # freed even when the work in between crashes
                    atexit.register(lambda q=p: q.unlink(missing_ok=True))
                    if time.time() - t0 > 1:
                        print(f"[slot] got a {self.what} place after {time.time() - t0:.0f}s", flush=True)
                    return self
                except FileExistsError:
                    continue
            if time.time() - said > 60:
                print(f"[slot] waiting for a {self.what} place ({self.slots} in use by other lessons or courses)…",
                      flush=True)
                said = time.time()
            time.sleep(4)

    def __exit__(self, *exc):
        if self.lock:
            self.lock.unlink(missing_ok=True)
        return False
