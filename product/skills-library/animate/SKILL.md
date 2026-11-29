---
name: animate
description: Animate an already-cut talking-head video with motion graphics in the user's design system (HyperFrames → MP4), then apply timed fix notes ("0:42 - move the title left"). Use for "/animate", "animate this video", "add motion graphics / montage to my cut", or a list of timed notes on an animated render. Handles mixed Arabic/English speech. Does NOT cut raw footage — that is the user's CapRoughCut tool + a CapCut export. When SYRA Studio's tools are connected, the built video goes into SYRA Studio as a project and every change after that goes through its tools (labelled, checked, undoable), with the user's check (asked in the chat, with times) and the render there.
---

# animate — motion graphics + montage for a finished cut

Two jobs, one skill:

- **Animate** (Step 2): cut video → word-level transcript → storyboard → designed cards → HyperFrames render → QA. Output: `<cut>_animated_vN.mp4`, same length as the cut, audio untouched.
- **Direct** (Step 3): the user's timed notes → a precise fix plan → change only those things → re-render → QA → turn reusable lessons into rules.

Cutting is out of scope. The user cuts with their own CapRoughCut tool, fixes it in CapCut, and **exports an MP4 from CapCut**. That MP4 is this skill's only input. If you're handed a raw recording or a CapCut draft folder instead, stop and ask for the CapCut export.

This skill is written for any agent and any LLM. "Ask the user" means use your question tool if you have one, otherwise ask in plain text. Paths below are relative to this skill's folder (`<SKILL>`); scripts are plain Python, so run them the same way on Windows, macOS or Linux.

## Before anything: read the house rules

1. Read `<SKILL>/RULES.md`. It holds every lesson from past corrections. It overrides defaults in this file.
2. Read `<SKILL>/config.local.json` (this machine's settings; `config.json` holds the shared ones). Its `python` is the interpreter to use; on the user's machine this is the CapRoughCut venv, which already has faster-whisper and CUDA. If it's missing or empty, use `python`. Every command below written `python` means this interpreter.
3. First run on a machine: `python <SKILL>/scripts/doctor.py`. Fix anything marked `[!!]`.

## Working in SYRA Studio (when its tools are connected)

SYRA Studio is the team's video editor. When its MCP tools are there (`get_app_info` answers), the built video
becomes a SYRA Studio project that the user can play, check, tweak and undo, and you change it only through those
tools. When they aren't there, run everything as written below and skip every "In SYRA Studio" line.

- **Until the handoff, work as always.** Steps 0–6 (design, transcript, footage, storyboard, logos, cards, build)
  happen in the work dir with this skill's scripts.
- **The handoff** (Step 7): after a clean build, copy the built project into SYRA Studio's projects folder, then open
  it: `syra_handoff.py <workdir> --name "<cut name> animated"`, then `open_project(<the folder it printed>)`. It opens
  in a window of its own and becomes the active project.
- **Several projects can be open, one window each.** Tools act on the window the user used last. Keep the
  `projectId` that `open_project` returns, and pass it to every tool when `list_open_projects` shows more than one.
- **After the handoff, the SYRA Studio project is the video.**
  - Never run this skill's scripts on that folder, and never write its files directly: a direct write shows in the
    user's history as an unlabelled "External change". Reading its files is fine.
  - Don't rebuild from `storyboard.json` either: a rebuild would wipe what the user changed in the app (they change
    a card's words, colour and size themselves, in the inspector's Simple mode).
  - Start each request with `get_project` (clips, times, the elements and their handles). When the user says "this",
    call `get_selection`.
- **Every request is a task.** `begin_task(label)` before the first change, `end_task()` when it is done, also when
  you stopped early or something failed. Changes that belong together go in one `begin_group(label)` / `end_group()`:
  one undo step for the user. `undo_group()` takes back your last step; `snapshot(label)` before a risky change.
- **How to change things:**
  - **A card's text, colour or size:** `set_control(control, value)`, never a rewrite. `get_selection` lists the
    controls of what the user selected, so "make this bigger" is a `set_control`. A value outside its limits is
    refused, with the limits.
  - **Timing:** `move_clip`, `trim_clip`, `split`, `delete`, `add_clip`, `nudge`, `add_marker`. They snap to frames
    and carry the clip's animations. The talent's video and its sound are never cut, moved or sped up, and the cards
    are timed to the words, so don't use the tools that close gaps or change speed: `ripple_trim`, `ripple_delete`,
    `extract`, `insert_clip`, `cut_words`, `set_clip_speed`, `rate_stretch`.
  - **Anything else in code** (a card's layout, an animation, CSS): read the project's current file, change only what
    is needed, and write the whole file back with `write_file(path, content, label)`. The label is what the user sees
    in History ("Moved the title left"). It is checked at once and never refused for a finding: read its `summary`
    and fix what it lists.
  - **A new logo or picture:** fetch it into the work dir as usual (`fetch_logo.py`), then `import_media([its full
    path])`, and use the path it returns in a `write_file`.
  - **A font the project doesn't have:** `add_font(family)` for SYRA Studio's own (Montserrat, JetBrains Mono, IBM
    Plex Sans Arabic), or `add_font(family, path)` for a file. Never copy font files or write `@font-face` by hand.
  - **Only when the user asks:** captions (`transcribe` the talent's video, by its path from `list_media`, then
    `job_status` until complete: the first time it downloads a 3 GB speech model; then `add_captions` with the design
    system's font in its `settings`; `export_captions("srt")` writes an SRT), a sound effect (`list_sounds`,
    `add_sound`, then `set_clip_audio` for its level and fades), an effect or transition on a card's clip
    (`list_effects`, `apply_effect`, `set_effect`, `apply_transition`). An effect overrides that clip's own GSAP filter and clip-path tweens while it is on.
- **Animation you write:**
  - Plain `tl.to(...)` / `tl.fromTo(...)` lines, never through a helper function: SYRA Studio's animation tools only
    edit plain lines.
  - Animate `x`, `y`, `scale` and `opacity`. Never `letterSpacing`, `wordSpacing`, `fontSize`, `left`, `top` or
    margins: they are lint errors.
  - Never animate a property a control owns (`references/storyboard-and-cards.md` → Editable controls).
- **Lint:** `end_group` and `write_file` return the lint, and the user sees it in History, under that step. Fix every
  error before the next step; warnings can wait. `lint` checks the whole project as a render does.
- **Ask in the chat, with the time.** To have the user check something, first `end_task()`, then `seek(time)` to the
  first place, and ask in the chat, saying where to look: "look at 0:12", "check 0:40 to 0:46". They watch it on
  SYRA Studio's timeline, or full screen, which has a timeline too (History's "Show at" on a step jumps there), and
  answer in the chat. Apply their answer as a new task. SYRA Studio has no plan, progress or review tools.
- **If a tool answers `interrupted_by_user`,** the user pressed Take over. Don't retry: call `get_project` to see
  what they changed, then decide with them.
- **To see your result:** `render_frame(time)` or `contact_sheet(times)` (up to 10 frames in one picture). Seeing
  tools need no task.
- **Render through SYRA Studio:**
  - `render("high")`. It needs no task. It lints strictly first; if it answers `refused_lint_errors`, fix them and
    render again.
  - It runs as a job: `job_status(id)` every 10–30 s until it is complete. Its `file.path` is inside the project
    folder.
  - Then `python <SKILL>/scripts/render.py <workdir> --from "<the project folder>/<file.path>"`. It copies the render
    next to the cut as `<cut>_animated_vN.mp4`, runs QA and writes the review page, as a normal render does.
  - Another format or only a part, only when the user asks: `exportAs` (`"vertical"`, `"square"`, `"landscape-4k"`,
    `"transparent-mov"`, `"audio-wav"`) or `range: {start, end}`. Those files stay in the project's `renders/`; never
    give them to `render.py --from`, which checks the full cut.

## Step 0 — Design system (once, not per video)

The look comes from `<SKILL>/design/`. If `design/tokens.resolved.json` exists, skip to Step 1.

1. The user picks a style on Refero Styles (https://styles.refero.design) and gives you the link. Open it and save its DESIGN.md **word for word** as `<SKILL>/design/DESIGN.md`. If you can't open the page, say so and ask the user to click **Copy.md** and paste it.
2. `python <SKILL>/scripts/design.py extract` lists every colour and font in it.
3. Write `<SKILL>/design/tokens.json`, mapping the brand's roles faithfully (schema and rules in `references/design-system.md`). Never invent colours. Never "improve" the brand.
4. `python <SKILL>/scripts/design.py build` downloads the fonts as local files, adds an Arabic companion font, checks contrast, and writes `tokens.css`.
5. Show the user the main colours, fonts and Arabic companion font, and get a yes.

## Step 1 — Transcribe the cut (Whisper large-v2, any language mix)

```
python <SKILL>/scripts/transcribe.py "<cut.mp4>" --glossary "Syra,CapCut,Claude"
```

- The work dir is `<cut folder>/<cut name>_animate/`. Every intermediate file lives there.
- Language is **auto** and multilingual: the talent may switch AR↔EN mid-sentence. Don't pass `--language` unless the report shows detection clearly failed. Details: `references/transcription.md`.
- Put every product, tool or person name you expect in `--glossary`, plus `config.json → glossary`. This keeps English terms in Latin script.
- Then read `transcript.report.json`. For each low-confidence word or suspicious span, check it against the words around it. Fix obvious ASR errors **in `transcript.json` only by editing `text`**, and never touch `start`/`end`. Typical fixes: brand spelling, an English term written in Arabic letters (`داشبورد` → `dashboard`), or a translated term the talent said in English.
- `transcript.txt` is the readable version, one line per sentence with word-index ranges. `python <SKILL>/scripts/find_words.py <workdir> "term"` gives exact times for any word or phrase in Arabic or English. `--at 1:15` shows what is said at a moment.

## Step 2 — Prepare the footage

```
python <SKILL>/scripts/prepare.py "<cut.mp4>"
```

This writes `public/input-video.mp4`, a seek-safe copy (the original is never modified). It also writes `face.json` (where the face is, which side graphics go on, and the panel crop) and `cuts.json` (jump cuts, used for punch-in zooms). If it finds no face, set `talent_position` in `config.json` (left/center/right) and say so.

## Step 3 — Plan the edit (storyboard.json)

Read `transcript.txt`, `face.json` and `references/storyboard-and-cards.md`, then write `<workdir>/storyboard.json`.

What the user asked for, every time:

- **Talent on screen the whole time.** Each card is either `layout: "full"` (talent full screen, graphic in a zone that avoids the face) or `layout: "panel"` (talent in a framed panel on the **right**, graphic on the **left**). There is no layout that hides the talent.
- **Motion graphics that match the words.** Use short titles, key words, numbers, simple diagrams, and the **real logo** of every tool named. Each element appears **as the word is said** (`data-anim-word`).
- **Only the design system's colours, fonts and shapes.** No generic default look.
- **Never touch the voice or footage.** Length equals the cut, always. The builder enforces this.
- **It must feel like an edited YouTube video, not a slideshow.** Vary layouts and card types. Use panel for dense or explanatory stretches and full for personal or emotional ones. Leave breathing room with no card. Punch-ins hide jump cuts.

Pacing: about 1 card per 8–12 s for videos under 3 min, and 12–20 s for 3–10 min. Use more when the talent lists numbers or tools, fewer for stories. Each card stays on screen for at least 1.5 s, and panel stretches last at least 3 s. Merge neighbours rather than bouncing the layout.

If the user is present and this is a long video (>5 min) or the first video with a new design, show them the card list (time · layout · what appears) and wait for an OK. Otherwise proceed and include the list in your report.

## Step 4 — Logos and assets

For every tool, brand or product named on screen:

```
python <SKILL>/scripts/fetch_logo.py <workdir> "ChatGPT" "Notion" "CapCut"
```

Logos land in `public/logos/` and are referenced as `logos/<name>.svg`. **Never redraw a logo.** If one isn't found, ask the user for the file. Leaving the logo out is better than faking it.

## Step 5 — Write the cards

Write one fragment per card: `<workdir>/cards/<id>.html`, containing an optional `<style>` plus markup. The contract, every `data-anim` kind and worked examples are in `references/storyboard-and-cards.md`. Arabic and mixed text rules are in `references/arabic-and-mixed-text.md`. **Read both before writing the first card.**

Non-negotiables:

- Colours come only from `var(--accent-0..4) / --bg / --surface / --text / --muted / --on-accent`. Fonts come only from `var(--font-heading|body|ar-heading|ar-body|mono)`. Corners come from `var(--radius-card)`.
- Use no `<script>` and no remote URLs. Motion is declared with `data-anim-*`, and every animated element has a unique id prefixed with the card id.
- Arabic or mixed text sits in an element with `class="ar"` (RTL). Never use `chars`/`typewriter` on Arabic, because it breaks letter joining. Use `words`, `mask-reveal` or `blur-in` instead.
- Keep text short: a title of ≤ 6 words and a supporting line of ≤ 12 words. Sizes for 1920×1080: headings 64–120 px, body 36–48 px, labels ≥ 28 px.
- Declare **editable controls** (`references/storyboard-and-cards.md` → Editable controls): each card's words, key colour and size, so the video can be changed in an editor without code.

## Step 6 — Build

```
python <SKILL>/scripts/build_composition.py <workdir>
```

Fix every `[ERROR]` and re-run. Treat warnings as defects unless you can explain why one is fine, especially the face overlap, empty card, off-palette colour and Arabic-direction warnings. The builder writes `public/index.html` and `index.motion.json`, so HyperFrames checks that every card actually appears.

Before the final render, check the controls at their limits (`--controls max`, then `render.py --check-only`, then build normally — `references/storyboard-and-cards.md` → Editable controls).

## Step 7 — Render and QA

```
python <SKILL>/scripts/render.py <workdir>            # add --draft while iterating
```

This runs `npx hyperframes check` (lint, layout overflow, contrast and motion), then renders 1920×1080 next to the cut as `<cut>_animated_vN.mp4`. It then runs `qa_render.py`, which checks length, audio sync, frames at the start, middle, end and every card's hero moment, and faces covered. Finally it writes `<cut>_animated_vN_review.html`.

Then **look** at `<workdir>/qa/contact_sheet_*.png` yourself. Check for:

- graphics covering the face
- text running off screen or clipped
- Arabic letters disconnected, words in the wrong order, or the wrong font
- colours off-brand
- a card that is empty or unreadable
- a jarring layout jump

Fix, rebuild and re-render until clean. Don't hand over a render you haven't looked at.

Report briefly:

- the output path and the review page path
- how many cards and the layout mix
- the logos used
- anything you're unsure about, with its time

Tell the user they can open the review page, pin notes at exact moments and paste them back.

**In SYRA Studio**, Step 7 goes like this instead:
1. Run `render.py <workdir> --check-only` and fix what it finds, in the work dir.
2. `syra_handoff.py <workdir> --name "<cut name> animated"`, then `open_project` with the folder it printed (keep
   its `projectId`).
3. `begin_task("Finishing <cut name>")`. Run `lint` and fix every error through the tools, then `end_task()`.
4. Ask the user in the chat to check each card, naming each card's time ("the title card at 0:04, the chart at
   0:31…"). Apply their notes through the tools, each request as its own task.
5. Once the user says it is right: `render("high")`, `job_status` until it is complete, then
   `render.py <workdir> --from "<the project folder>/<file.path>"`.
6. Look at the QA contact sheets as above. Fix through the tools and render again if needed.
7. Report as above. (`render` needs no task; fixes after QA are tasks of their own.)

## Direct — applying the user's notes

The user sends notes like `0:42 - the title covers my face, move it to the left`, typed or copied from the review page.

1. Save the notes to a file (or pipe them), then run `python <SKILL>/scripts/notes.py plan <workdir> notes.txt`. Read `direct/round-NN/plan.md`. For each note it shows which card is on screen and what is being said at that moment.
2. Write the exact edit for each note in the plan, then make **only those edits** to `storyboard.json` and `cards/*.html`. A note about a missing graphic means adding a card. A note about timing means changing `start`/`end` or the cue word. A note about position means changing the zone, layout or CSS.
3. Run `python <SKILL>/scripts/notes.py verify <workdir>`. Revert any change flagged as untargeted.
4. Build, then render. QA with `python <SKILL>/scripts/qa_render.py <workdir> <new render> --times <each note's time>` and look at those frames.
5. Reply with a short list: each note, then what you changed. Mention anything you couldn't do and why.
6. **Learn.** For each note that reveals a *general* preference ("titles never over the face", "logos bigger", "no bounce easing"), add a rule to `<SKILL>/RULES.md` in the format given there, with the reason. Content-specific fixes like a typo or a wrong time are not rules. Keep rules few and sharp, and edit an existing rule instead of adding a near-duplicate.

Full details: `references/direct.md`.

**In SYRA Studio:** `notes.py plan` still tells you which card is on screen and what is said at each note's time,
as built; when cards were moved in the app since, `get_project` (or `render_frame` at the note's time) says which
card is there now. Then make each change in the project through the tools (one task, one group per round, a label
per change), never in `storyboard.json` or `cards/` followed by a rebuild. Skip `notes.py verify`. Check the noted
times with `contact_sheet`, then ask the user as above. Render again through SYRA Studio (`render.py <workdir>
--from …`), and still learn rules into `RULES.md`.

## Files in a work dir

`metadata.json`, `audio_16k.wav`, `transcript.json` / `.txt` / `.srt` / `.report.json`, `segments.json`, `face.json`, `cuts.json`, `storyboard.json`, `cards/`, `public/` (index.html, input-video.mp4, fonts, logos, vendor), `build_report.json`, `qa/`, `direct/round-NN/`. Never delete the work dir unless asked; Direct rounds depend on it.
