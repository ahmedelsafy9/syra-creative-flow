---
name: hyper-pro
description: Pro whiteboard animation studio on Hyperframes. A real stock hand holding a pen draws EVERY element of the video on the word that says it - line art stroke by stroke, filled shapes outlined then coloured, every text written line by line or word by word, and even stock illustrations, photos, SVG files and stock video clips are drawn in by the pen, never popped in. Each video gets its own style invented from its script (surface, line, palette, type), checked against a registry so no style repeats. Rich layered scenes, a moving camera over a big board, user's own voice-over (Arabic, Egyptian Arabic, English or mixed) as the clock, scene-by-scene rendering, a pen audit and frame-by-frame QA. Free local tools only, never synthetic narration. Use for "hyper-pro", "whiteboard video with a hand", "hand-drawn explainer", "draw this as I speak", "animated explainer from my voice", "make this script a whiteboard animation", or timed notes on such a video.
---

# hyper-pro: the pen draws everything

`<HP>` = this skill's folder. Commands: `python <HP>/scripts/hp.py <command> <work> ...`.

## The two rules that define this skill
1. **The hand and pen put every element on the board.** Nothing appears by itself: no pops, fades, wipes or
   slide-ins for content. Line art is drawn stroke by stroke; shapes that are only colour get a pen outline, then
   the colour floods in; text is written; stock art (SVG, PNG, photo, video) is drawn or hatched in by the pen. Things
   already drawn may then move (camera, GSAP on a wrapper). The pen audit in `S.done()` fails the check if any visible
   element is not covered by a pen action. Only the drawing surface and texture overlays are `data-hp-static`.
2. **Every video has its own style, invented for its script.** Never reuse a previous look or a preset.
   `hp.py style <work> check` compares surface + line, Arabic font pair and accent palette with every earlier video
   in `<HP>/style-registry.json`; `hp.py sync` refuses the untouched template; `hp.py style <work> register` after delivery.

## Install (once per machine)
Node >= 22, FFmpeg on PATH, Python 3.10+ with `faster-whisper`, `numpy`, `Pillow`. Then `cd <HP> && npm install`
(Hyperframes 0.9.15, Apache-2.0). Nothing paid, no keys. Assets and Google fonts need internet; rendering does not.

## Inputs
The user's voice-over (the clock; never generate, replace or rewrite narration) and/or a script, plus any brief.
Script only: ask for a recording. Decide ordinary creative matters yourself; ask only about identity, story or scope.

## Workflow (every step updates `project.json`; resume with `hp.py status <work>`)
1. **Listen**: `hp.py init <voice> [--script s.txt] [--glossary "..."]`, fix misheard words in `transcript.json` (text
   only), `hp.py audio <work>` (pauses, emphasis, segments). `references/audio-workflow.md`.
2. **Story** -> `plan/visual_narrative.json` (`references/creative-direction.md` §1).
3. **Invent the style** for this script (`references/creative-direction.md` §2): surface, line, palette roles, type
   (`hp.py fonts <work> add "Family"` for any Google font), texture, cast. Write it into `hf/shared/style.css`
   (`--style-name`, `--surface-kind`, `--line-kind`, colours, `--font-*`), then `hp.py style <work> check` until it is new.
4. **Scenes**: split by idea at pauses, tile the whole voice; >= 2 concepts per scene, choose; `hp.py scene <work> add ...`,
   `hp.py sync <work>`; record `diversity`, run `hp.py diversity <work>`.
5. **Assets**: draw originals, or use stock (`hp.py assets <work> search|fetch|inline|prep|credits`, licences recorded).
   Stock SVG -> `assets inline` -> paste into the scene -> `S.draw`. Stock raster/photo/video -> `S.sketch`.
   `references/asset-pipeline.md`.
6. **Static design (Gate C)**: build each scene's final state (layers, one surface, every element with an id),
   `hp.py keyframes <work> sNN --at ...`, look and critique (`references/visual-design.md`).
7. **The pen's choreography**: one pen action per element, on its word (`references/motion-grammar.md`):
   `S.draw` (vector), `S.write` (text block), `S.say` (text word by word on the voice), `S.sketch` (stock/raster/video,
   complex fills), then camera moves and motion of drawn things. `S.done()` schedules the pen (one place at a time;
   a late or rushed piece is reported) and audits. `hp.py check <work> sNN` must show 0 errors: an `[hp-audit]` error
   means something appears without the pen; `[hp-pen]` means the pen is far behind its word or too fast.
8. **Render** `hp.py render <work>`: changed scenes only, and a scene whose check has any error is refused (fix it first).
   Look at frames of each clip at its beats; let every board finish and hold ~0.3 s before the slide to the next one
   (`hp.py scene <work> set sNN --end T --transition slideleft:0.4` moves a boundary into a pause).
9. **Assemble** `hp.py assemble <work>` (transitions + the original voice), **QA** `hp.py qa <work>` (media, audio
   identity/lag/holes, every-frame motion critic, sheets) and look at the sheets. Fix the smallest thing, re-render that
   scene only (`references/quality-assurance.md`). Record gates with `hp.py gate`.
10. **Deliver** the MP4, `CREDITS.md` if needed, what was verified and how; then `hp.py style <work> register`.

## References
`architecture.md` · `hyperframes-integration.md` (capability matrix with evidence) · `creative-direction.md` (story,
style invention, diversity) · `visual-design.md` (static gate, layered drawings, rich line art) · `motion-grammar.md`
(the pen's methods, scheduler, audit, camera) · `audio-workflow.md` · `asset-pipeline.md` · `quality-assurance.md` ·
`arabic-rendering.md`. Examples: `examples/pilot-kraft/` (40 s pilot, every element drawn by the pen, stock ghost drawn, QA report and sheets);
`examples/pen-test/` (each element type: stock SVG, photo, gradient group, video, multi-line and word-synced text).

## Hard rules
- No element appears without the pen. No repeated style. No synthetic or altered narration; no spoken second without picture.
- Prefix every id/class with the scene id. An element is driven by hp.js OR by GSAP transforms, never both.
- A second GSAP tween on the same element/property needs `immediateRender: false`.
- No paid services, no API keys, no network at render time, Hyperframes telemetry off (hp.py does it).
- Gates pass on evidence (frames looked at, check and QA run), never because files exist.
