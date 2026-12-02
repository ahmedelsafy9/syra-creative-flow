#!/usr/bin/env python3
"""Turn a DESIGN.md (e.g. from Refero Styles) into tokens the composition uses.

  python design.py extract --style A [path/to/DESIGN.md]
      Lists every colour and font name found, with the line it came from, so you can fill
      styles/A/tokens.json faithfully. (DESIGN.md is free-form; mapping roles is your job.)

  python design.py build --style A
      Reads styles/A/tokens.json, downloads the fonts it names from Google Fonts as local woff2
      files (HyperFrames forbids remote URLs at render time), adds an Arabic companion font,
      checks contrast, and writes styles/A/tokens.css + styles/A/tokens.resolved.json.

Each style has its own tokens; every video of that style uses them. Run `build` once per style, and again
after changing its tokens.json (it needs internet only for the font download).
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_json, save_json, style_dir  # noqa: E402

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0 Safari/537.36")
HEX = re.compile(r"#(?:[0-9a-fA-F]{3}){1,2}\b|#[0-9a-fA-F]{8}\b")
RGB = re.compile(r"rgba?\([^)]+\)")
FONTLINE = re.compile(r"font|typeface|family|typography", re.I)

# Arabic companions by the feel of the Latin font. Used when tokens.json gives none.
ARABIC_COMPANIONS = {
    "geometric": "Tajawal",
    "rounded": "Baloo Bhaijaan 2",
    "humanist": "IBM Plex Sans Arabic",
    "grotesk": "IBM Plex Sans Arabic",
    "serif": "Noto Naskh Arabic",
    "display": "Cairo",
    "mono": "IBM Plex Sans Arabic",
}


# ------------------------------------------------------------------ extract
def extract(md_path: Path) -> None:
    text = md_path.read_text(encoding="utf-8")
    print(f"== colours in {md_path.name} ==")
    seen = set()
    for n, line in enumerate(text.splitlines(), 1):
        for m in list(HEX.finditer(line)) + list(RGB.finditer(line)):
            key = m.group(0).lower()
            if key in seen:
                continue
            seen.add(key)
            print(f"  {m.group(0):<24} L{n}: {line.strip()[:110]}")
    print(f"\n== font mentions ==")
    for n, line in enumerate(text.splitlines(), 1):
        if FONTLINE.search(line):
            print(f"  L{n}: {line.strip()[:140]}")
    print("\nNext: write the style's tokens.json (see references/design-system.md for the schema), "
          "then run `python design.py build --style <course>/_course/style`.")


# ------------------------------------------------------------------ contrast
def _lum(hex_color: str) -> float:
    h = hex_color.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))

    def ch(c):
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)


def contrast(a: str, b: str) -> float:
    la, lb = sorted((_lum(a), _lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


# ------------------------------------------------------------------ fonts
def google_css(family: str, weights: list[int]) -> str:
    fam = urllib.parse.quote_plus(family)
    w = ";".join(str(x) for x in sorted(set(weights)))
    url = f"https://fonts.googleapis.com/css2?family={fam}:wght@{w}&display=block"
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.read().decode("utf-8")
    except Exception as e:
        # some families only ship one weight — retry without the axis
        url = f"https://fonts.googleapis.com/css2?family={fam}&display=block"
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read().decode("utf-8")
        except Exception:
            raise RuntimeError(f"could not fetch '{family}' from Google Fonts — wrong name or no internet ({e})") from e


def download_family(family: str, weights: list[int], fonts_dir: Path) -> str:
    """Returns @font-face CSS pointing at local files (relative 'fonts/...')."""
    css = google_css(family, weights)
    slug = re.sub(r"[^A-Za-z0-9]+", "", family)
    out_blocks, n = [], 0
    for block in re.findall(r"@font-face\s*{[^}]+}", css):
        m = re.search(r"url\((https://[^)]+)\)", block)
        if not m:
            continue
        wt = re.search(r"font-weight:\s*(\d+)", block)
        name = f"{slug}-{wt.group(1) if wt else '400'}-{n:02d}.woff2"
        n += 1
        dest = fonts_dir / name
        if not dest.exists():
            req = urllib.request.Request(m.group(1), headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                dest.write_bytes(r.read())
        out_blocks.append(block.replace(m.group(0), f'url("fonts/{name}")'))
    if not out_blocks:
        raise RuntimeError(f"no woff2 files returned for {family}")
    return "\n".join(out_blocks)


def local_face(family: str, files: list[str], design_dir: Path) -> str:
    blocks = []
    for f in files:
        p = design_dir / f
        if not p.exists():
            raise RuntimeError(f"font file missing: {p}")
        wt = re.search(r"(100|200|300|400|500|600|700|800|900)", p.stem)
        fmt = {"woff2": "woff2", "woff": "woff", "ttf": "truetype", "otf": "opentype"}[p.suffix.lstrip(".").lower()]
        blocks.append(f'@font-face {{ font-family: "{family}"; src: url("fonts/{p.name}") format("{fmt}"); '
                      f'font-weight: {wt.group(1) if wt else 400}; font-display: block; }}')
    return "\n".join(blocks)


# ------------------------------------------------------------------ build
def build(design_dir: Path) -> None:
    tok_path = design_dir / "tokens.json"
    if not tok_path.exists():
        sys.exit(f"[error] {tok_path} missing. Run `design.py extract` and write it first.")
    tok = load_json(tok_path)
    fonts_dir = design_dir / "fonts"
    fonts_dir.mkdir(parents=True, exist_ok=True)
    c = tok["colors"]
    accents = c.get("accent", [])
    if isinstance(accents, str):
        accents = [accents]
    if not accents:
        sys.exit("[error] colors.accent needs at least one colour")
    while len(accents) < 5:
        accents.append(accents[len(accents) % max(1, len(accents))])
    support = c.get("support", [])
    if isinstance(support, str):
        support = [support]
    bad = [s for s in support + ([c["support_surface"]] if c.get("support_surface") else [])
           if not HEX.fullmatch(str(s))]
    if bad:
        sys.exit(f"[error] colors.support / support_surface must be hex colours: {bad}")

    fonts = tok.get("fonts", {})
    feel = tok.get("font_feel", "humanist")
    default_ar = ARABIC_COMPANIONS.get(feel, "IBM Plex Sans Arabic")
    roles = {
        "heading": fonts.get("heading", {"family": "Inter", "weights": [700, 800]}),
        "body": fonts.get("body", {"family": "Inter", "weights": [400, 600]}),
        "ar_heading": fonts.get("arabic_heading", {"family": default_ar, "weights": [700, 800]}),
        "ar_body": fonts.get("arabic_body", {"family": default_ar, "weights": [400, 500]}),
    }
    if "mono" in fonts:
        roles["mono"] = fonts["mono"]

    faces, done, problems = [], set(), []
    for role, spec in roles.items():
        fam, weights = spec["family"], spec.get("weights", [400, 700])
        key = (fam, tuple(weights))
        if key in done:
            continue
        done.add(key)
        try:
            if spec.get("files"):
                faces.append(local_face(fam, spec["files"], design_dir))
            else:
                faces.append(download_family(fam, weights, fonts_dir))
            print(f"[design] font ok: {fam} {weights} ({role})")
        except Exception as e:
            problems.append(f"{role}: {e}")
            print(f"[design] FONT PROBLEM {role}: {e}")

    def stack(latin: str, arabic: str, generic: str) -> str:
        return f'"{latin}", "{arabic}", {generic}'

    h_stack = stack(roles["heading"]["family"], roles["ar_heading"]["family"], "sans-serif")
    b_stack = stack(roles["body"]["family"], roles["ar_body"]["family"], "sans-serif")
    ar_h = f'"{roles["ar_heading"]["family"]}", "{roles["heading"]["family"]}", sans-serif'
    ar_b = f'"{roles["ar_body"]["family"]}", "{roles["body"]["family"]}", sans-serif'
    mono = f'"{roles["mono"]["family"]}", monospace' if "mono" in roles else "monospace"

    rad = tok.get("radius", {})
    motion = tok.get("motion", {})
    vars_ = {
        "--bg": c["bg"], "--surface": c.get("surface", c["bg"]), "--text": c["text"],
        "--muted": c.get("muted", c["text"]), "--stroke": c.get("stroke", c.get("muted", c["text"])),
        "--on-accent": c.get("on_accent", "#ffffff"),
        **{f"--accent-{i}": accents[i] for i in range(5)},
        # the subcategory's secondary palette: support colours for diagrams, charts, icons, highlights and secondary
        # cards (never the frame, never the hero). Exactly as many as given, no padding.
        **{f"--support-{i}": s for i, s in enumerate(support)},
        **({"--support-surface": c["support_surface"]} if c.get("support_surface") else {}),
        "--radius-card": f'{rad.get("card", 16)}px', "--radius-pill": f'{rad.get("pill", 999)}px',
        "--stroke-width": f'{tok.get("stroke_width", 2)}px',
        "--shadow": tok.get("shadow", "0 10px 30px rgba(0,0,0,.18)"),
        "--font-heading": h_stack, "--font-body": b_stack,
        "--font-ar-heading": ar_h, "--font-ar-body": ar_b, "--font-mono": mono,
    }
    css = ["/* generated by design.py build from tokens.json — do not hand-edit; edit tokens.json */",
           *faces, ":root {", *[f"  {k}: {v};" for k, v in vars_.items()], "}",
           # bidi helpers every card can use
           '.ar, [lang="ar"] { direction: rtl; unicode-bidi: isolate; font-family: ' + ar_b + "; "
           "letter-spacing: 0 !important; text-transform: none !important; line-height: 1.45; }",
           '.ar.h, [lang="ar"].h { font-family: ' + ar_h + "; }",
           '.en, [lang="en"] { direction: ltr; unicode-bidi: isolate; }',
           ".mixed { unicode-bidi: plaintext; }"]
    (design_dir / "tokens.css").write_text("\n".join(css) + "\n", encoding="utf-8")

    checks = {
        "text_on_bg": round(contrast(c["text"], c["bg"]), 2),
        "text_on_surface": round(contrast(c["text"], c.get("surface", c["bg"])), 2),
        **{f"accent_{i}_on_bg": round(contrast(accents[i], c["bg"]), 2) for i in range(5)},
        **{f"on_accent_on_accent_{i}": round(contrast(c.get("on_accent", "#ffffff"), accents[i]), 2)
           for i in range(5)},
        **{f"support_{i}_on_bg": round(contrast(s, c["bg"]), 2) for i, s in enumerate(support)},
        **{f"support_{i}_on_surface": round(contrast(s, c.get("surface", c["bg"])), 2) for i, s in enumerate(support)},
        **({"text_on_support_surface": round(contrast(c["text"], c["support_surface"]), 2)}
           if c.get("support_surface") else {}),
    }
    resolved = {
        "name": tok.get("name", "design"),
        "vars": vars_,
        "body_font_family": b_stack,
        "concrete_families": sorted({r["family"] for r in roles.values()}),
        "motion": {"ease": motion.get("ease", "power3.out"), "duration": motion.get("duration", 0.45),
                   "style": motion.get("style", "snappy")},
        "contrast": checks,
        "font_problems": problems,
    }
    save_json(design_dir / "tokens.resolved.json", resolved)
    low = {k: v for k, v in checks.items() if v < 3.0}
    print(f"[design] wrote tokens.css ({len(faces)} font groups) and tokens.resolved.json")
    if low:
        print(f"[design] low-contrast pairs (<3:1) — don't put text in these combos: {low}")
    if problems:
        print("[design] fix font problems: pick the closest Google Font in tokens.json, or drop the "
              "brand's .woff2/.ttf into the style's fonts/ and list them under fonts.<role>.files")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    e = sub.add_parser("extract")
    e.add_argument("design_md", nargs="?")
    e.add_argument("--style", required=True, help="the course style folder (<course>/_course/style)")
    b = sub.add_parser("build")
    b.add_argument("--style", required=True, help="the course style folder (<course>/_course/style)")
    a = ap.parse_args()
    dd = style_dir(a.style)
    dd.mkdir(parents=True, exist_ok=True)
    if a.cmd == "extract":
        extract(Path(a.design_md) if a.design_md else dd / "DESIGN.md")
    else:
        build(dd)


if __name__ == "__main__":
    main()
