# animate: motion graphics + montage for talking-head cuts

Takes the MP4 you export from CapCut (after CapRoughCut), adds motion graphics in your design system, and renders a finished 1920×1080 video. It then applies your timed fix notes and remembers your preferences as rules.

```
CapRoughCut ─► CapCut (tweak + export cut.mp4) ─► /animate ─► cut_animated_v1.mp4 ─► notes ─► v2 …
   (step 1, your tool)                                  (step 2)                     (step 3)
```

Under the hood:

- **faster-whisper large-v2** produces mixed Arabic/English word timings
- **OpenCV** tracks the face for safe placement
- **ffmpeg** handles jump-cut detection and QA
- **HyperFrames** (HTML → MP4)

The agent writes the creative parts (storyboard + card HTML), and the scripts make them valid, in sync and on-brand.

## Install

Requirements:

- Python 3.10+ (your CapRoughCut `.venv312` works and already has faster-whisper + CUDA)
- ffmpeg
- Node.js 22+ (for `npx hyperframes`)

```
<python> -m pip install -r requirements.txt      # skip faster-whisper if using the rough-cut venv
<python> scripts/doctor.py
npx hyperframes doctor
```

Set `config.local.json → python` to the interpreter you want agents to use.

### Use it from any agent

The skill is a plain folder: `SKILL.md` (instructions), `references/`, `scripts/`, `RULES.md`, `design/`.

| agent | how |
|---|---|
| Claude Code / Claude desktop | copy or symlink this folder to `~/.claude/skills/animate` (or `<project>/.claude/skills/animate`), then `/animate animate this video D:/videos/ep3_cut.mp4` |
| Codex, Cursor, Gemini CLI, Copilot, OpenCode… | point the agent at `SKILL.md`, e.g. in `AGENTS.md`: "For animating videos, follow `D:/animator/animate/SKILL.md`." Agents that support the Agent Skills format can load the folder directly |
| any LLM + a shell | paste SKILL.md as the system prompt and let it run the scripts |

The skill is tuned for Opus 5.5 / Sonnet 5.5. The scripts do the error-prone work, so a cheaper model at moderate effort is usually enough. Use the stronger model for the storyboard on long videos.

## One-line use

```
/animate animate this video D:/videos/ep3_cut.mp4
```

First time only, it asks for your design system (a Refero Styles link, or your own DESIGN.md).

## Fixing a render

Open `<cut>_animated_vN_review.html` (next to the render) in a browser. Press **N** to pin a note at a moment, then **Copy notes** and paste them to the agent. You can also type them yourself:

```
here are my notes on the animated video. fix each one, then render it again.
- 0:42 - the title covers my face, move it to the left
- 1:15 - show the Claude logo when i say Claude
change only what i listed and keep everything else exactly as it is.
```

General preferences from your notes are added to `RULES.md`, so later videos don't repeat the mistake.

## Scripts

| script | does |
|---|---|
| `doctor.py` | environment check |
| `design.py extract / build` | DESIGN.md → tokens.json → local fonts + tokens.css (+ Arabic companion font, contrast check) |
| `transcribe.py` | Whisper large-v2, auto/multilingual, glossary prompt → transcript.json/.txt/.srt + report |
| `find_words.py` | exact times of a word or phrase (Arabic-aware matching), or what's said at a time |
| `prepare.py` | seek-safe video copy, face track, jump cuts |
| `fetch_logo.py` | real logos (svgl → simple-icons → hyperframes media-use) |
| `build_composition.py` | storyboard + cards → HyperFrames index.html, with validation |
| `render.py` | hyperframes check → render → QA → review page |
| `qa_render.py` | length, audio sync, face-covered check, contact sheets |
| `notes.py plan / verify` | notes → fix plan; prove only targeted cards changed |
| `make_review_page.py` | the pin-a-note review page |
