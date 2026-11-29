#!/usr/bin/env python
"""Procedural textures for a project (original material, no licence questions).

    python make-textures.py <project> [--size 1200] [--seed 7]

Writes <project>/assets/_studio/grain.png (animated film grain, tiled and jittered by the runtime's
"grain" effect) and paper.png (soft paper fibre for the "paper" effect, multiply blend).
Needs numpy and Pillow.
"""
import argparse, os
import numpy as np
from PIL import Image, ImageFilter

ap = argparse.ArgumentParser()
ap.add_argument('project')
ap.add_argument('--size', type=int, default=1200)
ap.add_argument('--seed', type=int, default=7)
a = ap.parse_args()
out = os.path.join(a.project, 'assets', '_studio')
os.makedirs(out, exist_ok=True)
rng = np.random.default_rng(a.seed)

# grain: mid-grey noise with a little clumping, so it reads as film rather than digital noise
n = a.size
g = rng.normal(0.5, 0.16, (n, n))
g = np.clip(g, 0, 1)
img = Image.fromarray((g * 255).astype(np.uint8), 'L').filter(ImageFilter.GaussianBlur(0.6))
img.convert('RGB').save(os.path.join(out, 'grain.png'), optimize=True)

# paper: low-frequency blotches + fine fibres, near white, for a multiply overlay
w, h = 1920, 1080
base = np.ones((h, w)) * 0.96
low = Image.fromarray((rng.random((h // 24, w // 24)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC).filter(ImageFilter.GaussianBlur(18))
base -= (np.asarray(low) / 255.0 - 0.5) * 0.06
fib = rng.random((h, w))
fib = Image.fromarray((fib * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))
base -= (np.asarray(fib) / 255.0 - 0.5) * 0.05
streak = Image.fromarray((rng.random((h, w // 3)) * 255).astype(np.uint8)).resize((w, h), Image.BILINEAR).filter(ImageFilter.BoxBlur(2))
base -= (np.asarray(streak) / 255.0 - 0.5) * 0.025
paper = np.clip(base, 0, 1)
rgb = np.stack([paper, paper * 0.985, paper * 0.95], axis=-1)
Image.fromarray((rgb * 255).astype(np.uint8), 'RGB').save(os.path.join(out, 'paper.png'), optimize=True)
print(f'[textures] {out}/grain.png ({n}x{n}), paper.png ({w}x{h})')
