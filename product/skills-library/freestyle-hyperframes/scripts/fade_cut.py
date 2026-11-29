"""Soften where a stock photo cuts the forearm: fade alpha toward the photo's right and bottom edges.
usage: fade_cut.py <in.png> <out.png> [fade_px]"""
import sys
import cv2
import numpy as np

src, out = sys.argv[1], sys.argv[2]
f = float(sys.argv[3]) if len(sys.argv) > 3 else 200
im = cv2.imread(src, cv2.IMREAD_UNCHANGED)
h, w = im.shape[:2]
yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
dist = np.minimum((w - 1) - xx, (h - 1) - yy)          # distance to the cut edges
k = np.clip(dist / f, 0, 1)
k = k * k * (3 - 2 * k)                                  # smoothstep
im[:, :, 3] = (im[:, :, 3].astype(np.float64) * k).astype(np.uint8)
cv2.imwrite(out, im)
print(f"wrote {out}")
