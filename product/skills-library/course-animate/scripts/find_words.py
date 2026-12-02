#!/usr/bin/env python3
"""Find exact times of a word or phrase in transcript.json (Arabic- and English-aware).

Matching ignores case, punctuation, Arabic diacritics, alef/yaa/taa-marbuta variants and the
attached article (الـ / ال / بالـ / والـ), so "dashboard" also finds "الـdashboard".

Usage:
  python find_words.py <workdir> "ChatGPT"
  python find_words.py <workdir> "الذكاء الاصطناعي" --context 4
  python find_words.py <workdir> --at 1:15          # what is being said at 1:15?
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_json, parse_tc, tc  # noqa: E402

DIACRITICS = re.compile(r"[ً-ٰٟـ]")
PUNCT = re.compile(r"[^\w؀-ۿ]+", re.UNICODE)
PREFIXES = ("وبال", "بال", "وال", "فال", "كال", "لل", "ال")


def norm(t: str) -> str:
    t = DIACRITICS.sub("", t.lower())
    t = (t.replace("أ", "ا").replace("إ", "ا").replace("آ", "ا").replace("ى", "ي")
         .replace("ة", "ه").replace("ؤ", "و").replace("ئ", "ي"))
    t = PUNCT.sub("", t)
    for p in PREFIXES:
        if t.startswith(p) and len(t) > len(p) + 1:
            t = t[len(p):]
            break
    return t


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("workdir")
    ap.add_argument("term", nargs="?")
    ap.add_argument("--at", help="timecode: print the words around this moment")
    ap.add_argument("--context", type=int, default=6)
    a = ap.parse_args()
    words = load_json(Path(a.workdir) / "transcript.json")

    if a.at:
        t = parse_tc(a.at)
        k = min(range(len(words)), key=lambda j: abs(words[j]["start"] - t))
        lo, hi = max(0, k - a.context * 2), min(len(words), k + a.context * 2 + 1)
        print(f"around {tc(t)}:")
        for w in words[lo:hi]:
            mark = "  <<" if w["i"] == k else ""
            print(f"  w{w['i']:<5} {tc(w['start'])}–{tc(w['end'])}  {w['text']}{mark}")
        return

    if not a.term:
        sys.exit("give a term or --at")
    target = [norm(x) for x in a.term.split() if norm(x)]
    keys = [norm(w["text"]) for w in words]
    hits = 0
    for k in range(len(words) - len(target) + 1):
        if all(target[j] and (keys[k + j] == target[j] or (len(target[j]) > 3 and target[j] in keys[k + j]))
               for j in range(len(target))):
            hits += 1
            first, last = words[k], words[k + len(target) - 1]
            lo, hi = max(0, k - a.context), min(len(words), k + len(target) + a.context)
            ctx = " ".join(w["text"] for w in words[lo:hi])
            print(f"w{first['i']}–w{last['i']}  {tc(first['start'])}→{tc(last['end'])}  "
                  f"(start={first['start']:.2f}s)  …{ctx}…")
    if not hits:
        print("no match — try a shorter form, or check transcript.txt (Whisper may have spelled it differently)")


if __name__ == "__main__":
    main()
