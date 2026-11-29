"""Build a freestyle board with animate-whiteboard and the video's own design, then sense it.

  python build.py <workdir> [--design-dir DIR] [--no-sense] [--all-warnings]

1. splits every multi-part pen-drawn path in cards/*.html into a <g> of single strokes (whiteboard.js reveals a
   path with one dash pattern, so "M..M.." paths would grow all their parts at once)
2. runs animate-whiteboard's build_composition.py with --design-dir (default: <workdir>/design, made by setup.py)
3. runs wb_browser.mjs sense and prints what matters: rushed drawings, late starts, text on text.
   "pen outside the frame" is always high with a big hand graphic and is hidden; --all-warnings shows it all."""
import argparse, re, subprocess, sys
from pathlib import Path

SKILL = Path(__file__).resolve().parent.parent
AW = SKILL.parent / "animate-whiteboard"
sys.path.insert(0, str(Path(__file__).resolve().parent))
from split_subpaths import fix  # noqa: E402

NOISE = re.compile(r"starts 0\.[0-4]\ds after|outside the safe area|pen outside the frame|pen jumps|is not in the design system")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("workdir")
    ap.add_argument("--design-dir")
    ap.add_argument("--no-sense", action="store_true")
    ap.add_argument("--all-warnings", action="store_true")
    a = ap.parse_args()
    wd = Path(a.workdir).resolve()
    design = Path(a.design_dir).resolve() if a.design_dir else wd / "design"
    if not (design / "tokens.css").exists():
        raise SystemExit(f"[error] no built design in {design} — run setup.py, then design.py build --design-dir \"{design}\"")

    n = 0
    for card in sorted((wd / "cards").glob("*.html")):
        s, k = fix(card.read_text(encoding="utf-8"))
        if k:
            card.write_text(s, encoding="utf-8")
            n += k
    if n:
        print(f"[freestyle] split {n} multi-part path(s) into stroke groups")

    r = subprocess.run([sys.executable, str(AW / "scripts" / "build_composition.py"), str(wd), "--design-dir", str(design)],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    out = [l for l in (r.stdout + r.stderr).splitlines() if a.all_warnings or not NOISE.search(l)]
    print("\n".join(out))
    if r.returncode or a.no_sense:
        sys.exit(r.returncode)

    r = subprocess.run(["node", str(AW / "scripts" / "wb_browser.mjs"), "sense", str(wd)],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    lines = (r.stdout + r.stderr).splitlines()
    shown = [l for l in lines if a.all_warnings or not NOISE.search(l)]
    print("\n".join(shown) if shown else "[sense] clean")


if __name__ == "__main__":
    main()
