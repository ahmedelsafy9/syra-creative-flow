"""Wrap a transparent hand PNG as a pen_file SVG for build_composition.py: the nib tip lands on (0,0).
usage: wrap_png_pen.py <in.png> <out.svg> <tip_x> <tip_y>"""
import base64, sys
import cv2

src, out, tx, ty = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
h, w = cv2.imread(src, cv2.IMREAD_UNCHANGED).shape[:2]
b64 = base64.b64encode(open(src, "rb").read()).decode("ascii")
svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="{-tx} {-ty} {w} {h}" width="{w}" height="{h}">
<!-- stock hand (cleanpng "Hand Holding Pen for Writing Purpose"), checkerboard removed; nib tip at (0,0) -->
<defs><filter id="wbh-shadow" x="-20%" y="-20%" width="140%" height="140%">
  <feDropShadow dx="22" dy="30" stdDeviation="14" flood-color="#000" flood-opacity="0.22"/></filter></defs>
<image x="{-tx}" y="{-ty}" width="{w}" height="{h}" filter="url(#wbh-shadow)" href="data:image/png;base64,{b64}"/>
</svg>
'''
open(out, "w", encoding="utf-8").write(svg)
print(f"wrote {out}: {w}x{h}, tip ({tx},{ty}), {len(svg)//1024} KB")
