"""The reel timeline: one place that turns reel.json + the (re-timed) transcript into seconds.

Every script that needs to know "when does beat b03 start" asks here, so retime, brief, build and
sound always agree.
"""
from __future__ import annotations

import sys
from pathlib import Path

from common import load_brand, load_json

LEAD = 0.12  # a beat starts this much before its first word


def load_reel(wd: Path) -> dict:
    p = wd / "reel.json"
    if not p.exists():
        sys.exit(f"[error] {p} missing — start with new_reel.py")
    return load_json(p)


def load_words(wd: Path, retimed: bool = True) -> tuple[list[dict], bool]:
    """(words, is_retimed). Falls back to the original transcript before retime.py has run."""
    rp = wd / "transcript.retimed.json"
    if retimed and rp.exists():
        return load_json(rp), True
    return load_json(wd / "transcript.json"), False


def closing_length(brand: dict, n_lines: int, hold: float | None) -> float:
    c = brand["closing"]
    return (c["hairline"]["lead_s"] + max(0, n_lines - 1) * c["line_stagger_s"] + c["line_in_s"] +
            max(hold or 0, c["min_hold_s"]))


def timeline(wd: Path, reel: dict | None = None, words: list[dict] | None = None) -> dict:
    """Beat spans, closing span and total length, in seconds on the re-timed timeline.

    Returns {"beats": [{...beat, "start", "end"}], "closing": {"start", "end"}, "duration", "vo_end",
             "errors": [...]}"""
    reel = reel or load_reel(wd)
    if words is None:
        words, _ = load_words(wd)
    brand = load_brand(reel.get("brand"))
    errors = []
    n = len(words)
    vo_end = words[-1]["end"] if words else 0.0

    def at_word(i, what):
        if not isinstance(i, int) or not (0 <= i < n):
            errors.append(f"{what}: word index {i} is not in the transcript (0–{n - 1})")
            return None
        return words[i]["start"]

    cl = reel.get("closing") or {}
    if cl.get("at") is not None:
        c_start = float(cl["at"])
    elif cl.get("at_word") is not None:
        t = at_word(cl["at_word"], "closing.at_word")
        c_start = (t - LEAD) if t is not None else vo_end + 0.4
    else:
        c_start = vo_end + 0.4
    lines = [x for x in cl.get("lines", []) if str(x).strip()]
    c_end = c_start + closing_length(brand, len(lines), cl.get("hold"))
    # A brand with a closing image ends every reel on it, alone: no closing lines, no sound mark. The image is the
    # brand's sign-off, so it shows even where show_brand (which governs the body of the reel) is false.
    img = brand.get("closing", {}).get("image") or brand.get("material", {}).get("closing_card")
    image_at = None
    if img and (brand["_dir"] / img).exists():
        lines = []
        image_at = c_start
        c_end = c_start + max(float(cl.get("hold") or 0), float(brand["closing"].get("image_hold_s", 2.5)))
    tail = float((reel.get("timing") or {}).get("tail", 0) or 0)
    duration = round(max(c_end, vo_end + tail), 3)

    out = []
    for k, b in enumerate(reel.get("beats", [])):
        if k == 0:
            s = 0.0
        elif b.get("at") is not None:
            s = float(b["at"])
        else:
            t = at_word(b.get("from_word"), f"beat {b.get('id')}")
            s = (t - float(b.get("lead", LEAD))) if t is not None else 0.0
        out.append(dict(b, start=round(max(0.0, s), 3)))
    for k, b in enumerate(out):
        nxt = out[k + 1]["start"] if k + 1 < len(out) else c_start
        b["end"] = round(min(nxt, c_start) if k + 1 < len(out) else c_start, 3)
        if b["end"] - b["start"] < 0.3:
            errors.append(f"beat {b.get('id')}: {b['start']:.2f}–{b['end']:.2f}s is shorter than 0.3 s or out of order")
    return {"beats": out, "closing": {"start": round(c_start, 3), "end": round(c_end, 3), "lines": lines,
                                      "image_at": round(image_at, 3) if image_at is not None else None},
            "duration": duration, "vo_end": vo_end, "errors": errors}


def beat_words(words: list[dict], s: float, e: float) -> list[dict]:
    return [w for w in words if w["start"] >= s - 0.02 and w["start"] < e - 0.02]
