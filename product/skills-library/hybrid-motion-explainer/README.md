# hybrid-motion-explainer

A Claude skill that runs a whole whiteboard-explainer studio. It takes a script and/or your own
voice-over and delivers a rendered, inspected master MP4 in which your stock hand with its pen puts
every element on the board on the word that says it:
- line art (own drawings, stock characters and icons) drawn stroke by stroke;
- stock pictures traced by the pen and painted in, in their original form;
- text written word by word;
- cards, light and shadow painted in by the pen's sweep;
- inside layered compositions with camera moves across the board, transitions and paper texture.

Every video gets its own style, designed from scratch and checked against the styles already used.

Everything runs locally with free tools (Motion Canvas, FFmpeg, Node, Python). No narration is ever generated.

## Install

1. Copy this folder to `~/.claude/skills/hybrid-motion-explainer/` (on Windows: `C:\Users\<you>\.claude\skills\`).
2. Requirements:
   - Node 18+;
   - Python 3 with numpy and Pillow (for textures);
   - Chrome, Chromium or Edge;
   - FFmpeg on PATH (or the copy npm installs);
   - optional: faster-whisper, for word timings.
3. In Claude Code: `/hybrid-motion-explainer`, then give the script and/or the voice-over file.

## Use it without Claude

```
node scripts/setup-project.mjs my-video
node scripts/analyze-audio.mjs my-video voice.wav --words
python scripts/make-textures.py my-video
node scripts/add-font.mjs my-video lalezar          # this video's fonts
# write src/styles/<name>.json ("origin": "this-video"), then:
node scripts/style-check.mjs my-video               # the style is new
# write src/visual_narrative.json, src/storyboard.json, src/design/*.design.json, src/motion/*.motion.json
node scripts/produce.mjs my-video check
node scripts/produce.mjs my-video keyframes        # look, then: approve all --gate C --note "..."
node scripts/produce.mjs my-video all              # renders changed scenes, assembles, validates, criticises
node scripts/produce.mjs my-video status
node tests/run.mjs --project my-video --render     # the skill's tests on that project
```

## Folder

| path | what |
|---|---|
| `SKILL.md` | the workflow |
| `references/` | architecture, audit of the previous skill, backend evaluation, creative direction, visual design, illustration system, motion grammar, quality gates, Arabic rendering, audio, assets, hand-drawn engine |
| `scripts/` | orchestrator, gates, critic, textures, assets, audio, rendering, validation, stills |
| `templates/project-template/` | the Motion Canvas project. `src/studio` is the adapter that runs design and motion blueprints; `src/wb` is the hand-drawn engine. Also the stock hand; `src/styles` is empty: each video writes its own style |
| `templates/*.json` | data contracts: visual narrative, scene design, motion blueprint, asset manifest, production manifest, storyboard |
| `examples/whiteboard-pilot/` | the validation pilot (everything drawn by the hand) |
| `references/style-examples/` | the style file format (examples, not to be reused) |
| `tests/` | unit and integration tests |

Derived from `motion-whiteboard` (kept as a separate skill). See `references/audit.md` for what changed and why.
