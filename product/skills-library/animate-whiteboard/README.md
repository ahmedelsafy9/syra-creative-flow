# animate-whiteboard: a marker draws what your voice says

A whiteboard variation of the `animate` skill. Give it a voice recording (audio or video, Arabic, English or mixed). It draws and writes everything with a visible marker, each drawing starting on the word that says it, and renders a finished MP4. It then applies your timed fix notes and remembers your preferences as rules.

```
your recording ─► /animate-whiteboard ─► voice_whiteboard_v1.mp4 ─► notes ─► v2 …
```

Under the hood:

- **faster-whisper large-v2** produces mixed Arabic/English word timings
- **HyperFrames** (HTML → MP4) renders the board
- **assets/vendor/whiteboard.js** is the marker: every frame is calculated from the time alone

The agent does the creative parts (the storyboard, the drawings and the boards), and the scripts make them valid and in sync.

## Install

Requirements:

- Python 3.10+
- ffmpeg
- Node.js 22+

```
<python> -m pip install -r requirements.txt
npm install
node node_modules/hyperframes/bin/hyperframes.mjs browser ensure
<python> scripts/doctor.py
```

The Whisper large-v2 model (about 3 GB) downloads on the first transcription. To use a particular Python, copy `config.local.example.json` to `config.local.json` and set `python`.

For Claude Code or the Claude desktop app, copy this folder to `~/.claude/skills/animate-whiteboard`. Other agents can follow `SKILL.md` directly.

## One-line use

```
/animate-whiteboard make a whiteboard video from D:/videos/lesson3.mp3
```

## Fixing a render

Open `<source>_whiteboard_vN_review.html` (next to the render) in a browser. Press **N** to pin a note at a moment, then **Copy notes** and paste them to the agent. You can also type them yourself:

```
here are my notes on the whiteboard video. fix each one, then render it again.
- 0:42 - the drawing is too small, make it bigger
- 1:15 - draw the arrow when i say "because"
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
| `prepare.py` | any audio or video → metadata + the voice for the composition |
| `sketch.py check / preview / library / keep` | can the marker draw it · look at it · what's kept · keep a good one |
| `fetch_logo.py` | real logos (svgl → simple-icons → hyperframes media-use) |
| `build_composition.py` | storyboard + boards + drawings → HyperFrames index.html, with validation |
| `wb_browser.mjs sense / stills / seek-test / sketch` | a real browser on the board: what the marker really does, frames without a video, seek purity |
| `render.py` | measure → hyperframes check → render → QA → review page |
| `qa_render.py` | length, audio sync, contact sheets |
| `compare_renders.py` | do two renders match, frame by frame |
| `notes.py plan / verify` | notes → fix plan; prove only targeted boards changed |
| `make_review_page.py` | the pin-a-note review page |
