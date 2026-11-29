"""What earlier reels did, so a new reel can be warned off repeating it.

memory/history.jsonl gets one line per motion-graphics beat of every reel that passed QA:
its treatment (the idea, in the director's words) and its shape (how it was built).
"""
from __future__ import annotations

import json
import re
import unicodedata
from collections import Counter
from datetime import date

from common import SKILL_DIR

HISTORY = SKILL_DIR / "memory" / "history.jsonl"
_STOP = set("""a an the and or of to in on for with by at from as is are be this that it its into onto then
than over under while when where what which who how so up down out off about after before just very more
most some any each every all both his her their them they our your my we you he she card beat shot reel
shows show showing screen frame text motion graphic graphics""".split())


def _norm(t: str) -> str:
    t = unicodedata.normalize("NFKC", t).casefold()
    return t.strip(".,;:!?\"'“”‘’()[]{}«»،؛؟…–—-")


def _bag(text: str) -> set[str]:
    return {t for t in (_norm(x) for x in re.split(r"[\s,;:/+&]+", text or "")) if len(t) > 2 and t not in _STOP}


def text_similarity(a: str, b: str) -> float:
    A, B = _bag(a), _bag(b)
    return len(A & B) / len(A | B) if A and B else 0.0


def shape_similarity(a: list[str], b: list[str]) -> float:
    A, B = Counter(a), Counter(b)
    uni = sum((A | B).values())
    return sum((A & B).values()) / uni if uni else 0.0


def load_history(exclude_reel: str = "", limit: int = 120) -> list[dict]:
    if not HISTORY.exists():
        return []
    latest: dict[tuple, dict] = {}
    for line in HISTORY.read_text(encoding="utf-8").splitlines():
        try:
            r = json.loads(line)
        except json.JSONDecodeError:
            continue
        if r.get("reel") != exclude_reel:
            latest[(r.get("reel"), r.get("beat"))] = r
    return list(latest.values())[-limit:]


def append_history(reel: str, entries: list[dict]) -> int:
    if not entries:
        return 0
    HISTORY.parent.mkdir(parents=True, exist_ok=True)
    with HISTORY.open("a", encoding="utf-8") as f:
        for e in entries:
            f.write(json.dumps({"reel": reel, "date": date.today().isoformat(), **e}, ensure_ascii=False) + "\n")
    return len(entries)
