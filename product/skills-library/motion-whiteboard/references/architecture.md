# Architecture

## The pipeline

```
script + narration ─┐
                    ├─ analyze-audio ──► audio/{narration, audio.json, words.json}
creative planning ──┴──────────────────► src/storyboard.json      (scenes, beats: the plan)
illustration ──────────────────────────► src/sketches/*.svg       (centre-line strokes, parts, washes)
animation ─────────────────────────────► src/scenes/*.tsx         (what goes on the board, on which beat)
                                               │
                         src/wb  (engine)      ▼
   sketch.ts/svgpath.ts  SVG ─► polylines ─► placed strokes (scaled, coloured, wobbled, hatched)
   strokefont.ts         text ─► single-line glyph strokes          inktext.ts  text ─► scanned ink reveal
   schedule.ts           one pen: every stroke gets [t0, t1]; pen position = f(t)
   hand.ts               picture pinned to the pen position, swing + lean + lift
   whiteboard.ts         Motion Canvas nodes whose properties are functions of one scene clock
                                               │
   render.html + tools/harness.ts  ◄── Vite dev server ◄── scripts (headless Chrome/Edge via puppeteer-core)
        info   ─► output/sense.json   (timings, pen report, warnings)
        stills ─► output/stills/*.png + sheet.png
        render ─► Motion Canvas Renderer ─► PNG sequence or MP4 ─► FFmpeg encode + audio ─► output/<name>.mp4
                                               │
   validate-video ─► <name>_qa.json + <name>_sheet.png      (format, length, sync, blank frames, scene warnings)
```

## Design decisions

- **Everything is a function of the scene clock.** `wb.play()` sets one signal, `clock = video time −
  scene start`, on every frame. Stroke reveal (`Line.end`), fills, the hand's position and angle, the
  camera and every fade are computed from it. Nothing depends on what happened in earlier frames, so
  a still at 42 s equals frame 1260 of the full render, and two renders are identical.
- **Plan as data, animation as code.** `storyboard.json` holds scenes and beats on the audio
  timeline; scene files refer to beats by name. Retiming is a JSON edit.
- **One pen, scheduled once.** Before the first frame every piece gets its start and length; the
  result is reported (`sense.json`) and can be judged in seconds without rendering.
- **The engine's own SVG reader.** Shapes are flattened to polylines in pure TypeScript (no DOM
  geometry), so the same points are used for the ink, the pen tip, hatching, bounds and morphs, and
  the result does not depend on the browser.
- **Position-based wobble.** A smooth noise field displaces points by where they are, so strokes
  that meet still meet.
- **Two kinds of writing.** Single-line fonts for real stroke-by-stroke Latin; browser-shaped text
  with an ink-following reveal for Arabic and display fonts. Each is used where it is correct.
- **The hand is an asset.** A picture with a known tip, moved by a small physical model. Photo or
  illustration, one pose or two; the pipeline is the same.
- **Motion Canvas does the rendering, FFmpeg does the encoding.** The harness calls Motion Canvas'
  own `Renderer`; the scripts add what Motion Canvas lacks (a command line, audio mixing, QA).
- **No dependency on the skill at render time.** The engine is copied into each project
  (`src/wb`); scripts are plain Node with no packages of their own.

## Engine files (`templates/project-template/src/wb`)

| file | role | depends on |
|---|---|---|
| `geometry.ts` | polylines, easing, seeded noise, wobble, hatching, boxes | nothing |
| `svgpath.ts` | path data + basic shapes → polylines, transforms | nothing |
| `sketch.ts` | sketch SVG → shapes → placed strokes; colour resolution | DOMParser, a canvas for colour parsing |
| `strokefont.ts`, `fonts/*.json` | single-line text layout (wrap, align, super/subscript, Greek) | nothing |
| `inktext.ts` | reveal-mode text node | Motion Canvas `Node`, canvas |
| `schedule.ts` | scheduling and the pen timeline | nothing |
| `hand.ts` | hand manifests and the hand node | Motion Canvas `Img`, `Node` |
| `shapes.ts` | arrow, underline, frame, ring, tick, cross paths | nothing |
| `storyboard.ts` | storyboard + words lookup | Vite glob import |
| `theme.ts` | built-in themes + style presets loaded from `src/styles/*.json` | Vite glob import |
| `whiteboard.ts` | the scene API; builds nodes, runs the clock, writes the report | all of the above |

## Status

**Implemented and exercised by the rendered proof-of-concept**

- Progressive stroke drawing from SVG: multiple paths and subpaths, stroke widths, round caps and
  joins, dashes, drawing order, per-part cues, per-shape speed, pauses, fills after outlines,
  washes, hatching
- The hand: tip on the ink, swing and lean, lifts between strokes, entering and leaving, hidden per
  piece; the user's stock photo hand, prepared with `prepare-hand.mjs` and bundled as the default (`stock`)
- Handwriting: stroke mode (script, print, tech, hand; digits; `a^2 + b^2 = c^2`) and reveal mode
  (a display font; Arabic, right to left, with an RTL underline)
- Marks: underline, frame, ring, strike, highlight, arrow
- Transitions: slide and fade between scenes, a morph between two drawings, a camera push-in
- Audio: narration analysis, word timings with onset correction, beats on words, pen-sound mix,
  mux, sync check
- Pipeline: headless preview and final render, stills, contact sheets, frame extraction, validation

**Added in the second round and exercised by the 720p proof of concept (`examples/leaf-poc`)**

- Stock asset library with licences (`assets.mjs`: search, use, analyze, adapt, add, check); an
  Open Peeps character contour-traced by the pen, a Tabler icon drawn as centre lines
- Style presets as data (`src/styles/*.json`, six presets); the video uses `scientific-illustration`
- Creative-direction record and its checker (`check-storyboard.mjs`): concepts compared and scored
- Cross-hatching, scribble (marker) colouring, pencil guides that fade (sketch-to-final), detail
  reveal, `only` parts, erase-and-redraw, `wb.equation` with sub/superscripts and a drawn arrow
- Hand calibration overlay (`handDebug`, `examples/hand-calibration`), checked on stills
- 1280×720 output from the 1080 board (`--scale 0.6667`), with QA at that size
- Tests: `tests/run.mjs` (unit + integration), 14 passing

**Implemented and checked on stills or small tests only** (see `docs/test-log.md`)

- A project created by `setup-project.mjs` with all five examples, rendered to stills
- The other themes; `wb.fade`, `wb.at`, `wb.play(until)` in steps; the Greek letters
- Music ducking in `mix-audio.mjs` (synthetic bed, measured: about 12 dB under speech); `replace-audio.mjs`
- The standard Motion Canvas editor loading a project (opened headlessly, not operated)

**Implemented, not verified** (treat as experimental; look at the result)

- A second hand pose (`lift`): the cross-fade code path exists, no two-pose hand was built
- Sound-effect one-shots in `mix-audio.mjs --sfx`
- Vertical or other canvas sizes; macOS and Linux (scripts are written to be portable: browser and
  FFmpeg discovery, no shell syntax; only Windows 11 was run)
- `zoomInTransition` and other Motion Canvas transitions beyond slide and fade

**Not implemented**

- True stroke-order Arabic handwriting (Arabic is a right-to-left reveal of correctly shaped text)
- Typeset mathematics beyond inline superscripts, subscripts and Greek (no fractions, roots, matrices)
- An articulated hand (moving fingers or wrist), or automatic choice among many poses
- Variable-width ("pressure") strokes: lines have constant width with round caps
- Text on a curve; automatic logo fetching; an in-browser review page with pinned notes
- Parallel (multi-worker) rendering: one browser renders the frames in order
