"""Move a starting CSS scale off a GSAP-animated div onto a static outer wrapper.

  python wrapcam.py <card.html> <id> <start_scale> [<id> <start_scale> ...]

<div ... id="X" style="transform:scale(S)" data-anim="morph-to" ... data-anim-props='{"scale":1.0}'> becomes
<div class="<same class>" style="transform:scale(S)"><div ... id="X" ... data-anim-props='{"scale":1/S}'> ... </div></div>"""
import re, sys
from pathlib import Path

f = Path(sys.argv[1])
s = f.read_text(encoding="utf-8")
args = sys.argv[2:]
for eid, sc in zip(args[0::2], args[1::2]):
    S = float(sc)
    m = re.search(r'<div\b[^>]*\bid="' + re.escape(eid) + r'"[^>]*>', s)
    if not m:
        print(f"[wrap] #{eid} not found"); continue
    tag = m.group(0)
    cls = re.search(r'class="([^"]*)"', tag)
    cls = cls.group(1) if cls else ""
    inner = re.sub(r'\s*style="transform:scale\([^)]*\)"', "", tag)
    inner = re.sub(r"\"scale\":\s*1(\.0)?", f"\"scale\":{1 / S:.4f}", inner)
    outer = f'<div class="{cls}" style="transform:scale({S})">'
    # find the matching </div> for the original tag
    depth, i = 1, m.end()
    for t in re.finditer(r'<div\b|</div>', s[m.end():]):
        depth += 1 if t.group(0) == '<div' else -1
        if depth == 0:
            i = m.end() + t.start(); break
    s = s[:m.start()] + outer + inner + s[m.end():i] + "</div></div>" + s[i + len("</div>"):]
    print(f"[wrap] #{eid}: outer scale {S}, inner to {1 / S:.4f}")
f.write_text(s, encoding="utf-8")
