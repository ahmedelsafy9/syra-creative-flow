"""Prepare an animate-whiteboard work dir for a freestyle video: the pen hand, a design, a storyboard skeleton.

  python setup.py <workdir> [--format 16:9|9:16|1:1] [--hand stock|vector] [--style new|<preset>] [--force]

--style new      (default) writes <workdir>/design/tokens.json as a template for YOU to fill with a style invented
                 for this video, then build it:  python <AW>/scripts/design.py build --design-dir <workdir>/design
--style <preset> copies a ready style from assets/styles/<preset>/ (already built: tokens.css + fonts).
                 Presets: see the folders in assets/styles/ (e.g. zedny, editorial-night).

The design never touches <AW>/design, so the user's default animate-whiteboard look stays as it is.
Run it after the work dir exists (animate-whiteboard's transcribe.py / prepare.py create it)."""
import argparse, json, shutil
from pathlib import Path

SKILL = Path(__file__).resolve().parent.parent
STYLES = SKILL / "assets" / "styles"

CANVAS = {
    "16:9": ({"format": "16:9", "width": 1920, "height": 1080, "fps": 30}, "none", 0.8),
    "9:16": ({"format": "9:16", "width": 1080, "height": 1920, "fps": 30}, {"top": 180, "bottom": 260, "left": 60, "right": 60}, 0.8),
    "1:1": ({"format": "1:1", "width": 1080, "height": 1080, "fps": 30}, "none", 0.7),
}
HANDS = {"stock": ("hand_stock.svg", 8), "vector": ("hand_vector.svg", -28)}   # file in assets/hand, rotation that suits it


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("workdir")
    ap.add_argument("--format", choices=list(CANVAS), default="16:9")
    ap.add_argument("--hand", choices=list(HANDS), default="stock")
    ap.add_argument("--style", default="new", help="'new' or a preset folder name in assets/styles/")
    ap.add_argument("--force", action="store_true", help="overwrite an existing storyboard.json / design")
    a = ap.parse_args()

    wd = Path(a.workdir).resolve()
    if not wd.exists():
        raise SystemExit(f"[error] {wd} does not exist — run animate-whiteboard's transcribe.py first")
    for d in ("assets", "sketches", "cards"):
        (wd / d).mkdir(exist_ok=True)

    hand_file, rot = HANDS[a.hand]
    shutil.copy2(SKILL / "assets" / "hand" / hand_file, wd / "assets" / hand_file)

    design = wd / "design"
    if a.style == "new":
        design.mkdir(exist_ok=True)
        tj = design / "tokens.json"
        if tj.exists() and not a.force:
            print(f"[setup] kept the existing {tj.name}")
        else:
            tpl = json.loads((STYLES / "editorial-night" / "tokens.json").read_text(encoding="utf-8"))
            tpl["name"] = "NEW STYLE for this video: replace every value below"
            tpl["notes"] = "Write the style's rules here (what each colour means, what never to do). Follow them in every card."
            tj.write_text(json.dumps(tpl, ensure_ascii=False, indent=2), encoding="utf-8")
            print(f"[setup] wrote a style template: {tj}")
        print(f"[setup] invent the style, fill tokens.json, then: python <AW>/scripts/design.py build --design-dir \"{design}\"")
    else:
        src = STYLES / a.style
        if not (src / "tokens.css").exists():
            raise SystemExit(f"[error] no built preset '{a.style}' in {STYLES} — presets: {', '.join(p.name for p in STYLES.iterdir() if p.is_dir())}")
        if design.exists() and not a.force:
            print(f"[setup] kept the existing design/ (use --force to replace it with '{a.style}')")
        else:
            if design.exists():
                shutil.rmtree(design)
            shutil.copytree(src, design)
            print(f"[setup] copied style preset '{a.style}' to design/")

    sb_path = wd / "storyboard.json"
    if sb_path.exists() and not a.force:
        shutil.copy2(sb_path, wd / "storyboard.before_setup.json")
        print("[setup] kept a copy of the existing storyboard as storyboard.before_setup.json")
    canvas, safe, pen_scale = CANVAS[a.format]
    sb = {
        "version": 1,
        "canvas": canvas,
        "board": {
            "texture": "none", "ink": "clean", "wobble": 2,
            "draw_speed": 1900, "write_speed": 1400, "tail": 1.2,
            "safe_area": safe,
            "pen_file": f"assets/{hand_file}", "pen_rotate": rot, "pen_scale": pen_scale,
        },
        "cards": [],
    }
    sb_path.write_text(json.dumps(sb, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[setup] {wd.name}: {a.format}, {a.hand} hand, storyboard skeleton written (cards: [])")
    print(f"[setup] build with: python \"{SKILL / 'scripts' / 'build.py'}\" \"{wd}\"")


if __name__ == "__main__":
    main()
