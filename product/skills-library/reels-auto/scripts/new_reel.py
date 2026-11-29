#!/usr/bin/env python3
"""Start a reel: one folder holding everything for it, the VO transcribed word by word.

  python new_reel.py <script.md|.txt> <voiceover.wav|.mp3|.m4a> [--name reel-01] [--out DIR] [--glossary "A,B"]

Creates <out>/<name>/ (default: next to the script, named after it):
  script.md            the written reel, as given: a recommendation, not the truth
  vo/original.wav      the voiceover (48 kHz): the ONLY source of truth for what is said
  transcript.json/.txt the VO word by word with times (Arabic, English or mixed)
  reel.json            a skeleton plan for you to fill in (see references/reel-json.md)
  cards/ inserts/ sound/  empty folders for motion graphics, the human's AI clips, sound files
"""
from __future__ import annotations

import argparse
import re
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_brand, load_config, probe, require_bin, save_json  # noqa: E402

HERE = Path(__file__).resolve().parent


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("script")
    ap.add_argument("vo")
    ap.add_argument("--name")
    ap.add_argument("--out")
    ap.add_argument("--brand")
    ap.add_argument("--glossary", default="")
    ap.add_argument("--no-transcribe", action="store_true")
    a = ap.parse_args()
    require_bin("ffmpeg")
    cfg = load_config()
    script, vo = Path(a.script).resolve(), Path(a.vo).resolve()
    for p in (script, vo):
        if not p.exists():
            sys.exit(f"[error] {p} not found")
    name = a.name or re.sub(r"[^\w-]+", "-", script.stem.lower()).strip("-") or "reel"
    wd = (Path(a.out).resolve() if a.out else script.parent) / name
    if (wd / "reel.json").exists():
        sys.exit(f"[error] {wd} already holds a reel — pick another --name, or continue working in it")
    for sub in ("vo", "cards", "inserts", "sound", "public"):
        (wd / sub).mkdir(parents=True, exist_ok=True)
    shutil.copy2(script, wd / "script.md")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(vo), "-vn", "-ar", "48000", "-ac", "2",
                    "-c:a", "pcm_s16le", str(wd / "vo" / "original.wav")], check=True)
    info = probe(wd / "vo" / "original.wav")
    brand = a.brand or cfg.get("brand", "syra")
    b = load_brand(brand)
    save_json(wd / "metadata.json", {"name": name, "script": str(script), "vo_source": str(vo),
                                     "vo_duration": info["duration"], "brand": brand})
    skeleton = {
        "title": "", "brand": brand, "light": 0.5, "accent": None, "show_brand": False,
        "constraints": [],
        "timing": {"lead_in": 0.25, "tail": 0.0, "pauses": []},
        "beats": [],
        "closing": {"transition": "fade", "at_word": None, "hold": b["closing"].get("image_hold_s", b["closing"]["min_hold_s"])},
        "sound": {"bed": dict(b["sound"]["default_bed"]), "file": None, "events": [], "silence": []},
    }
    save_json(wd / "reel.json", skeleton)
    print(f"[reel] {wd}  (VO {info['duration']:.2f}s, brand {b['name']})")
    if a.no_transcribe:
        return
    gl = ",".join([g for g in cfg.get("glossary", []) if g] + [g for g in a.glossary.split(",") if g.strip()])
    cmd = [sys.executable, str(HERE / "transcribe.py"), str(wd / "vo" / "original.wav"), "--workdir", str(wd)]
    if gl:
        cmd += ["--glossary", gl]
    rc = subprocess.call(cmd)
    if rc != 0:
        sys.exit("[error] transcription failed — see above (run doctor.py or setup.py)")
    print(f"[reel] next: read {wd / 'script.md'} (recommendation) and {wd / 'transcript.txt'} (truth), "
          "then write reel.json — see SKILL.md, Stage A")


if __name__ == "__main__":
    main()
