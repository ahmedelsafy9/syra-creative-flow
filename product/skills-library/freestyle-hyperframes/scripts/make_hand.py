"""Turn a stock photo of a hand holding a pen into a pen_file for the board, in one go.

  python make_hand.py <photo.(png|webp|jpg)> <out_dir> [--fade 220] [--tip X,Y]

1. cutout_hand.py: removes a baked-in checkerboard / white background (light, neutral pixels touching the
   border, plus big enclosed holes), feathers the edge, reports the leftmost opaque point = pen tip
2. fade_cut.py: fades the arm out toward the photo's right / bottom edges, so a cut-off forearm never shows
   a hard edge on the board
3. wrap_png_pen.py: embeds the PNG in an SVG whose (0,0) is the pen tip, with a soft board shadow

The photo should show the pen tip pointing LEFT and the arm leaving to the lower-right (the classic
whiteboard hand). If the tip is not the leftmost pixel, pass --tip X,Y yourself (look at the image).
Writes <out_dir>/hand_final.png and <out_dir>/hand_stock.svg. Point storyboard board.pen_file at the SVG,
pen_rotate 0..10, pen_scale ~0.8 (16:9)."""
import argparse, re, subprocess, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("photo")
    ap.add_argument("out_dir")
    ap.add_argument("--fade", default="220")
    ap.add_argument("--tip", help="X,Y of the pen tip in the photo, if not the leftmost opaque pixel")
    a = ap.parse_args()
    out = Path(a.out_dir).resolve()
    out.mkdir(parents=True, exist_ok=True)
    src = Path(a.photo).resolve()
    png = out / "hand_src.png"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), str(png)], check=True)

    py = sys.executable
    r = subprocess.run([py, "-I", str(HERE / "cutout_hand.py"), str(png), str(out / "hand_cut.png")],
                       capture_output=True, text=True, check=True)
    print(r.stdout.strip())
    if a.tip:
        tx, ty = a.tip.split(",")
    else:
        m = re.search(r"x=(\d+) y=(\d+)", r.stdout)
        tx, ty = m.group(1), m.group(2)
    subprocess.run([py, "-I", str(HERE / "fade_cut.py"), str(out / "hand_cut.png"), str(out / "hand_final.png"), a.fade],
                   check=True)
    subprocess.run([py, "-I", str(HERE / "wrap_png_pen.py"), str(out / "hand_final.png"), str(out / "hand_stock.svg"),
                    str(max(1, int(tx))), ty], check=True)
    print(f"[hand] tip at ({tx},{ty}). Look at {out / 'hand_final.png'} on a light background before using it.")


if __name__ == "__main__":
    main()
