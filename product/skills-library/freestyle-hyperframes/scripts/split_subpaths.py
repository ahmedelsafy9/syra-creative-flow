"""Rewrite every pen-drawn <path> whose d has several subpaths (M ... M ...) into a <g> of single-subpath paths.
whiteboard.js reveals a path with one dash pattern, and SVG restarts dashes at each subpath, so a multi-M path
would show all its parts growing at once. A pen-drawn <g> draws its children in order instead."""
import re, sys
from pathlib import Path

PATH = re.compile(r'<path\b(?P<attrs>[^>]*?)\sd="(?P<d>[^"]*)"(?P<rest>[^>]*?)/>', re.S)

def fix(markup: str) -> tuple[str, int]:
    n = 0
    def rep(m):
        nonlocal n
        attrs, d, rest = m.group("attrs"), m.group("d"), m.group("rest")
        whole = attrs + rest
        if 'data-anim="pen-draw"' not in whole:
            return m.group(0)
        subs = [s.strip() for s in re.split(r"(?=[Mm])", d) if s.strip()]
        if len(subs) < 2:
            return m.group(0)
        n += 1
        # stroke/fill style stays on the group (inherited); the children only carry geometry
        g_attrs = re.sub(r"\s+", " ", whole).strip()
        kids = "".join(f'<path d="{s}"/>' for s in subs)
        return f"<g {g_attrs}>{kids}</g>"
    return PATH.sub(rep, markup), n

if __name__ == "__main__":
  for f in sys.argv[1:]:
      p = Path(f)
      s, n = fix(p.read_text(encoding="utf-8"))
      if n:
          p.write_text(s, encoding="utf-8")
      print(f"{p.name}: split {n} path(s)")
