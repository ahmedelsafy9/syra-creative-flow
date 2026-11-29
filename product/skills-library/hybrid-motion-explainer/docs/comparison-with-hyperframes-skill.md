# Comparison with the HyperFrames-based skills

Compared: this skill (`motion-whiteboard`, Motion Canvas 3.17.2) against `animate-whiteboard`
(the engine) and `hand-whiteboard` / `zedny-whiteboard` (its style layer), as installed on
2026-11-16. The originals were read in full and not modified. Nothing here was measured on the
originals: their column describes what their files say and do, not a benchmark. Numbers in the new
column come from the proof-of-concept render on one Windows 11 machine.

## Summary

| | HyperFrames skills | motion-whiteboard |
|---|---|---|
| Render engine | HyperFrames 0.9.15 (HTML + GSAP, seeks frames in a browser) | Motion Canvas 3.17.2 (canvas scenes in TypeScript), frames encoded by FFmpeg |
| Authoring | HTML card fragments with `data-anim` attributes, compiled by `build_composition.py` into one page | TypeScript scene files calling a board API; plan in `storyboard.json` |
| Runtime | `whiteboard.js` (one file, in the page) | `src/wb` (11 TypeScript modules, copied into each project) |
| Tooling language | Python 3 + Node | Node only (Python optional, for word timings) |
| Dependency on another skill | `hand-whiteboard` needs `animate-whiteboard` next to it | none |

## Architecture

**Kept from the originals** because they are right: the voice is never altered; plan by ideas, not
sentences; every drawing starts on its word; one pen shared out in time; everything on the board is
a pure function of time; measure what the pen really does before rendering (`sense`); look at real
frames and a contact sheet before handing over; fresh drawings per video; Arabic is never split.

**Changed:**

- *Plan and animation are separated.* The originals put cue word-indices inside the card markup. Here
  beats live in `storyboard.json` with the scene's intent, and scene code refers to them by name.
- *Geometry is owned by the engine.* The originals reveal SVG with a dash-offset and ask the browser
  for path lengths at run time; multi-subpath paths needed a pre-pass (`split_subpaths.py`), and
  dashed strokes conflict with the dash trick. Here shapes are flattened to polylines in pure
  TypeScript and revealed with Motion Canvas' `Line.end`; subpaths, dashes, hatching, bounds, the
  pen tip and morphs all use the same points.
- *Scene timing cannot drift.* Scenes take their start from the storyboard and follow the video's
  frame clock; the render fails if a scene starts off its planned time.
- *No build step.* There is no compiler from markup to a composition; a scene file is the scene.

**Lost:** the HTML/CSS layout model. In the originals a board is HTML, so flex layouts, CSS text
styling, logos as `<img>`, `count-up` numbers and editable controls for SYRA / HyperFrames Studio
come for free. Here everything is positioned in board pixels in code, and there is no editor
integration beyond Motion Canvas' own editor.

## Visual capabilities

| | HyperFrames skills | motion-whiteboard |
|---|---|---|
| Stroke reveal | dash-offset per shape, file order | per-stroke reveal along sampled length, file order, per-part cues, per-shape speed and pause |
| Fills | fill fades in with the stroke; `wash` blooms from the centre (clip circle) | fill fades in as the outline closes; washes soak in when their part is finished; **pen hatching** |
| Hand-drawn look | wobble + rough ink edge (SVG filters) | position-based wobble of the geometry (joins stay joined); no rough-edge filter |
| Marks | highlight, grow-x underline, draw-path | underline, frame, ring, strike, highlight, arrow (all pen-drawn) |
| Non-pen motion | fade, slide, scale-pop, blur-in, count-up, float, morph-to (CSS properties) | fade, camera, line **morph** between drawings, any Motion Canvas animation via `wb.at` |
| Board transitions | erase wipe, fade, camera pans between boards | slide / fade / zoom between scenes (Motion Canvas), in-scene camera, morph, carried-over drawings |
| Canvas | 9:16 default, 16:9, 1:1, 4:5; safe areas for Reels/TikTok | 16:9 default; other sizes by configuration but **not verified**; no safe-area guides |
| Themes | a design system built from tokens / a DESIGN.md | six presets in `theme.ts`, overridable |
| Logos | `fetch_logo.py` | not included |

## Drawing quality

Both rely on the same thing: the agent writes centre-line SVG and looks at it before use. The
sketch format is deliberately close (viewBox, `data-part`, theme colour variables), so drawings
port with small edits (`data-anim="wash"` → `data-wash`; cues move to the scene). New here:
hatching, per-shape speed, pauses, `drawn` carry-over. Missing here: the rough marker edge. Whether
the pictures are better is up to the drawings; the proof-of-concept's are in
`examples/proof-of-concept/src/sketches`.

## Hand animation

| | HyperFrames skills | motion-whiteboard |
|---|---|---|
| Asset | photo cut-out wrapped in SVG, or a vector hand; tip at the origin | photo or illustration with a manifest (`hand.json`): tip, scale, rotation, swing, lean, shadow; optional second pose |
| Pipeline | `make_hand.py` (OpenCV): background removal, tip, fade | `prepare-hand.mjs` (FFmpeg + Node, no image library): same steps + manifest + tip preview |
| Position | pen translated to the stroke tip; simple travel between pieces | tip on the stroke; lifts between strokes; hover and timed crossing between pieces |
| Rotation | fixed (`pen_rotate`) | swing with position (forearm pivot) + lean with speed |
| Enter / leave | pen shown / hidden with a short hold | slides in before the first stroke, leaves when idle, returns |
| Bundled hand | a stock photo (licence for the user to check) and a branded vector hand | the same stock photo with its fountain pen, as the only default (`stock`); other hands only through the pipeline, on request |

Not better here: still one static picture; no finger or wrist articulation in either.

## Arabic handwriting

Same principle, same limit: Arabic is real browser-shaped text revealed right to left, never split
into letters, never stroke-ordered. Differences: the originals mask a live HTML element with a CSS
gradient and move the pen along a sine wave; this skill rasterises the shaped text once, scans its
ink, and moves the pen over the actual letters (and skips gaps faster). The originals get HTML's
full bidi and inline styling (`<span class="en">`) for mixed lines; here a line is one string laid
out by the canvas text engine, with no per-word styling. Latin text is where this skill differs
most: the originals reveal it the same way as Arabic; here it is traced letter by letter in
single-line fonts.

## Audio synchronisation

| | HyperFrames skills | motion-whiteboard |
|---|---|---|
| Transcription | faster-whisper large-v2, mixed-language prompt, glossary, confidence report, SRT | faster-whisper (model selectable), language auto; **onset correction** from measured silences; no glossary, no SRT |
| Without Whisper | not supported (the transcript is required) | speech segments from FFmpeg; beats in seconds |
| Cues | word index in markup (`data-anim-word`), `lead`, `follow` | named beats → word index or seconds, `lead`; `after()` / `with()` relative cues |
| Music / SFX | not in these skills | `mix-audio.mjs`: ducked music bed, timed one-shots, synthesised pen sound |
| Sync check | cross-correlation at 3 points (numpy) | cross-correlation at 3 points (plain Node); measured 0 ms on the proof-of-concept |

## Rendering performance

Only the new skill was timed, on one machine (Windows 11, headless Edge), on the 70.4 s
1920×1080 30 fps proof-of-concept:

- measure pass (`--check-only`): about 12–16 s
- stills: about 1 s per frame after start-up
- preview (half size, Motion Canvas FFmpeg exporter): about 20 frames/s (a 17 s test in 25 s)
- final: 2112 PNG frames in 318 s (6.6 frames/s) + 92 s x264 encode (CRF 16, preset slow) + QA:
  453 s in total, about 6.4× the video's length

The originals document "about 3–6 min for 100 s" for their renders and support multiple workers and
a GPU encoder; that figure was not reproduced here. On that evidence the HyperFrames pipeline is
likely faster for finals. This skill renders frames in one browser, in order.

## Ease of use by Claude

- *Easier here:* one language for scenes; cues by name; relative cues; a board API with marks
  (`underline(target)`) instead of hand-placed paths; no build step; errors are TypeScript or clear
  runtime messages; a fresh project renders stills in seconds.
- *Easier there:* layout by HTML/CSS; text that wraps and styles itself; one place (the card) for
  everything on a board; the notes loop (`notes.py plan / verify`) and the review page that lets a
  person pin notes on the video; `RULES.md` to accumulate the user's taste. This skill describes a
  notes workflow but has no tooling for it.

## Reusability

Each video is a normal Motion Canvas project with the engine inside, so it keeps rendering if the
skill changes, and can be opened in the Motion Canvas editor. Sketches, hands, themes and stroke
fonts are plain files with converters. The skill's own scripts have no npm dependencies. The
originals keep the engine in the skill folder (projects are work dirs that need it) and share one
design system across videos.

## Current limitations of this skill

- Arabic (and any joined script) is a reveal, not stroke-order handwriting.
- The hand is one picture (two at most); no articulation. The two-pose path is untested.
- No typeset maths beyond superscripts, subscripts and Greek.
- Constant-width strokes; no rough-ink texture; no paper grain.
- 16:9 at 1080p and 720p (scaled from the 1080 board) are the verified canvases. Only Windows 11 was run.
- The stock library is small (33 assets) and has no full-body figures; filled line art is traced
  along its contours, not its centre lines.
- No logo fetching, no editable controls, no review page, no rules file, no notes tooling.
- Finals are slow (single browser, PNG sequence); long videos take several times their length.
- Motion Canvas has no official headless render: the harness uses classes Motion Canvas exports but
  documents as internal, pinned to 3.17.2. Upstream development has been quiet since early 2025.
- The stroke fonts cover Latin-1; other alphabets need a single-line font converted with
  `convert-stroke-font.mjs` (Cyrillic and Greek exist in the Hershey set; only Greek is bundled).

## Second round: what was added against the full specification

| area | HyperFrames-based skills | this skill now |
|---|---|---|
| stock assets | none; every drawing written by hand | searchable library with recorded licences (Open Peeps CC0, Tabler MIT), adaptation for the pen (`assets.mjs`) |
| art direction | one look per skill | built-in themes plus six data presets, identity fixed per video and treatment per scene |
| creative decisions | in the prompt | recorded per scene (3–5 scored concepts for key scenes) and checked (`check-storyboard.mjs`) |
| shading and colouring | hatching (animate-whiteboard) | hatching, cross-hatching, scribble colouring, washes, pencil guides that fade |
| transitions inside a board | none | erase and redraw, morph, camera |
| maths | text | `wb.equation`: sub/superscripts and a drawn arrow, written by the pen |
| hand calibration | manual | overlay scene and a pixel test of the tip |
| tests | none | 14 automated tests, unit and integration |
