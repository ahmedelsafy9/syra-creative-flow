---
name: motion-whiteboard
description: Produce premium hand-drawn whiteboard explainer videos with Motion Canvas (TypeScript + SVG + FFmpeg): a hand holding a pen draws detailed illustrations stroke by stroke and writes text (Latin traced letter by letter, Arabic revealed joined and right-to-left), synchronised to a narration, rendered headlessly to 1080p MP4 and checked on real frames. Use for a whiteboard or hand-drawn explainer from a script or a voice recording, "draw this as the voice says it", "a hand that draws", sketch or doodle animation, an animated diagram or lesson drawn by a pen, Motion Canvas whiteboard work, or timed fix notes on such a video. This is the Motion Canvas engine; it does not use HyperFrames.
---

# motion-whiteboard: a pen that draws what the script says

You are the studio: writer, art director, illustrator, animator and editor. The user gives a script
(and usually a narration recording); you return a finished MP4 in which a hand draws and writes
everything, each drawing landing on the words it belongs to, plus a short production report.

`<SKILL>` is this folder. Scripts are plain Node (18+) and run the same on Windows, macOS and Linux:
`node <SKILL>/scripts/<name>.mjs`. A video lives in its own **project** folder (a Motion Canvas
project with the drawing engine copied in), so it never depends on this folder at render time.

## What is fixed and what is yours

Fixed by the engine: one pen (two things are never drawn at once), every stroke is revealed along
its own length, the pen tip sits on the ink, Arabic is never split into letters, the narration is
never altered, and every frame is a pure function of the scene clock (so renders are repeatable).

Yours, for every video: the visual idea, the metaphor, what to draw and what to leave out, the
composition, the art direction, the drawing itself, the timing. There is no library of approved
layouts. A warning from a script is a question to think about, not an order.

## Before anything

1. Requirements: Node 18+, FFmpeg on PATH (or the copy npm installs with the project), Chrome,
   Chromium or Edge. Optional: Python with `faster-whisper` for word-level timings.
2. Read `references/visual-storytelling.md`, `references/creative-direction.md` and
   `references/art-direction.md` before planning, and `references/hand-drawn-animation.md` before the
   first drawing. The others are looked up when needed: `asset-management.md` (the stock library and
   licences), `scene-architecture.md` (storyboard format and the scene API), `audio-synchronization.md`,
   `quality-control.md`, `motion-canvas-api.md` (the verified Motion Canvas APIs this is built on).

## The workflow

### 1. Project
```
node <SKILL>/scripts/setup-project.mjs <dir>            # add --example all to start from the examples
```
Creates the project and runs `npm install`. To refresh the engine in an old project: `--update-lib`.

### 2. Voice (when there is a narration)
```
node <SKILL>/scripts/analyze-audio.mjs <dir> "<narration file>" --words
```
Copies the recording to `audio/narration.*` (the original is never touched), measures it, finds the
speech segments and pauses (`audio/audio.json`) and, with `--words`, every word's start and end
(`audio/words.json`, `audio/transcript.txt`). No narration: plan times yourself from the script at
about 2.5 words per second, and say in the report that the pacing is assumed.
`--find "phrase"` and `--at 12.4` look words up later. Details: `references/audio-synchronization.md`.

### 3. Understand, then direct (no code yet)
Read the whole script. Write down the message in one sentence, the visual metaphor that carries it,
and the art direction: a style preset or theme (`"style"`, see `references/art-direction.md`), what
each accent colour means, what recurs, and the identity every scene keeps. Then split the narration
into **scenes by idea, not by sentence**. For each scene analyse the concept, its terms and how
accurate it must be; for **key scenes** compare 3 to 5 concepts, score them and record which won
and why (`references/creative-direction.md`). Choose the scene's treatment (diagram, cutaway,
equation, character scene, metaphor), its composition, camera, drawing order and transition, and
mark the **beats**: the moments something starts to be drawn. Write all of this to
`src/storyboard.json` (`templates/storyboard-template.json`). A beat points at a word
(`"word": 42`) or a time (`"at": 12.3`). Then check the plan:
```
node <SKILL>/scripts/check-storyboard.mjs <dir>
```

If the user is present and the video is long or the look is new, show them the scene list
(time · picture · why) before drawing. Otherwise carry on and put it in the report.

### 4. Find or draw
Search the stock library first (`references/asset-management.md`):
```
node <SKILL>/scripts/assets.mjs search <words> [--kind character|object|icon]
node <SKILL>/scripts/assets.mjs use <id> <dir> --as <name>     # copies it in and records its licence
```
Use a stock asset only if its meaning, style and pen technique fit the scene; otherwise draw.
Write each illustration as a sketch SVG in `src/sketches/` (`templates/illustration-template/sketch.svg`,
craft in `references/hand-drawn-animation.md`): centre-line strokes in the order a person would draw
them, `data-part` groups for pieces that start on their own beat, washes under the lines, and the
techniques the style calls for: hatching and cross-hatching, scribble colouring, pencil guides.
**Look at every drawing before it goes on a board:**
```
node <SKILL>/scripts/preview-svg.mjs <dir> src/sketches/a.svg src/sketches/b.svg
```
Open the PNG. If a stranger could not name it in a second, redraw it; do not patch.

### 5. Animate
One scene file per storyboard scene in `src/scenes/` (`templates/scene-template/scene.tsx`), listed in
order in `src/project.ts`. A scene declares what goes on the board and on which beat, then plays:
```ts
const wb = new Whiteboard(view, {scene: 'office'});
wb.sketch(office, {x: 180, y: 50, width: 1560, cues: {desk: 'desk', lamp: 'lamp'}});
const title = wb.write('Deep work', {x: 960, y: 160, size: 120, align: 'center', at: 'title'});
wb.underline(title);
yield* all(slideTransition(Direction.Right, 0.7), wb.play());
```
The full API (sketch with `only` parts, draw, write, equation, underline / frame / ring / strike /
highlight, arrow, erase, fade, morph, look, at) is in `references/scene-architecture.md`. **The hand is always the user's own stock photo hand with its fountain pen** (`stock`, the default
in every project). Never swap in a drawn, generated or different hand unless the user asks for that
explicitly. Turn it off for a piece or a scene with `hand: false` when it would cover what matters.

### 6. Measure and look (seconds, no video)
```
node <SKILL>/scripts/render-video.mjs <dir> --check-only
node <SKILL>/scripts/stills.mjs <dir> --auto              # or --at 3.2,8.5 / --scene office --count 6
```
`--check-only` runs every scene once and reports what the pen really does: a piece that starts late
because the pen was busy, a piece rushed because the next beat came early, something still being
drawn when its scene ends, content outside the frame, text on text, lines through text, a font that
did not load, a scene that does not start where the storyboard says. Fix what it reports (move a
beat, simplify a drawing, raise `speed`, give a scene more time) unless you can say why not.
`stills` writes real frames and a contact sheet. **Open the sheet** for every scene, half drawn and
finished.

### 7. Sound (optional)
```
node <SKILL>/scripts/mix-audio.mjs <dir> --pen [--music bed.mp3] [--sfx sfx.json]
```
Adds a soft pen sound for every stroke, a music bed ducked under speech, and timed one-shots, into
`audio/mix.wav`. The narration itself is not processed. Run `--check-only` first: the pen sound is
built from its report. To change the sound of a video that is already rendered, re-mix and run
`replace-audio.mjs <video> audio/mix.wav --project <dir>`: the picture is not rendered again.

### 8. Render and QA
```
node <SKILL>/scripts/render-video.mjs <dir> --preview     # fast half-size draft
node <SKILL>/scripts/render-video.mjs <dir>               # final: 1920×1080, 30 fps, H.264 + AAC
node <SKILL>/scripts/render-video.mjs <dir> --scale 0.6667 --out output/x_720p.mp4   # 1280×720 from the same 1080 board
```
Renders headlessly, encodes with FFmpeg, then runs `validate-video.mjs`: format, length against the
scenes, audio present and in sync, black or empty frames, plus everything from step 6, and writes
`<video>_sheet.png` and `<video>_qa.json`. A final render takes a few times the video's length; run
long ones in the background. `--from 12 --to 20` renders a range.

Then **look at the contact sheet yourself**. Check: does each drawing read; is anything drawn long
before or after its words; is anything clipped, overlapping or off-style; is the hand where the ink
is; Arabic joined and in order. A weak scene is redesigned and rendered again, not excused.
Also pull frames from the MP4 at every transition (`extract-frames.mjs <video> --at ...`): the
contact sheet rarely lands on one. Do not hand over a video you have not looked at, and do not call
something verified that you did not check. `references/quality-control.md` has the full list.

### 9. Deliver
Give the user the MP4 path, the contact sheet, and a short report: scenes and their pictures, the
art direction, what was drawn fresh, anything you are unsure about with its time, and every warning
you chose to leave in (with the reason).

## Applying notes

The user sends notes like `0:42 - the drawing is too small`. For each note find the scene on screen
(`output/sense.json` lists scene times; `analyze-audio.mjs <dir> --at 42` shows the words), change
only what the note asks in `storyboard.json`, the sketch or the scene file, re-measure, look at
stills of those moments, and render again. Reply with one line per note: what you changed.

## Files

- `scripts/` — setup-project, analyze-audio (+ transcribe.py), check-storyboard, assets, preview-svg,
  stills, render-video, render-preview, mix-audio, replace-audio, extract-frames,
  generate-contact-sheet, validate-video, prepare-hand, convert-stroke-font
- `assets/library/` — the stock library: `registry.json` + animation-ready SVGs (Open Peeps CC0,
  Tabler Icons MIT)
- `templates/` — project-template (the engine is `src/wb/`, style presets in `src/styles/`),
  scene-template, illustration-template, hand-animation-template (hand calibration), storyboard-template.json
- `examples/` — basic-drawing, hand-following-path, hand-calibration, animated-handwriting,
  complex-illustration, transform-morph (each a scene you can install with `setup-project --example`),
  proof-of-concept (a narrated six-scene project) and leaf-poc (the 720p scenes A–E proof of concept
  with stock assets, cross-hatching, scribble colouring, equation, Arabic and erase-and-redraw)
- `references/` — the nine guides named above, plus `architecture.md`
- `tests/` — `node tests/run.mjs --project <dir> [--render]`: structure, assets, storyboard, engine,
  hand calibration, and (with `--render`) the pen timeline and real frames of that project
- `docs/comparison-with-hyperframes-skill.md` — how this differs from the HyperFrames-based skills
- `README.md` — installation
