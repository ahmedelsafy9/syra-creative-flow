"""Snapshot finished scenes into small images, for a recap / journey-map outro that shows the real boards.

  python tiles.py <workdir> 11.9,18.9,27.7,... [--width 640]

Renders a still at each time (wb_browser.mjs stills, no video render), saves them as public/tiles/t01.jpg, t02.jpg …
in that order, and writes qa/tiles_preview.png (all tiles in one image) to look at. Pick each time when its scene
is finished and before the camera starts to leave it (not during a pan), and when the pen is not drawing.
In the outro card, reference them as <img src="tiles/t01.jpg">. Re-run it whenever a scene changes."""
import argparse, json, math, subprocess
from pathlib import Path

SKILL = Path(__file__).resolve().parent.parent
AW = SKILL.parent / "animate-whiteboard"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("workdir")
    ap.add_argument("times")
    ap.add_argument("--width", type=int, default=640)
    a = ap.parse_args()
    wd = Path(a.workdir).resolve()
    times = [float(t) for t in a.times.split(",") if t.strip()]
    subprocess.run(["node", str(AW / "scripts" / "wb_browser.mjs"), "stills", str(wd), "--at", ",".join(f"{t}" for t in times)],
                   capture_output=True)
    out = wd / "public" / "tiles"
    out.mkdir(parents=True, exist_ok=True)
    sb = json.loads((wd / "storyboard.json").read_text(encoding="utf-8")).get("canvas", {})
    cw, ch = sb.get("width", 1920), sb.get("height", 1080)
    h = round(a.width * ch / cw)        # keep the canvas's own shape (9:16 tiles for a vertical video)
    h -= h % 2
    made = []
    for i, t in enumerate(times, 1):
        src = wd / "qa" / "stills" / f"{t:07.2f}.png"
        if not src.exists():
            print(f"[tiles] missing still at {t}s — is the board built?")
            continue
        dst = out / f"t{i:02d}.jpg"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-vf", f"scale={a.width}:{h}", "-q:v", "3", str(dst)], check=True)
        made.append(dst)
    if made:
        cols = 4
        rows = math.ceil(len(made) / cols)
        pw, ph = (320, 180) if cw >= ch else (180, 320)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(out / "t%02d.jpg"), "-vf", f"scale={pw}:{ph},tile={cols}x{rows}",
                        "-frames:v", "1", str(wd / "qa" / "tiles_preview.png")], check=True)
    print(f"[tiles] {len(made)} tile(s) in {out}; preview: {wd / 'qa' / 'tiles_preview.png'}")


if __name__ == "__main__":
    main()
