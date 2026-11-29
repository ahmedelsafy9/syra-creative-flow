# motion-whiteboard

A Claude skill that produces hand-drawn whiteboard explainer videos with
[Motion Canvas](https://motioncanvas.io): a hand holding a pen draws SVG illustrations stroke by
stroke and writes text, synchronised to a narration, rendered headlessly to MP4 and checked on real
frames. It is independent of HyperFrames and of any other skill.

## Install

1. Copy this folder to your skills directory so that `SKILL.md` is at
   `~/.claude/skills/motion-whiteboard/SKILL.md` (Windows: `%USERPROFILE%\.claude\skills\motion-whiteboard\`).
   Or unzip `motion-whiteboard.zip` there. For a single project, use `<project>/.claude/skills/` instead.
2. Make sure the machine has:
   - **Node.js 18 or newer** (`node -v`)
   - **Chrome, Chromium or Edge** (found automatically; or set `WB_BROWSER` to the executable, or run
     `npx @puppeteer/browsers install chrome@stable`)
   - **FFmpeg** on PATH for final encodes, audio and QA (`ffmpeg -version`). If it is missing the
     scripts fall back to the copy that npm installs with each project (`WB_FFMPEG` / `WB_FFPROBE`
     override)
   - optional, for word-level timings: **Python 3** with `pip install faster-whisper`
     (`WB_PYTHON` picks the interpreter)
3. Start a new Claude session. The skill is listed as `motion-whiteboard`; ask for a whiteboard
   or hand-drawn explainer, or type `/motion-whiteboard`.

Nothing else is installed globally. Each video project runs `npm install` once (Motion Canvas,
Vite, the fonts, puppeteer-core: about 300 MB in the project's `node_modules`).

## Use it without Claude

```
node scripts/setup-project.mjs my-video --example all        # create a project (npm install included)
node scripts/render-video.mjs my-video --check-only          # timings + warnings
node scripts/stills.mjs my-video --auto                      # frames + contact sheet in output/stills
node scripts/render-video.mjs my-video --preview             # fast draft
node scripts/render-video.mjs my-video                       # final MP4 + QA in output/
cd my-video && npm start                                      # Motion Canvas editor, http://localhost:9000
```

With a narration:

```
node scripts/analyze-audio.mjs my-video narration.wav --words
# plan src/storyboard.json, draw src/sketches/*.svg, write src/scenes/*.tsx  (see SKILL.md)
node scripts/mix-audio.mjs my-video --pen                    # optional pen sound / music / effects
node scripts/render-video.mjs my-video
```

## What is in the folder

| path | what |
|---|---|
| `SKILL.md` | the workflow Claude follows |
| `references/` | visual storytelling, creative direction, art direction (themes and style presets), asset management, hand-drawn animation, scene architecture, audio synchronisation, quality control, Motion Canvas API notes, architecture and status |
| `assets/library/` | the stock library: 8 Open Peeps characters (CC0) and 25 Tabler line icons (MIT), adapted for the pen, with `registry.json` |
| `tests/` | `node tests/run.mjs --project <a project> [--render]` |
| `templates/project-template/` | a Motion Canvas project with the drawing engine in `src/wb/`, the render harness and your stock photo hand (`assets/hands/stock`) |
| `templates/` (others) | scene, illustration, hand and storyboard templates |
| `scripts/` | project setup, audio analysis and mixing, storyboard check, asset library, previews, stills, render, validation, hand and font converters |
| `examples/` | six installable example scenes (one is the hand calibration) and the sources of the two proof-of-concept videos |
| `docs/` | comparison with the HyperFrames-based skills, test log, third-party notices |

## Updating

Replace the folder with a newer copy. Existing projects keep their own engine; refresh one with
`node scripts/setup-project.mjs <project> --update-lib`.

## Third-party material

See `docs/THIRD-PARTY.md`: single-line fonts (EMS, SIL OFL; Hershey), npm packages installed per
project (Motion Canvas MIT, Vite MIT, puppeteer-core Apache-2.0, @fontsource fonts OFL). The
engine and the scripts were written for this skill; the hand is your own stock photo.
