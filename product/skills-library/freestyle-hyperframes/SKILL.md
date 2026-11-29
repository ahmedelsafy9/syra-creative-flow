---
name: freestyle-hyperframes
description: Turn a recorded voice (Arabic, English or mixed) into a hand-drawn animated explainer in ANY visual style - a real pen hand draws every scene on the word that says it, then colour, light, depth and camera moves bring it alive (HyperFrames to MP4 via the animate-whiteboard engine). The style is free, taken from the prompt's brief or imagination (a pasted creative brief, a mood, palette or brand, "cinematic", "retro poster", "chalkboard") or, when none is given, invented fresh for that script; presets exist (zedny, editorial-night). Use whenever someone wants a voice-over, lesson, book summary or story explained by drawings ("whiteboard video", "explainer from my voice", "draw this as I speak", "make it more creative", "the Zedny style"), wants a brief executed with a pen hand, or sends timed fix notes on such a video, even without saying "whiteboard". For motion graphics over talking-head video use animate; for primary-school quiz reels use voice-lesson-board.
---

# freestyle-hyperframes: a pen hand, and any style you can imagine

The engine is `animate-whiteboard` (transcribe → storyboard → cards → build → render → QA, plus the notes loop).
This skill keeps **one constant, the pen hand**, and frees everything else: each video gets its own visual world,
designed from the prompt or invented for the script. It adds style presets, creative direction, the techniques
that make flat boards feel cinematic (layers, light, camera, object motion), helper scripts, and two worked videos.

Paths: `<F>` = this skill's folder, `<AW>` = `<F>/../animate-whiteboard`.

## Before anything

1. Read `<AW>/SKILL.md` and `<AW>/RULES.md`: the voice is never altered, every drawing starts on its word, drawings
   are fresh, Arabic rules hold. This skill only adds to them.
2. Read `<F>/references/creative-direction.md` (how to think) and `<F>/references/techniques.md` (how to build).
   Skim one worked example's cards: `<F>/examples/fear-at-work-v5/` (free cinematic style, 12 scenes + journey-map
   outro, `preview.png` shows them) or `<F>/examples/zedny-detective/` (the Zedny whiteboard look, 9:16).
3. Use the interpreter from `<AW>/config.local.json` if it exists, else `python`. The engine must support
   `board.pen_file`, the `pan-*` enter/exit kinds and `morph-to` (`grep -n "pen_file\|pan-right\|morph-to"
   <AW>/scripts/build_composition.py`); if not, stop and tell the user.

## Steps

### 1. Transcribe and prepare (engine)
```
python <AW>/scripts/transcribe.py "<voice>" --glossary "..."
python <AW>/scripts/prepare.py "<voice>"
```
The work dir is `<source>_whiteboard/`. If it already holds earlier work, copy `cards/`, `sketches/`,
`storyboard.json` (and `design/`) to a `_backup_<version>` folder first: a new video overwrites them. A corrected
transcript can be reused. Fix misheard words in `transcript.json` (text only, never times), then refresh the
readable version, which is not updated by itself: `python -I -X utf8 <F>/scripts/words.py <workdir>/transcript.json --write-txt`.
Without `--write-txt` it lists every word as `i:word@seconds` for cueing.

### 2. Decide the style
Where it comes from, in order: the prompt's brief → a named preset → **otherwise invent one for this script**
(`creative-direction.md` §1-2). Then:
```
python <F>/scripts/setup.py <workdir> --format 16:9 --hand stock --style new        # or --style zedny / editorial-night
python <AW>/scripts/design.py build --design-dir <workdir>/design                    # after filling design/tokens.json (new styles only)
```
`setup.py` copies the pen hand, sets up `<workdir>/design/` (a template to fill, or a built preset) and writes a
storyboard skeleton. `--format 9:16` for Reels/Shorts; `--hand vector` for the drawn hand. Never rebuild
`<AW>/design`: each video's look lives in its own work dir.

### 3. Plan the scenes
Read the whole transcript, then plan scenes by idea (not by sentence): for each, the time span, **its own visual
concept**, the camera move, and the 2-4 phrases that will appear as text. Run the variety audit
(`creative-direction.md` §4) on the list before drawing anything. Plan a recurring cast and one evolving thread,
and, for videos over a minute, the journey-map outro (§8). Typical: 8-12 scenes for 2-3 minutes.
Chain scenes with pans: scene N `"exit": "pan-right"` (or `pan-up`), N+1 the same `"enter"`, `"start"` = N's
`end` − 0.9, and N+1's first cue after N's `end`. Last scene `"exit": "none"`, `"end"` = voice length + tail.

If the user is present, show the scene list (time · idea · camera) and get an OK; if they answer with direction
("more creative", "more text"), fold it in before building.

### 4. Look test
Build **scene 1 alone** (temporarily keep only its card in `storyboard.json`), render 4-6 stills with
`<F>/scripts/sheet.py`, look at them honestly, fix, and show the user when they are present. Change the style now if
it isn't right: it is cheap here and expensive after twelve scenes.

### 5. Draw and write the scenes
- Cast and recurring props as sketch files in `<workdir>/sketches/` (look at each with
  `node <AW>/scripts/wb_browser.mjs sketch <workdir>/qa/sk.png <svg…> --bg <workdir>/design/tokens.css`);
  everything else inline in the card. House pieces from older videos are in `<F>/assets/sketches/` (Zedny badge,
  student, car, gauge, stopwatch) and `<F>/examples/*/sketches/` (an adult cast): reuse only when they truly fit.
- Layers, light, camera, object motion, text styles and the pen's pace: `techniques.md`. The traps that cost the
  most time are in §4 there (no CSS transform on anything a tween moves; wide sets use `left`, not `translateX`).
- Colours only from the design variables; fonts only `var(--font-*)`.

### 6. Build, sense, look
```
python <F>/scripts/build.py <workdir>
python <F>/scripts/sheet.py <workdir> 11.6,18.6,27.6,39.4,55.0 --out qa/sheet.png
```
`build.py` splits multi-part pen paths, builds with `<workdir>/design`, runs `sense`, and hides its noise. Fix
drawings above ~6000 px/s and starts more than ~0.7 s late (`<F>/scripts/retime.py` changes many cues at once).
Then open the sheet and judge every scene against `creative-direction.md` §9. Redesign the ones that look
generated.

### 7. The outro (when planned)
After the scenes are final:
```
python <F>/scripts/tiles.py <workdir> 11.9,18.9,27.7,…      # one time per scene, finished and before its exit pan
```
then write the outro card around `tiles/tNN.jpg` (model: `examples/fear-at-work-v5/cards/c12.html`). Time each
snapshot to pop when the pen's road reaches it.

### 8. Render and QA (engine)
```
python <AW>/scripts/render.py <workdir>
```
About 9-11 minutes for 3 minutes of video; run it in the background. It refuses to render if `hyperframes check`
finds errors (read them: usually a CSS-transform conflict, `techniques.md` §4). Look at
`<workdir>/qa/contact_sheet_*.png`, then report the MP4, the review page, what you were unsure about, and which
earlier versions are kept.

**Notes from the user** (`0:42 - …`, or general notes like "more creative"): follow `<AW>` → Direct for timed
notes, but build with `<F>/scripts/build.py`. General notes about the whole video usually mean a new version:
back up, re-plan the affected scenes, look-test, rebuild.

**SYRA Studio:** the built composition opens with `open_project(<workdir>/public)`. Edits made there are lost on the
next `build.py`, so open it after the last rebuild, or turn the user's changes into card edits.

## New hand (a user's stock photo)

The photo must show the pen tip pointing left and the arm leaving to the lower-right.
```
python <F>/scripts/make_hand.py <photo> <workdir>/assets/hand
```
It removes a baked-in checkerboard or white background, finds the tip (leftmost opaque pixel; pass `--tip X,Y` if
wrong), fades the cut-off forearm, and wraps it as `hand_stock.svg` with a soft shadow. Look at it on a light
background, then set `board.pen_file` to it, `pen_rotate` 0-10, `pen_scale` ~0.8. Stock previews often carry a faint
watermark: say so, and that the user should download the full file themselves if a site puts it behind a bot check
(never try to get past one). The image's licence is theirs to check.

## Files

- `assets/hand/`: `hand_stock.svg` + `hand_final.png` (photo hand with fountain pen, tip at (1,201) of 1024×740),
  `hand_vector.svg` + `.png` (drawn hand with a marker)
- `assets/styles/`: built style presets (`zedny`, `editorial-night`): tokens + fonts, copied by `setup.py`
- `assets/sketches/`: house drawings from the Zedny videos
- `scripts/`: `setup.py`, `build.py`, `sheet.py` (stills sheet), `tiles.py` (scene snapshots for the outro),
  `retime.py` (edit cues by id), `wrapcam.py` (move a starting zoom to a static wrapper), `make_hand.py` (+
  `cutout_hand.py`, `fade_cut.py`, `wrap_png_pen.py`), `split_subpaths.py`, `words.py`
- `references/creative-direction.md`, `references/techniques.md`, `references/styles/zedny.md` (the Zedny look),
  `references/scenario-example.md` (a full written creative scenario, a model for planning)
- `examples/fear-at-work-v5/`: a free cinematic video (cards, storyboard, cast sketches, tiles, preview.png);
  `examples/zedny-detective/`: a Zedny-look 9:16 lesson (cards, storyboard, sketches)
