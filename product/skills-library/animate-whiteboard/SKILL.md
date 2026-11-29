---
name: animate-whiteboard
description: Turn a recorded voice (audio or video, Arabic, English or mixed) into a whiteboard animation where a marker draws and writes everything, each drawing starting on the word that says it (HyperFrames → MP4, vertical 9:16 by default), then apply timed fix notes ("0:42 - make the drawing bigger"). Use for "/animate-whiteboard", "whiteboard animation", "whiteboard video", "explainer drawn by a pen", "draw this as I speak", "sketch video from my voice", or a list of timed notes on a whiteboard render, for lessons or any other topic, even if the user never says "whiteboard" but wants their voice explained by hand-drawn sketches. For motion graphics over a talking-head video, where the person stays on screen, use the animate skill instead.
---

# animate-whiteboard: a marker that draws what the voice says

A whiteboard variation of the animate skill. The voice is the only input that matters. A marker draws and writes on an empty board, in the design system's look. The person is never shown.

Two jobs, one skill:

- **Animate** (Steps 1–7): voice → word-level transcript → storyboard → fresh drawings and boards → HyperFrames render → QA. Output: `<source>_whiteboard_vN.mp4`, as long as the voice plus a short tail, voice untouched.
- **Direct** (last section): the user's timed notes → a precise fix plan → change only those things → re-render → QA → turn reusable lessons into rules.

This skill is written for any agent and any LLM. "Ask the user" means use your question tool if you have one, otherwise ask in plain text. Paths below are relative to this skill's folder (`<SKILL>`); scripts are plain Python, so run them the same way on Windows, macOS or Linux.

## What is fixed and what is yours

Only physics is fixed: the marker can only follow strokes, HyperFrames seeks frames in any order, Arabic letters must stay joined, and the voice is never changed. The builder enforces those, and `RULES.md` holds the user's taste.

Everything else is your creative decision for this video: what to draw, how to compose the board, how many boards, which visual metaphor, how bold or how quiet. There is no catalogue of approved layouts or lesson patterns, and this isn't only for lessons. A warning from the tools is a question to think about, not an order.

## Before anything

1. Read `<SKILL>/RULES.md`. It holds every lesson from past corrections and overrides defaults in this file.
2. Read `<SKILL>/config.local.json` if it exists; its `python` is the interpreter to use. Otherwise use `python`. Every command below written `python` means this interpreter.
3. First run on a machine: `python <SKILL>/scripts/doctor.py`. Fix anything marked `[!!]`. If `node_modules` is missing, run `npm install` in `<SKILL>`.

## Step 0 — Design system (once, not per video)

The look comes from `<SKILL>/design/`: colours, fonts, shapes. The board is `--bg`, the ink is `--text`, and the accents are marker colours. If `design/tokens.resolved.json` exists, skip to Step 1. To change the look, follow `references/design-system.md`: the user picks a style on Refero Styles or supplies a DESIGN.md, and you map it to `design/tokens.json` and run `python <SKILL>/scripts/design.py build`. Show the user the colours and fonts and get a yes.

## Step 1 — Transcribe the voice (Whisper large-v2, any language mix)

```
python <SKILL>/scripts/transcribe.py "<voice file>" --glossary "Syra,Claude"
```

- The source can be any audio or video file; only the voice is used.
- The work dir is `<source folder>/<source name>_whiteboard/`. Every intermediate file lives there.
- Language is **auto** and multilingual, so the speaker may switch AR↔EN mid-sentence. Don't pass `--language` unless the report shows detection clearly failed. Details: `references/transcription.md`.
- Put every product, tool or person name you expect in `--glossary`, plus `config.json → glossary`. This keeps English terms in Latin script.
- Then read `transcript.report.json`. For each low-confidence word or suspicious span, check it against the words around it. Fix obvious ASR errors **in `transcript.json` only by editing `text`**, and never touch `start`/`end`.
- `transcript.txt` is the readable version, one line per sentence with word-index ranges. `python <SKILL>/scripts/find_words.py <workdir> "term"` gives exact times for any word or phrase in Arabic or English. `--at 1:15` shows what is said at a moment.

## Step 2 — Prepare the voice

```
python <SKILL>/scripts/prepare.py "<voice file>"
```

This writes `metadata.json` and `public/voice.m4a` in the work dir. The original file is never modified.

## Step 3 — Plan the boards (storyboard.json)

Read `transcript.txt` and `references/storyboard-and-cards.md`, then write `<workdir>/storyboard.json`. One card is one board on screen.

- **Canvas**: vertical 1080×1920 by default. Use `"canvas": {"format": "16:9"}` only if the user asks for it or the video is clearly for YouTube. In 9:16, keep content out of what Reels/TikTok/Shorts cover: the `.safe` box and the `--safe-*` variables mark what's usable.
- **Think in ideas, not sentences.** Start a new board when the idea changes, not on a timer. Let a board build up while the speaker develops the idea, then wipe it. Silence and stillness are allowed, but a board that sits finished for many seconds should be gaining something.
- **Decide the drawing first.** Before any layout, ask: what picture makes this idea obvious? A metaphor is often better than a literal picture. Write it in the card's `intent`.

If the user is present and this is a long video (>5 min) or the first video with a new design, show them the board list (time · what appears) and wait for an OK. Otherwise proceed and include the list in your report.

## Step 4 — Draw (fresh by default)

Read `references/drawing-guide.md` before the first drawing. Drawing is the heart of this skill, so give it real attention.

- Write each drawing for this video, as `<workdir>/sketches/<name>.svg`, or directly inside a card's `<svg class="board">` when it depends on the board's composition.
- `<SKILL>/library/sketches/` holds a few pieces that show the style, plus any the user chose to keep. Read two or three to see the hand, then draw your own. Use a library piece as it is only when it truly fits or the user asks. Most drawings in a video should be new.
- **Look at every drawing before it goes on a board:** `python <SKILL>/scripts/sketch.py preview <workdir> <name> [name…]` writes `qa/sketches.png` at 1/3, 2/3 and finished. Open it. If it doesn't read at a glance, or the stroke order looks wrong, redraw it. Factual drawings (a heart, a circuit, a map) must also be right, and if you aren't sure, say so in your report.
- Real logos stay real. For a tool or brand on the board, use `python <SKILL>/scripts/fetch_logo.py <workdir> "ChatGPT"`, which puts it in `public/logos/`, referenced as `logos/<name>.svg`. Never redraw a logo. If one isn't found, ask the user for the file, or leave it out.

## Step 5 — Write the boards

Write one fragment per card: `<workdir>/cards/<id>.html`, an optional `<style>` plus markup. The contract and worked examples are in `references/storyboard-and-cards.md`, and Arabic rules are in `references/arabic-and-mixed-text.md`. **Read both before the first card.**

What the builder needs:

- `pen-draw` for strokes, `pen-write` for words, `wash` for soft colour. Start them on the word that says them with `data-anim-word="<i>"`. The other animations from animate (`count-up`, `scale-pop`, `highlight`, …) are available, but they don't use the marker, so most of a whiteboard video shouldn't rely on them.
- Colours only from `var(--accent-0..4) / --bg / --surface / --text / --muted`; fonts only from `var(--font-heading|body|ar-heading|ar-body|mono)`.
- No `<script>` and no remote URLs. Every animated element has a unique id prefixed with the card id.
- Arabic or mixed text sits in an element with `class="ar"` (RTL). `pen-write` is safe for Arabic because it never splits letters; `chars` and `typewriter` are forbidden on it.
- Declare **editable controls** on the words and key colours (`references/storyboard-and-cards.md` → Editable controls), so the video can be changed in an editor without code.

## Step 6 — Build and look

```
python <SKILL>/scripts/build_composition.py <workdir>
node <SKILL>/scripts/wb_browser.mjs sense <workdir>
node <SKILL>/scripts/wb_browser.mjs stills <workdir> --at 3.2,8.5,14.0
```

Fix every `[ERROR]` and re-run the build. `sense` reports what the marker really does: a drawing rushed because the next word came too soon, a drawing starting late, the pen jumping, things outside the safe area, text on text. These are worth fixing, unless you can say why not. `stills` gives real frames in seconds with no video, so look at them for each board, half drawn and finished.

## Step 7 — Render and QA

```
python <SKILL>/scripts/render.py <workdir> --draft      # first, while iterating
python <SKILL>/scripts/render.py <workdir>              # the final, once it looks right
```

This measures the board, runs `hyperframes check`, renders next to the source as `<source>_whiteboard_vN.mp4`, then runs `qa_render.py` (length, audio sync, contact sheets) and writes `<source>_whiteboard_vN_review.html`. A render takes a few times the video's length, so warn the user before a long one. `--verify` renders twice and compares the frames, for when consistency matters. HyperFrames' advice to split the file into sub-compositions (`composition_file_too_large`, `nested_structure_needs_subcomposition`) is about `public/index.html`, which is generated, so ignore it. `dead_stretch` means a board sits still for a while: worth a look, but fine if the stillness is deliberate. The `references/motion.md` it cites belongs to HyperFrames, not this skill.

Then **look** at `<workdir>/qa/contact_sheet_*.png` yourself. Check for:

- a drawing that doesn't read, or looks wrong for what is being said
- something drawn long before or after its word
- text running off screen or clipped, or a marker covering what it just wrote for too long
- Arabic letters disconnected, words in the wrong order, or the wrong font
- colours off-brand
- a board that sits empty

Fix, rebuild and re-render until clean. Don't hand over a render you haven't looked at.

Report briefly:

- the output path and the review page path
- how many boards, and how many drawings were fresh or from the library
- anything you're unsure about, with its time

Tell the user they can open the review page, pin notes at exact moments and paste them back. If a drawing came out especially well, offer to keep it: `python <SKILL>/scripts/sketch.py keep <file.svg>`. Only keep what the user says yes to.

## Direct — applying the user's notes

The user sends notes like `0:42 - the drawing is too small, make it bigger`, typed or copied from the review page.

1. Save the notes to a file (or pipe them), then run `python <SKILL>/scripts/notes.py plan <workdir> notes.txt`. Read `direct/round-NN/plan.md`. For each note it shows which board is on screen and what is being said at that moment.
2. Write the exact edit for each note in the plan, then make **only those edits** to `storyboard.json`, `cards/*.html` and `sketches/*.svg`.
3. Run `python <SKILL>/scripts/notes.py verify <workdir>`. Revert any change flagged as untargeted.
4. Build, then render. QA with `python <SKILL>/scripts/qa_render.py <workdir> <new render> --times <each note's time>` and look at those frames.
5. Reply with a short list: each note, then what you changed. Mention anything you couldn't do and why.
6. **Learn.** For each note that reveals a *general* preference ("thicker lines", "fewer words on the board"), add a rule to `<SKILL>/RULES.md` in the format given there, with the reason. Content-specific fixes are not rules. Keep rules few and sharp.

Full details: `references/direct.md`.

## Files in a work dir

`metadata.json`, `audio_16k.wav`, `transcript.json` / `.txt` / `.srt` / `.report.json`, `segments.json`, `storyboard.json`, `sketches/`, `cards/`, `public/` (index.html, voice.m4a, fonts, logos, vendor), `build_report.json`, `sense.json`, `qa/`, `direct/round-NN/`. Never delete the work dir unless asked; Direct rounds depend on it.
