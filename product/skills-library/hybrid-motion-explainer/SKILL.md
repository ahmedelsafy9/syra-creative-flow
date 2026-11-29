---
name: hybrid-motion-explainer
description: Produce finished, professionally directed whiteboard explainer videos (Arabic, Egyptian Arabic, English or mixed) from a script and/or the user's own voice-over, where the user's stock hand and pen put EVERY element on the board on the word that says it - line art drawn stroke by stroke, text written word by word, stock pictures and icons traced by the pen and painted in under it in their original form, coloured areas painted in - inside rich layered compositions with camera moves, light and screen effects. Every video gets its own style designed from scratch and checked against the styles already used. Renders scene by scene with Motion Canvas + FFmpeg locally, refuses pen timing errors, inspects the real output and corrects it. Free tools only, never synthetic narration. Use for "whiteboard explainer", "hand-drawn explainer from my voice-over", "animated explainer video", "draw this as I speak", "make this script into a professional animated video", or timed fix notes on such a video.
---

# hybrid-motion-explainer: a whiteboard explainer studio

The identity is the whiteboard: **the stock hand with its pen puts every single element on the board**,
in sight, on its word. Pictures from a stock library are not redrawn from scratch: the pen traces them
and paints them in, so the hand is seen making them. Text is written by the hand. Nothing pops in,
fades in or slides in by itself. Each video is styled from scratch.

You run the whole studio:
- the orchestrator;
- the story analyst;
- the creative director;
- the art director;
- the illustrator;
- the motion director;
- the critic.

The user gives a script, or a voice-over, or both. You return a rendered, inspected master MP4 and a short report. Stopping at a storyboard, code or a pile of assets is not delivering.

`<SKILL>` is this folder. Scripts are Node (18+), plus Python for textures. A video lives in its own project folder (`setup-project.mjs`). Production state is kept in `<project>/production/manifest.json`, never only in the conversation.

## Fixed rules

- **Narration:** the user's voice-over is the timing master and is never altered, cut, rewritten or replaced. **Never generate narration.** No voice-over means pacing from the script, at about 2.5 words/s, and the report says so.
- **Arabic:** right to left, shaped, never split below the word; verified on rendered frames (`references/arabic-rendering.md`).
- **Cost:** free and open tools only; no paid, credit-based or subscription services. Record the licence of every asset, and read licence terms before using anything.
- **The hand:** always the user's stock hand with its pen (`stock`). It is a single 2D sprite: no fingers, no other poses.
- **The whiteboard rule:** every layer reaches the board through exactly one pen action: `draw` (line art), `write` / `type` (text, word by word), `paint` (pictures and coloured areas). A layer kept from the previous scene is marked `carried`. There is no `enter`, no particles, no depth planes behind the board; after the pen, a picture or painted area may move, scale, pulse or be erased. `produce.mjs check` fails a plan that breaks this rule.
- **No pen errors:** a piece that starts late, is rushed, is drawn faster than a hand, is still being drawn when its scene ends, or leaves the hand no time to exit stops the render (`render-video.mjs --check-only` lists them). Fix the timing, the size or the drawing; `--force` is only for drafts.
- **A new style for every video:** design this video's own style in `src/styles/<name>.json` with `"origin": "this-video"` (paper, ink, accent meanings, line, fonts, texture). The skill ships no presets to reuse; `references/style-examples/` only shows the format. `style-check.mjs` compares it with every earlier video (`~/.claude/motion-whiteboard-styles.json`) and fails one that is too close; the style is recorded when the master passes validation.
- **Rendering:** every frame is a pure function of the scene clock; scenes render independently.
- **Honesty:** never claim a check, a render or a review you did not run. Say what was looked at, what was measured, and what was neither (sound is measured, not heard).

## Before planning

Read:
- `references/architecture.md`;
- `references/creative-direction.md`;
- `references/visual-design.md`;
- `references/motion-grammar.md`.

Look up the rest when needed:
- `references/illustration-system.md` and `references/asset-management.md`;
- `references/quality-gates.md`;
- `references/arabic-rendering.md`;
- `references/audio-synchronization.md`;
- `references/hand-drawn-animation.md` and `references/scene-architecture.md`, for the hand-drawn layers;
- `references/backend-evaluation.md`;
- `references/audit.md`, which explains why the studio is built this way.

## Workflow

**1. Project and inputs**
```
node <SKILL>/scripts/setup-project.mjs <dir>
node <SKILL>/scripts/analyze-audio.mjs <dir> "<voice-over>" --words      # copies the voice untouched; word timings
python <SKILL>/scripts/make-textures.py <dir>                          # grain + paper textures (original)
node <SKILL>/scripts/add-font.mjs <dir> <fontsource-id>                # each video's own fonts (open licences)
node <SKILL>/scripts/style-check.mjs <dir>                             # this video's style is its own and new
node <SKILL>/scripts/style-check.mjs --list                            # the styles already used
```
If a script is supplied, save it as `<dir>/script.txt` and compare it with the transcript. Report every disagreement; never silently drop spoken content.

**2. Story intelligence** → `src/visual_narrative.json` (`templates/visual-narrative.json`).
- Identify the concepts and their kind: cause/effect, comparison, sequence, transformation, abstract, list, question.
- Decide what must be seen and what stays in the narration.
- Split every word into segments, each owned by one scene.

**3. Creative direction** → `src/storyboard.json`. Scenes follow ideas, not sentences.
- Each scene gets a **treatment**: layered illustration, kinetic typography, metaphor, diagram, hand-drawn construction, or a mix.
- Key scenes compare 3–5 genuinely different concepts, scored, with the winner and the reason.
- Decide the whole video's identity and write it as this video's style (`src/styles/<name>.json`): paper, ink, what each accent colour means, line weight and wobble, display and handwriting fonts, texture, recurring motifs, transition language. Start from the script, not from an earlier video.
- **Hybrid director:** decide ordinary things yourself. Stop and ask the user only for decisions that change the identity, the narrative or the scope. Give the options, their consequences and your recommendation.

**4. Art direction and assets.**
- One design per scene, `src/design/<scene>.design.json` (`templates/scene-design.json`): layers back to front (the stacking), motion-safe bounds, a composition that reads right to left for Arabic.
- How each kind of element is put on the board by the hand:

  | element | layer type | pen action | what the viewer sees |
  |---|---|---|---|
  | own drawing, adapted stock line art (Open Peeps, icons) | `sketch` | `draw` | drawn stroke by stroke, washes soak in |
  | stock picture, emoji, illustration, photo (SVG or PNG/WebP/JPG) | `image` (+ `trace: true` for SVG) | `paint` | the pen outlines its shapes, then paints it in under the tip; the outline melts into it |
  | words, labels, titles | `handwrite`, `kinetic` | `write` / `type` | written by the hand, word by word on the spoken words |
  | formula | `equation` | `write` | written |
  | card, panel, light pool, shadow | `rect`, `ellipse`, `path`, `glow`, `cone`, `shadow` | `paint` | painted in by the pen's sweep |

- **Assets:** search the library first, and free stock libraries next (record the licence; e.g. Open Peeps CC0, Tabler Icons MIT, Fluent Emoji MIT). Use stock pictures in their original form: the pen traces and paints them. Draw your own when nothing fits. Register everything (`assets.mjs register`), and preview every asset before use.
- **Budget the pen:** one pen, at most about 4,000 px of ink per second. A detailed figure needs 1 s or more; a traced picture needs its outline time plus its paint time. Keep the hand's exit time (0.6 s) before each scene ends. Measure with `render-video.mjs --check-only` and fix every reported pen error before rendering.

**5. Gates A–C**
```
node <SKILL>/scripts/produce.mjs <dir> check          # story coverage, plan, structure, diversity
node <SKILL>/scripts/produce.mjs <dir> keyframes      # static designs -> production/keyframes; LOOK at every one
node <SKILL>/scripts/produce.mjs <dir> approve <scene|all> --gate C --note "what you saw"
```
A scene that does not read as a still is redesigned before it is animated.

**6. Motion direction** → `src/motion/<scene>.motion.json` (`templates/motion-blueprint.json`).
- Every layer has its one pen event on its spoken word. After the pen: emphasis drawn by the pen (`emphasize`: ring or underline), `erase`, and motion of pictures and painted areas. Camera keys travel across the board; each scene has a deliberate `transition_in` (a new sheet: slide, fade, zoom).
- Kinetic text: `sync` writes each word on its spoken word; `breaks` puts line breaks where the voice leaves time for the hand to travel; `duration` sets each word's writing time.
- The scene file is one line: `yield* studioScene(view, '<scene>')`. A scene the format cannot express can be hand-written in TSX with `src/wb` and `src/studio`.

**7. Measure, render, assemble, criticise**
```
node <SKILL>/scripts/render-video.mjs <dir> --check-only     # pen, timing, layout, unknown targets
node <SKILL>/scripts/stills.mjs <dir> --at 3.2,8.5          # any moment, in seconds, no video
node <SKILL>/scripts/mix-audio.mjs <dir> --pen               # optional pen sound under the untouched voice
node <SKILL>/scripts/produce.mjs <dir> all                   # render changed scenes -> master -> validate -> critic
```
- **Look at:** the master's contact sheets, `production/filmstrips/*` (every scene and every transition), and `production/critic.json`.
- **Fix in the correction loop** (`references/quality-gates.md`), re-rendering only the affected scenes: `produce.mjs render --scene <id>` then `assemble`.
- Approve gates D and E with notes once the defects are fixed, or report the ones that remain.

**8. Deliver.** Give:
- the master path;
- the contact sheets;
- what each scene shows and why;
- the gates and their evidence;
- what was not verified (sound heard? full-speed playback watched?);
- every remaining warning, with its reason.

## Applying notes

For notes like `0:42 - the cloud covers the title`:
1. Find the scene (`produce.mjs status`).
2. Change only its design or motion file.
3. Run `produce.mjs render --scene <id>`, then `assemble`.
4. Look at that moment again.
5. Reply with one line per note.

## Files

- **`scripts/`**
  - production: `produce.mjs` (orchestrator; refuses pen errors), `validate-project.mjs` (gates A–C, the whiteboard rule, diversity), `critic.mjs` (motion and audio critic, filmstrips), `make-textures.py`;
  - style: `style-check.mjs` (each video's style is new), `add-font.mjs` (free fonts from @fontsource);
  - assets: `assets.mjs` (search, register, adapt);
  - audio: `analyze-audio.mjs`, `mix-audio.mjs`, `replace-audio.mjs`;
  - checks and frames: `check-storyboard.mjs`, `render-video.mjs`, `stills.mjs`, `validate-video.mjs`, `extract-frames.mjs`, `generate-contact-sheet.mjs`, `preview-svg.mjs`;
  - setup: `setup-project.mjs`, `prepare-hand.mjs`.
- **`templates/`**
  - `project-template/` (`src/studio` adapter in whiteboard mode, `src/wb` hand engine with `penReveal` and `image`, an empty `src/styles` for this video's own style, the stock hand);
  - the contracts: `visual-narrative.json`, `scene-design.json`, `motion-blueprint.json`, `asset-manifest.json`, `project-manifest.json`, `storyboard-template.json`.
- **`examples/whiteboard-pilot/`:** the 46 s validation pilot (6 scenes; every element drawn, written or painted by the hand, stock pictures traced and painted) as data and artwork.
- **`references/style-examples/`:** the style file format, with example values that are not to be reused.
- **`assets/library/`:** licensed stock SVGs. **`tests/`:** `node tests/run.mjs --project <dir> [--render]`.
