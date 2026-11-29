"""Remove a baked-in checkerboard (white / light-grey squares) from a stock photo and write a transparent PNG.
Background = neutral, light pixels connected to the image border. Prints the pen-tip pixel (leftmost opaque point)."""
import sys
import cv2
import numpy as np

src, out = sys.argv[1], sys.argv[2]
im = cv2.imread(src, cv2.IMREAD_COLOR).astype(np.int16)
h, w = im.shape[:2]
mx, mn = im.max(axis=2), im.min(axis=2)
cand = ((mn >= 205) & (mx - mn <= 14)).astype(np.uint8)      # light and grey-ish: checkerboard + jpeg noise

# keep only candidate regions touching the border (so highlights inside the hand/pen stay)
n, lab = cv2.connectedComponents(cand, connectivity=4)
border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
areas = np.bincount(lab.ravel())
big = {i for i in range(1, n) if areas[i] > 400}           # enclosed checkerboard holes (e.g. between pen and fingers)
bg = np.isin(lab, list(border | big))

alpha = np.where(bg, 0, 255).astype(np.uint8)
# drop specks, close pinholes, then a 1px soft edge
alpha = cv2.morphologyEx(alpha, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
alpha = cv2.morphologyEx(alpha, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
alpha = cv2.erode(alpha, np.ones((2, 2), np.uint8))
alpha = cv2.GaussianBlur(alpha, (3, 3), 0)

# de-fringe: pull light halo pixels on the edge toward the inside colour
rgb = im.astype(np.uint8)
edge = (alpha > 0) & (alpha < 255)
inner = cv2.inpaint(rgb, (alpha < 250).astype(np.uint8) * 255, 3, cv2.INPAINT_TELEA)
rgb[edge] = inner[edge]

rgba = np.dstack([rgb, alpha])
cv2.imwrite(out, rgba)

ys, xs = np.where(alpha > 128)
i = xs.argmin()
print(f"size {w}x{h}; opaque {len(xs)} px; leftmost opaque point (pen tip) x={xs[i]} y={ys[i]}")
