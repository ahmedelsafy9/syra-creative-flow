"""Set or remove attributes on card elements by id, in one pass — for retiming cues after `sense`.

  python retime.py <workdir>/cards <spec.json>

spec.json (UTF-8, a BOM is fine):
  {"c03": {"c03-sara": {"data-anim-word": "56", "data-anim-duration": "0.6"},
           "c03-omar": {"data-anim-follow": null},          <- null removes that attribute
           "c03-old-piece": null}}                            <- null removes the whole element

Matches attributes in double or single quotes, and writes a value containing a double quote (JSON for
data-anim-props) in single quotes, so camera props can be edited too."""
import json, re, sys
from pathlib import Path

cards = Path(sys.argv[1])
spec = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8-sig"))
for cid, els in spec.items():
    f = cards / f"{cid}.html"
    s = f.read_text(encoding="utf-8")
    for eid, attrs in els.items():
        m = re.search(r'<(\w+)\b[^>]*\bid="' + re.escape(eid) + r'"[^>]*>', s)
        if not m:
            print(f"[retime] {cid}: #{eid} not found")
            continue
        tag, name = m.group(0), m.group(1)
        if attrs is None:
            if tag.endswith("/>"):
                s = s[:m.start()] + s[m.end():]
            else:   # remove up to the matching close tag, counting nested tags of the same name
                depth, i = 1, m.end()
                for t in re.finditer(rf"<{name}\b[^>]*?(/?)>|</{name}>", s[m.end():]):
                    if t.group(0).startswith("</"):
                        depth -= 1
                    elif not t.group(1):
                        depth += 1
                    if depth == 0:
                        i = m.end() + t.end(); break
                s = s[:m.start()] + s[i:]
            print(f"[retime] {cid}: removed #{eid}")
            continue
        new = tag
        for k, v in attrs.items():
            pat = re.compile(r'\s' + re.escape(k) + r'=(?:"[^"]*"|\'[^\']*\')')
            if v is None:
                new = pat.sub("", new)
                continue
            q = "'" if '"' in str(v) else '"'
            attr = f" {k}={q}{v}{q}"
            if pat.search(new):
                new = pat.sub(lambda _m: attr, new, count=1)
            else:
                new = re.sub(r'(\s*/?>)$', lambda mm: attr + mm.group(1), new, count=1)
        s = s[:m.start()] + new + s[m.end():]
    f.write_text(s, encoding="utf-8")
print("[retime] done")
