#!/usr/bin/env python3
"""Fetch the REAL logo of a tool/brand the speaker names, as a local SVG for the composition.

Never redraw a logo by hand. Order tried:
  1. svgl.app          (official full-colour SVGs, light/dark variants)
  2. simple-icons      (single-colour official marks, filled with the brand colour)
  3. hyperframes media-use resolve --type logo   (if the HyperFrames CLI is installed)
If all fail, the script says so — ask the user for the file and drop it in public/logos/.

Usage:
  python fetch_logo.py <workdir> "ChatGPT" "CapCut" "Notion"
  python fetch_logo.py <workdir> "Claude" --variant dark      # for dark backgrounds
Writes <workdir>/public/logos/<slug>.svg and logos/manifest.json.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_json, save_json  # noqa: E402

UA = {"User-Agent": "animate-whiteboard-skill/1.0 (+logo fetch)"}


def get(url: str, timeout: int = 20) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return r.read()


def slugify(name: str) -> str:
    s = name.lower().replace("+", "plus").replace(".", "dot").replace("&", "and")
    return re.sub(r"[^a-z0-9]", "", s)


def file_slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "logo"


def try_svgl(name: str, variant: str) -> tuple[bytes, str] | None:
    try:
        data = json.loads(get(f"https://api.svgl.app?search={urllib.parse.quote(name)}"))
    except Exception:
        return None
    if not isinstance(data, list) or not data:
        return None
    exact = [d for d in data if d.get("title", "").lower() == name.lower()]
    item = (exact or data)[0]
    route = item.get("route")
    if isinstance(route, dict):
        route = route.get("dark" if variant == "dark" else "light") or next(iter(route.values()))
    if not route:
        return None
    try:
        return get(route), f"svgl:{item.get('title')}"
    except Exception:
        return None


_SI_DATA = None


def try_simple_icons(name: str) -> tuple[bytes, str] | None:
    global _SI_DATA
    slug = slugify(name)
    try:
        svg = get(f"https://cdn.jsdelivr.net/npm/simple-icons@latest/icons/{slug}.svg").decode("utf-8")
    except Exception:
        return None
    color = None
    try:
        if _SI_DATA is None:
            raw = json.loads(get("https://cdn.jsdelivr.net/npm/simple-icons@latest/data/simple-icons.json", 40))
            _SI_DATA = raw if isinstance(raw, list) else raw.get("icons", [])
        for icon in _SI_DATA:
            if slugify(icon.get("slug") or icon.get("title", "")) == slug or slugify(icon.get("title", "")) == slug:
                color = icon.get("hex")
                break
    except Exception:
        pass
    if color:
        svg = svg.replace("<svg ", f'<svg fill="#{color}" ', 1)
    return svg.encode("utf-8"), f"simple-icons:{slug}"


def try_hyperframes(name: str, workdir: Path) -> tuple[bytes, str] | None:
    npx = shutil.which("npx")
    if not npx:
        return None
    try:
        res = subprocess.run([npx, "hyperframes", "media-use", "resolve", "--type", "logo", "--entity", name,
                              "--intent", f"{name} logo", "--project", str(workdir)],
                             capture_output=True, text=True, timeout=120)
    except Exception:
        return None
    m = re.search(r"→\s*(\S+\.(?:svg|png))", res.stdout)
    if not m:
        return None
    p = (workdir / m.group(1)) if not Path(m.group(1)).is_absolute() else Path(m.group(1))
    return (p.read_bytes(), "hyperframes-media-use") if p.exists() else None


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("workdir")
    ap.add_argument("names", nargs="+")
    ap.add_argument("--variant", choices=["light", "dark"], default="light",
                    help="light = for light backgrounds (default), dark = for dark backgrounds")
    a = ap.parse_args()
    wd = Path(a.workdir).resolve()
    out_dir = wd / "public" / "logos"
    out_dir.mkdir(parents=True, exist_ok=True)
    man_path = out_dir / "manifest.json"
    manifest = load_json(man_path) if man_path.exists() else {}

    for name in a.names:
        got = try_svgl(name, a.variant) or try_simple_icons(name) or try_hyperframes(name, wd)
        if not got:
            print(f"[logo] NOT FOUND: {name} — ask the user for the logo file, save it as "
                  f"public/logos/{file_slug(name)}.svg (or .png)")
            continue
        data, source = got
        ext = ".png" if data[:4] == b"\x89PNG" else ".svg"
        dest = out_dir / f"{file_slug(name)}{ext}"
        dest.write_bytes(data)
        manifest[name] = {"file": f"logos/{dest.name}", "source": source, "variant": a.variant}
        print(f"[logo] {name} -> {dest.relative_to(wd)}  ({source})")
    save_json(man_path, manifest)


if __name__ == "__main__":
    main()
