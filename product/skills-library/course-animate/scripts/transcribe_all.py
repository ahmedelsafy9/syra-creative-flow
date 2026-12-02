#!/usr/bin/env python3
"""Transcribe every lesson's voiceover, one after another, in the background (the GPU takes one at a time).

Run it as soon as course.json exists, in the background, and go on with the course style meanwhile:

  python transcribe_all.py <course folder>                 # every lesson without a raw transcript yet
  python transcribe_all.py <course folder> --lesson 3 7    # only these
  python transcribe_all.py <course folder> --force         # again, even when done

Each lesson goes to <lesson work dir>/raw/ (transcribe.py --raw: times are the voiceover's own). prepare.py moves
them onto the lesson's timeline later. Each lesson's script (its first ~600 characters) and the course glossary are
given to Whisper as a prompt, so names and terms come out spelled as written.

Progress: _course/transcribe.log (one line per lesson) and _course/transcribe.done when every lesson has finished.
A lesson that fails is logged and skipped; the others go on. Exit code 1 when any failed.
"""
from __future__ import annotations

import argparse
import datetime as _dt
import re
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_config, load_json, tc  # noqa: E402

HERE = Path(__file__).resolve().parent


def log(course_dir: Path, line: str) -> None:
    stamp = _dt.datetime.now().strftime("%H:%M:%S")
    with open(course_dir / "transcribe.log", "a", encoding="utf-8") as f:
        f.write(f"{stamp} {line}\n")
    print(f"[transcribe_all] {line}", flush=True)


def prompt_from(l: dict) -> str:
    p = l.get("script_text")
    if not p or not Path(p).exists():
        return ""
    text = Path(p).read_text(encoding="utf-8-sig", errors="replace").replace("\ufeff", "")
    text = re.sub(r"\s+", " ", text).strip()
    return text[:600]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("course")
    ap.add_argument("--lesson", type=int, nargs="*")
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args()
    course = Path(a.course).resolve()
    cd = course / "_course"
    c = load_json(cd / "course.json")
    py = load_config().get("python") or sys.executable
    (cd / "transcribe.done").unlink(missing_ok=True)
    lang = c.get("language") or "auto"
    glossary = ",".join(c.get("glossary") or [])
    failed = []
    t_all = time.time()
    todo = [l for l in c["lessons"] if not a.lesson or l["n"] in a.lesson]
    log(cd, f"start: {len(todo)} lessons, language={lang}")
    for l in todo:
        raw = Path(l["workdir"]) / "raw"
        if (raw / "transcript.json").exists() and not a.force:
            log(cd, f"{l['id']} already done")
            continue
        cmd = [py, str(HERE / "transcribe.py"), l["vo"], "--raw", "--workdir", str(raw), "--language", lang]
        if glossary:
            cmd += ["--glossary", glossary]
        pr = prompt_from(l)
        if pr:
            cmd += ["--prompt", pr]
        t0 = time.time()
        log(cd, f"{l['id']} transcribing {Path(l['vo']).name}")
        raw.mkdir(parents=True, exist_ok=True)
        with open(raw.parent / "transcribe.out.txt", "w", encoding="utf-8") as out:
            rc = subprocess.call(cmd, stdout=out, stderr=subprocess.STDOUT)
        if rc != 0 or not (raw / "transcript.json").exists():
            failed.append(l["id"])
            log(cd, f"{l['id']} FAILED (exit {rc}) — see {raw.parent / 'transcribe.out.txt'}")
            continue
        rep = load_json(raw / "transcript.report.json")
        log(cd, f"{l['id']} done in {time.time() - t0:.0f}s — {rep.get('words')} words, {tc(rep.get('duration', 0))}, "
                f"{len(rep.get('low_confidence_words', []))} low-confidence, {len(rep.get('suspicious', []))} suspicious")
    log(cd, f"finished in {time.time() - t_all:.0f}s" + (f" — FAILED: {', '.join(failed)}" if failed else ""))
    (cd / "transcribe.done").write_text("failed: " + ", ".join(failed) if failed else "ok", encoding="utf-8")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
