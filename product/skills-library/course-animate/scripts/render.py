#!/usr/bin/env python3
"""Check, render and QA in one go. Output lands at the lesson's output base (metadata.json -> output_base, set by
prepare.py: <course>/output/<lesson>) as <base>_vN.mp4, or next to the voiceover as <voiceover>_animated_vN.mp4 when
there is none. Never overwrites an earlier version. Plus a _review.html page for notes.

  python render.py <workdir>                 # check -> render (quality 'looks') -> qa -> review page
  python render.py <workdir> --draft         # fast low-quality render while iterating
  python render.py <workdir> --check-only    # just the HyperFrames gate (lint+layout+contrast+motion)
  python render.py <workdir> --gpu           # NVENC/QSV encode if available
  python render.py <workdir> --from <mp4>    # a render SYRA Studio made (SKILL.md -> Working in SYRA Studio):
                                             # copied next to the voiceover under the same name, then QA + review page

Requires Node 22+ and the HyperFrames CLI (`npx hyperframes`, fetched on first use).
"""
from __future__ import annotations

import argparse
import re
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import heavy_slot, load_config, load_json  # noqa: E402

HERE = Path(__file__).resolve().parent


def npx() -> str:
    p = shutil.which("npx") or shutil.which("npx.cmd")
    if not p:
        sys.exit("[error] npx not found — install Node.js 22+ (https://nodejs.org)")
    return p


def call(cmd: list[str], cwd: Path | None = None) -> int:
    print("[render] $ " + " ".join(cmd))
    return subprocess.call(cmd, cwd=str(cwd) if cwd else None)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("workdir")
    ap.add_argument("--draft", action="store_true")
    ap.add_argument("--check-only", action="store_true")
    ap.add_argument("--skip-check", action="store_true")
    ap.add_argument("--gpu", action="store_true")
    ap.add_argument("--workers", default="auto")
    ap.add_argument("--from", dest="source", default="", help="an MP4 SYRA Studio rendered: copy, QA and review it")
    a = ap.parse_args()
    wd = Path(a.workdir).resolve()
    pub = wd / "public"
    if not (pub / "index.html").exists():
        sys.exit("[error] public/index.html missing — run build_composition.py first")
    meta = load_json(wd / "metadata.json")
    fps = 30 if round(meta.get("fps", 30)) not in (24, 30, 60) else int(round(meta["fps"]))
    rep = load_json(wd / "build_report.json") if (wd / "build_report.json").exists() else {}
    if rep.get("controls_at") and not a.check_only:
        sys.exit(f"[error] this is a QA build (every control at its {rep['controls_at']}) — run build_composition.py "
                 "again without --controls before rendering")

    if not a.skip_check and not a.source:
        hero = load_json(wd / "build_report.json").get("hero_times", []) if (wd / "build_report.json").exists() else []
        cmd = [npx(), "hyperframes", "check", str(pub), "--snapshots"]
        if hero:
            cmd += ["--at", ",".join(f"{t:.2f}" for t in hero[:40])]
        with heavy_slot(wd, "check", int(load_config().get("parallel_checks", 3))):
            rc = call(cmd)
        if rc != 0:
            print("[render] `hyperframes check` reported errors — fix them (see its output / snapshots) before rendering.")
            sys.exit(rc)
    if a.check_only:
        return

    base = meta.get("output_base") or ""
    if base:
        # a lesson title may hold dots ("V1.2 Projection"): build the name from the whole base, never from .stem
        folder, stem = Path(base).parent, Path(base).name
    else:
        cut = Path(meta["path"])  # the voiceover: renders go next to it
        folder, stem = cut.parent, f"{cut.stem}_animated"
    folder.mkdir(parents=True, exist_ok=True)
    n = 1
    while True:
        out = folder / f"{stem}_v{n}{'_draft' if a.draft else ''}.mp4"
        if not out.exists():
            break
        n += 1
    if a.source:
        # SYRA Studio rendered it (it stays in the project's renders/ folder): a copy goes next to the voiceover.
        src = Path(a.source).resolve()
        if not src.exists():
            sys.exit(f"[error] {src} not found")
        shutil.copy2(src, out)
    else:
        cmd = [npx(), "hyperframes", "render", str(pub), "-o", str(out), "--fps", str(fps),
               "--quality", "draft" if a.draft else "looks", "--workers", a.workers]
        if a.gpu:
            cmd.append("--gpu")
        with heavy_slot(wd, "check", int(load_config().get("parallel_checks", 3))):
            rc = call(cmd)
        if rc != 0 or not out.exists():
            sys.exit(f"[error] render failed (exit {rc}). On Windows laptops try --workers 2; "
                     "run `npx hyperframes doctor` for missing render dependencies.")
    print(f"[render] wrote {out}")
    rc = call([sys.executable, str(HERE / "qa_render.py"), str(wd), str(out)])
    call([sys.executable, str(HERE / "make_review_page.py"), str(out)])
    (wd / "last_render.txt").write_text(str(out), encoding="utf-8")
    if rc != 0:
        sys.exit("[render] QA found hard failures — fix before showing the user.")


if __name__ == "__main__":
    main()
