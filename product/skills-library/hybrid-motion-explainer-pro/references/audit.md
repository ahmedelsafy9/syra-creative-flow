# Audit of motion-whiteboard (the skill this one grew from)

Inspected on 2026-11-18. Sources: the skill folder, its scripts and engine, and the two videos made with it:
`E:\Hand\audio target_motion` (v1) and `audio target_motion_v2` (v2). Findings come from files and real
frames, not assumptions.

## How it worked

| question | finding (verified) |
|---|---|
| Architecture | One Motion Canvas project per video. The engine `src/wb` (Whiteboard class) draws sketch SVGs stroke by stroke with the stock hand, and writes text. Scene files are hand-written TypeScript; `storyboard.json` holds scene times and word-tied beats. |
| After a script arrives | Claude plans a storyboard, writes centre-line SVG sketches, then writes one `.tsx` per scene calling `wb.sketch / wb.write / wb.draw / wb.look`. |
| Scene generation | Hand-written code per scene. There is no intermediate description, so the creative plan lives in prose (storyboard) and in code. |
| Illustration | Centre-line SVG authored by Claude (flat fills, washes, hatching), or Open Peeps busts traced along their contours. No raster pipeline, no light, no depth. |
| Asset sourcing | `assets.mjs`: 33 licensed SVGs (Open Peeps CC0, Tabler MIT). SVG only. |
| Motion | Stroke reveal with the hand, fade, morph, uniform camera `look`, `wb.at` escape hatch for MC tweens. No easing vocabulary, no object choreography, no kinetic typography. |
| Composition | Absolute coordinates per piece; one `under` layer and one `main` layer. No planes, no parallax. |
| Audio sync | Strong: faster-whisper word timings, onset correction, beats on words, pen-sound mix, sync measured by cross-correlation. |
| Rendering | Whole project in one headless pass (PNG sequence -> x264). `--from/--to` exists but there is no scene cache: any change re-renders everything (v1: 45 min). |
| Inspection | `validate-video` (format, length, sync, black/frozen), contact sheets, measure pass. Inspection is real but stills-only; nothing measures motion between frames. |

## What was good (kept)

- The hand engine: tip on the ink, one pen, lifts, swing, calibration and a pixel test of the stock hand.
- Audio pipeline and word-tied timing; the narration is never altered.
- Arabic: shaped by the browser's canvas, revealed right to left, joined (verified on frames of both videos).
- Headless rendering harness (Motion Canvas `Renderer` driven by puppeteer), FFmpeg encoding, validation.
- Licensed stock library and its adaptation tool; style presets; storyboard checker with scored concepts.
- Determinism: every frame is a function of the scene clock, so any frame renders alone.

## Weaknesses and their root causes

| component | weakness (seen) | root cause | action |
|---|---|---|---|
| Creative direction | scenes chosen well but always expressed as drawings | the only output medium was a pen | the director now chooses a treatment per scene: drawn, layered illustration, kinetic type, metaphor, diagram |
| Story analysis | narrative existed only as scene prose | no contract mapping words to visual events | `visual_narrative.json` + gate A (every word owned by a segment) |
| Illustration | v1/v2 frames: flat line art, no light or depth; complex ideas reduced to icons on ivory | SVG centre lines were the universal format | layered illustration system: raster or vector layers, gradients, rim light, glow, cones, blurred shadows, textures, particles |
| Layer management | two layers per scene | engine had `under` and `main` only | any number of layers, each with depth (parallax plane), blend, filters, mask |
| Motion | fades, morphs, uniform pans; v2 report: pieces "build themselves" with no choreography | no motion vocabulary beyond strokes | motion grammar: enter/exit styles, move, pulse, shake, float, reveal masks, kinetic type, emphasis, easing library with anticipation and overshoot |
| Camera | one plane; no parallax (both reports list it as a limitation) | the world moved as one node | depth planes: background moves less, foreground more |
| Hand | in every scene of v1 and v2 | the engine drew everything with it | the hand is a layer type used where drawing or annotation tells the story; diversity manager flags hand-in-every-scene |
| Repetition | v2 used the same ivory board for 13 scenes | nothing compared scenes | visual diversity manager (gate B) |
| Rendering | 45 min per v1 iteration; any note means a full render | single pass, no cache | per-scene frame cache keyed by content hash; only changed scenes render |
| QA | "looked at stills" only; motion never measured | no frame-to-frame analysis | `critic.mjs`: inactive stretches, jumps, flicker, motion energy, audio loudness/clipping, filmstrips |
| Separation of concerns | creative decisions written straight into TSX | no intermediate format | design + motion blueprint JSON, interpreted by an adapter (`src/studio`) |

## Claimed but not implemented (in the old docs)

- A two-pose hand ("lift" pose): code path present, never built or tested.
- Sound-effect one-shots in `mix-audio --sfx`: never run with real files.
- Non-16:9 canvases: never rendered.

## Technically fragile

- The harness imports Motion Canvas internals (`ReadOnlyTimeEvents`) pinned to 3.17.2; upstream activity
  has been low since early 2025.
- Blur filters are expensive (v1: 2.7 frames/s).
- Long hand-written scene files were edited by string replacement during production, which is error-prone.
