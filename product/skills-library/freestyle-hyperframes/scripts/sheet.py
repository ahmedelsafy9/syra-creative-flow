"""Render stills of the built board and tile them into one contact sheet you can look at.

  python sheet.py <workdir> 5.9,21.0,33.0,45.0 [--out qa/sheet.png] [--cols 3]

Uses animate-whiteboard's wb_browser.mjs stills (no video render needed) and ffmpeg xstack. Cells keep the
canvas's own shape (16:9, 9:16 or 1:1), each labelled with its time when ffmpeg can find a font."""
import argparse, json, subprocess
from pathlib import Path

SKILL = Path(__file__).resolve().parent.parent
AW = SKILL.parent / "animate-whiteboard"
FONTS = ["C\\:/Windows/Fonts/arial.ttf", "/System/Library/Fonts/Supplemental/Arial.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"]


def size_of(png):
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", str(png)],
                       capture_output=True, text=True)
    s = json.loads(r.stdout)["streams"][0]
    return s["width"], s["height"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("workdir")
    ap.add_argument("times")
    ap.add_argument("--out", default="qa/sheet.png")
    ap.add_argument("--cols", type=int, default=0, help="default: 3 for landscape, 4 for portrait")
    a = ap.parse_args()
    wd = Path(a.workdir).resolve()
    times = [float(t) for t in a.times.split(",") if t.strip()]
    subprocess.run(["node", str(AW / "scripts" / "wb_browser.mjs"), "stills", str(wd), "--at",
                    ",".join(f"{t}" for t in times)], capture_output=True)
    files = [wd / "qa" / "stills" / f"{t:07.2f}.png" for t in times]
    files = [f for f in files if f.exists()]
    if not files:
        raise SystemExit("[error] no stills were written — is the board built?")
    w, h = size_of(files[0])
    long_side = 640 if w >= h else 560
    cw, chh = (long_side, round(long_side * h / w)) if w >= h else (round(long_side * w / h), long_side)
    cw, chh = cw - cw % 2, chh - chh % 2
    cols = a.cols or (3 if w >= h else 4)
    n, cols = len(files), min(cols, len(files))
    out = wd / a.out
    out.parent.mkdir(parents=True, exist_ok=True)

    def run(font):
        args, filt, layout = [], "", []
        for i, f in enumerate(files):
            args += ["-i", str(f)]
            label = f",drawtext=fontfile='{font}':text='{f.stem}':x=8:y=8:fontsize=22:fontcolor=red" if font else ""
            filt += f"[{i}:v]scale={cw}:{chh}{label}[v{i}];"
            r, c = divmod(i, cols)
            layout.append(f"{c * cw}_{r * chh}")
        if n == 1:
            fc = filt.rstrip(";").replace("[v0]", "")
        else:
            fc = f"{filt}{''.join(f'[v{i}]' for i in range(n))}xstack=inputs={n}:layout={'|'.join(layout)}:fill=gray"
        return subprocess.run(["ffmpeg", "-v", "error", "-y", *args, "-filter_complex", fc, str(out)], capture_output=True).returncode == 0

    font = next((f for f in FONTS if Path(f.replace("\\:", ":")).exists()), None)
    if not run(font) and not run(None):
        raise SystemExit("[error] ffmpeg could not tile the stills")
    print(f"[sheet] {out}")


if __name__ == "__main__":
    main()
