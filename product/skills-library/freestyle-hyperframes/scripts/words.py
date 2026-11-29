"""List every word of a transcript, or refresh transcript.txt after correcting words in transcript.json.

  python -I -X utf8 words.py <workdir>/transcript.json              # prints i:word@seconds for every word
  python -I -X utf8 words.py <workdir>/transcript.json --write-txt  # rewrites transcript.txt from the corrected words

transcribe.py writes transcript.txt once; correcting `text` in transcript.json does not update it, so a stale
transcript.txt still shows the misheard words. --write-txt keeps its sentence lines and word ranges (S001 0:00.60→… |
w0–w11 | …) and replaces each line's text with the corrected words."""
import json, re, sys
from pathlib import Path

src = Path(sys.argv[1])
t = json.loads(src.read_text(encoding="utf-8"))
ws = t["words"] if isinstance(t, dict) else t

if "--write-txt" in sys.argv[2:]:
    txt = src.with_name("transcript.txt")
    out = []
    for line in txt.read_text(encoding="utf-8").splitlines():
        m = re.match(r"(S\d+ \S+ \| w(\d+)–w(\d+) \| )", line)
        if m:
            a, b = int(m.group(2)), int(m.group(3))
            line = m.group(1) + " ".join(w["text"].strip() for w in ws[a:b + 1])
        out.append(line)
    txt.write_text("\n".join(out) + "\n", encoding="utf-8")
    print(f"[words] rewrote {txt} from the corrected words")
else:
    print(" ".join(f"{i}:{w['text'].strip()}@{w['start']:.2f}" for i, w in enumerate(ws)))
