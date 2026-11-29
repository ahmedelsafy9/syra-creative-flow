#!/usr/bin/env python3
"""Measure how different two frames are. A screening number, not a judgement.

    python compare_frames.py frames/clip01_last.png frames/clip02_first.png
    python compare_frames.py ref/logo_frame.png frames/clip03_t05.00.png --crop 0.55,0.05,0.4,0.3

--crop x,y,w,h takes fractions of the frame (0..1) and compares only that region: use it for the logo,
the face or the desk. Pixel numbers move with light and motion; a low number does not prove the same
person and a high one does not prove a different one. Look at the frames.
"""
import argparse
import json
import sys
from pathlib import Path

try:
    from PIL import Image, ImageChops, ImageStat
except ImportError:  # pragma: no cover
    raise SystemExit("Pillow is required: python -m pip install pillow")


def region(im, crop):
    if not crop:
        return im
    x, y, w, h = crop
    W, H = im.size
    return im.crop((int(x * W), int(y * H), int(min(1.0, x + w) * W), int(min(1.0, y + h) * H)))


def compare(path_a, path_b, crop=None):
    a = region(Image.open(path_a).convert("RGB"), crop)
    b = region(Image.open(path_b).convert("RGB"), crop)
    sizes = {"a": list(a.size), "b": list(b.size)}
    if a.size != b.size:
        b = b.resize(a.size)
    stat = ImageStat.Stat(ImageChops.difference(a, b))
    mean_abs = sum(stat.mean) / 3
    rms = sum(stat.rms) / 3
    # Structure: correlation of small greyscale versions, which ignores an overall brightness shift
    ga = list(a.convert("L").resize((64, 64)).tobytes())
    gb = list(b.convert("L").resize((64, 64)).tobytes())
    ma, mb = sum(ga) / len(ga), sum(gb) / len(gb)
    cov = sum((x - ma) * (y - mb) for x, y in zip(ga, gb))
    va = sum((x - ma) ** 2 for x in ga)
    vb = sum((y - mb) ** 2 for y in gb)
    corr = cov / (va * vb) ** 0.5 if va > 0 and vb > 0 else (1.0 if ga == gb else 0.0)
    brightness = mb - ma
    if mean_abs < 6 and corr > 0.97:
        reading = "very close"
    elif mean_abs < 18 and corr > 0.90:
        reading = "similar, some change"
    else:
        reading = "clearly different"
    return {
        "a": str(Path(path_a).resolve()), "b": str(Path(path_b).resolve()),
        "compared_sizes": sizes, "crop": crop,
        "mean_abs_channel_diff": round(mean_abs, 3),   # 0 identical … 255 opposite
        "rms_channel_diff": round(rms, 3),
        "structure_correlation": round(corr, 4),       # 1 same layout … 0 unrelated
        "brightness_shift": round(brightness, 2),      # + means b is brighter
        "reading": reading,
        "warning": "Screening only. Inspect the frames and the playback before giving a verdict.",
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("image_a", type=Path)
    ap.add_argument("image_b", type=Path)
    ap.add_argument("--crop", help="x,y,w,h as fractions of the frame")
    a = ap.parse_args()
    for p in (a.image_a, a.image_b):
        if not p.is_file():
            raise SystemExit(f"Not found: {p}")
    crop = None
    if a.crop:
        crop = [float(v) for v in a.crop.split(",")]
        if len(crop) != 4 or not all(0 <= v <= 1 for v in crop):
            raise SystemExit("--crop takes four fractions between 0 and 1: x,y,w,h")
    json.dump(compare(a.image_a, a.image_b, crop), sys.stdout, indent=2)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
