#!/usr/bin/env python3
"""Check, render, tag, QA: the reel as a 1080x1920 MP4 next to the reel folder, plus a review page.

  python render.py <reel>             final render (refuses while AI placeholders remain)
  python render.py <reel> --draft     quick low-quality render, placeholders allowed
  python render.py <reel> --gpu       hardware encode where available
  python render.py <reel> --from <mp4> --project <folder>
                                      finish a render SYRA Studio made of the reel's project (SKILL.md ->
                                      Working in SYRA Studio): the same mix, tags, QA and review page
  python render.py <reel> --from <mp4> --keep-audio
                                      the same, keeping the sound SYRA Studio rendered (it was changed in the app)

Output: <reel>/<name>_vN.mp4 (never overwrites), <name>_vN_review.html (pin notes at moments),
qa/report.json + qa/sheet.png. A final render that passes QA records its motion-graphics treatments in
memory/history.jsonl so later reels are warned off repeating them.
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_config, load_json  # noqa: E402
from memory import append_history  # noqa: E402

HERE = Path(__file__).resolve().parent


def npx() -> str:
    p = shutil.which("npx") or shutil.which("npx.cmd")
    if not p:
        sys.exit("[error] npx not found — install Node.js 22+")
    return p


def call(cmd: list[str]) -> int:
    print("[render] $ " + " ".join(cmd))
    return subprocess.call(cmd)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("workdir")
    ap.add_argument("--draft", action="store_true")
    ap.add_argument("--gpu", action="store_true")
    # 4 parallel capture workers rendered a 33 s reel in 1m06 instead of 1m45 (1 worker), frame-identical
    ap.add_argument("--workers", default=str(load_config().get("render", {}).get("workers", 4)))
    ap.add_argument("--skip-check", action="store_true")
    ap.add_argument("--from", dest="source", default="", help="an MP4 SYRA Studio rendered: finish it instead of rendering")
    ap.add_argument("--project", default="", help="with --from: the SYRA Studio project it was rendered from (its audio)")
    ap.add_argument("--keep-audio", action="store_true",
                    help="with --from: keep the render's own sound (changed in SYRA Studio, which brings it to -14 LUFS)")
    a = ap.parse_args()
    if a.keep_audio and not a.source:
        sys.exit("[error] --keep-audio only goes with --from")
    wd = Path(a.workdir).resolve()
    pub = wd / "public"
    if not (pub / "index.html").exists():
        sys.exit("[error] public/index.html missing — run build_reel.py first")
    rep = load_json(wd / "build_report.json")
    if rep.get("controls_at"):
        sys.exit(f"[error] this is a QA build (every control at its {rep['controls_at']}) — run build_reel.py again "
                 "without --controls before rendering")
    if rep.get("placeholders") and not a.draft and not a.source:
        sys.exit(f"[error] {rep['placeholders']} AI beat(s) still use placeholders — ingest the clips and run build_reel.py "
                 "without --draft, or render with --draft")
    if not a.skip_check and not a.source:
        rc = call([npx(), "hyperframes", "check", str(pub)])
        if rc != 0:
            sys.exit("[render] `hyperframes check` reported errors — fix them before rendering")
    n = 1
    while (wd / f"{wd.name}_v{n}{'_draft' if a.draft else ''}.mp4").exists():
        n += 1
    out = wd / f"{wd.name}_v{n}{'_draft' if a.draft else ''}.mp4"
    raw = out.with_name(out.stem + "_raw.mp4")
    if a.source:
        # SYRA Studio rendered it (in the project's renders/ folder, which stays as it is): only finish it here.
        raw = Path(a.source).resolve()
        if not raw.exists():
            sys.exit(f"[error] {raw} not found")
        if a.project:
            pub = Path(a.project).resolve()
    else:
        cmd = [npx(), "hyperframes", "render", str(pub), "-o", str(raw), "--fps", str(int(rep["fps"])),
               "--quality", "draft" if a.draft else "looks", "--workers", a.workers]
        if a.gpu:
            cmd += ["--gpu", "--video-bitrate", "20M"]
        if call(cmd) != 0 or not raw.exists():
            sys.exit("[error] render failed — try --workers 2, and run `npx hyperframes doctor`")
    # the renderer re-mixes audio (and loses level) and leaves colour tags unknown: put the exact mix back on
    # the picture and tag BT.709, both lossless for the video
    audio = pub / rep.get("audio", "audio/mix.wav")
    length = rep["duration"]
    if a.source:
        # its own length: the person may have changed the reel's length in SYRA Studio
        length = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0",
                                       str(raw)], capture_output=True, text=True, check=True).stdout.strip())
    # --keep-audio: the sound was changed in SYRA Studio (a sound effect, a level, ducking), so its render's sound stays
    if a.keep_audio:
        sound = ["-map", "0:v:0", "-map", "0:a:0", "-c:a", "copy"]
    else:
        sound = ["-i", str(audio), "-map", "0:v:0", "-map", "1:a:0", "-c:a", "aac", "-b:a", "256k", "-ar", "48000"]
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(raw), *sound, "-c:v", "copy", "-t", f"{length:.3f}",
                    "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", "tv",
                    "-movflags", "+write_colr+faststart", str(out)], check=True)
    if not a.source:
        raw.unlink(missing_ok=True)
    print(f"[render] wrote {out}")
    rc = call([sys.executable, str(HERE / "qa_reel.py"), str(wd), str(out)])
    call([sys.executable, str(HERE / "make_review_page.py"), str(out)])
    (wd / "last_render.txt").write_text(str(out), encoding="utf-8")
    if rc != 0:
        sys.exit("[render] QA found hard failures — fix before showing anyone")
    if not a.draft:
        k = append_history(wd.name, rep.get("mg", []))
        if k:
            print(f"[render] recorded {k} motion-graphics treatment(s) in memory/history.jsonl")


if __name__ == "__main__":
    main()
