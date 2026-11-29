#!/usr/bin/env python3
"""Check, render and QA in one go. Output lands NEXT TO THE VOICE FILE as <source>_whiteboard_vN.mp4
(never overwrites an earlier version), plus <source>_whiteboard_vN_review.html for notes.

  python render.py <workdir>                 # measure -> check -> render (quality 'looks') -> qa -> review page
  python render.py <workdir> --draft         # fast low-quality render while iterating
  python render.py <workdir> --check-only    # just the measuring and the HyperFrames gate
  python render.py <workdir> --verify        # render twice and compare the frames (compare_renders.py)
  python render.py <workdir> --gpu           # NVENC/QSV encode if available

Requires Node 22+ and HyperFrames in the skill folder (`npm install` there).
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import hyperframes, load_json, node, tc  # noqa: E402

HERE = Path(__file__).resolve().parent


def call(cmd: list[str], cwd: Path | None = None) -> int:
    print("[render] $ " + " ".join(cmd))
    return subprocess.call(cmd, cwd=str(cwd) if cwd else None)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("workdir")
    ap.add_argument("--draft", action="store_true")
    ap.add_argument("--check-only", action="store_true")
    ap.add_argument("--skip-check", action="store_true")
    ap.add_argument("--verify", action="store_true")
    ap.add_argument("--gpu", action="store_true")
    ap.add_argument("--workers", default="auto")
    a = ap.parse_args()
    wd = Path(a.workdir).resolve()
    pub = wd / "public"
    if not (pub / "index.html").exists():
        sys.exit("[error] public/index.html missing — run build_composition.py first")
    meta = load_json(wd / "metadata.json")
    rep = load_json(wd / "build_report.json") if (wd / "build_report.json").exists() else {}
    fps = int(rep.get("fps", 30))
    if rep.get("controls_at") and not a.check_only:
        sys.exit(f"[error] this is a QA build (every control at its {rep['controls_at']}) — run build_composition.py "
                 "again without --controls before rendering")

    if not a.skip_check:
        rc = call([node(), str(HERE / "wb_browser.mjs"), "sense", str(wd)])
        if rc != 0:
            sys.exit("[render] the board does not load — fix that before rendering.")
        cmd = hyperframes("check", str(pub), "--snapshots")
        hero = rep.get("hero_times", [])
        if hero:
            cmd += ["--at", ",".join(f"{t:.2f}" for t in hero[:40])]
        rc = call(cmd)
        if rc != 0:
            print("[render] `hyperframes check` reported errors — fix them (see its output / snapshots) before rendering.")
            sys.exit(rc)
    if a.check_only:
        return

    src = Path(meta["path"])
    n = 1
    while True:
        out = src.with_name(f"{src.stem}_whiteboard_v{n}{'_draft' if a.draft else ''}.mp4")
        if not out.exists():
            break
        n += 1
    cmd = hyperframes("render", str(pub), "-o", str(out), "--fps", str(fps),
                      "--quality", "draft" if a.draft else "looks", "--workers", a.workers)
    if a.gpu:
        cmd.append("--gpu")
    rc = call(cmd)
    if rc != 0 or not out.exists():
        sys.exit(f"[error] render failed (exit {rc}). On Windows laptops try --workers 2; "
                 "run the HyperFrames doctor for missing render dependencies.")
    print(f"[render] wrote {out}")
    rc = call([sys.executable, str(HERE / "qa_render.py"), str(wd), str(out)])
    call([sys.executable, str(HERE / "make_review_page.py"), str(out)])
    (wd / "last_render.txt").write_text(str(out), encoding="utf-8")
    if a.verify:
        second = out.with_name(out.stem + "_verify.mp4")
        cmd[cmd.index("-o") + 1] = str(second)
        if call(cmd) == 0 and second.exists():
            rc2 = call([sys.executable, str(HERE / "compare_renders.py"), str(out), str(second)])
            second.unlink(missing_ok=True)
            if rc2 != 0:
                print("[render] two renders of the same board differ more than the tolerance — see above.")
    if rc != 0:
        sys.exit("[render] QA found hard failures — fix before showing the user.")
    print(f"[render] done, {tc(meta['duration'])} of voice.")


if __name__ == "__main__":
    main()
