---
name: reels-auto
description: Fully automated brand reels (Instagram Reels, TikTok, Shorts) from a written reel script plus its voiceover. The voiceover is the only source of truth; the script's visuals are suggestions. The skill directs the reel (which moments are AI-generated inserts, which are motion graphics), generates the AI inserts itself in Google Flow through the user's local flow-mcp (Flow's own credits — free stills, Omni 1.1 Flash clips), builds motion graphics, captions, a sound bed and the brand's closing frame, and renders a finished 1080x1920 MP4 in the brand's style (SYRA by default). It stops at three checkpoints for the user to check results — plan + stills (free), clips (after spending credits), final render. Use for "automate this reel", "make the reel end to end", "reel-auto", or timed notes on a reel made with this skill. For a reel where a human generates the clips by hand, use the `reels` skill instead. When SYRA Studio's tools are connected, the finished reel goes into SYRA Studio as a project and every change after that goes through its tools (labelled, checked, undoable), with the last check and the render there.
---

# reels-auto: a reel from script and VO to finished MP4, with three checks

Same director and editor as the `reels` skill, plus an autopilot that makes the AI inserts in **Google
Flow** through the user's local **flow-mcp** (github.com/GTAI-1/flow-mcp). flow-mcp drives Flow's own
web interface in its own Chrome window, so generation spends **Flow credits**: stills are free, and an
Omni 1.1 Flash clip costs about 7–15. Google's paid video API is never used.

The voiceover is the reel's only truth. Everything in the script besides it is a suggestion: you are
the director (see `references/directing.md`).

**The user checks results at three points, and you never pass one without their answer:**

| checkpoint | what they see | what their yes means |
|---|---|---|
| **1 · plan + stills** | the beat list, the motion-graphics draft, every shot's first frame (all free), and the credit estimate | they approve the plan **and the spend** of about N credits |
| **2 · clips** | every generated clip, graded, in the window the edit will use | the footage is right (or they name shots to redo, which spends again) |
| **3 · final** | the rendered reel and its review page | done, or notes |

`<SKILL>` is this folder. Run every python script with the interpreter in `config.local.json → python` if it is set
(this machine's settings: python, `flow.mcp_dir`, chrome. `config.json` holds the shared settings and never machine paths).
- On Windows / PowerShell (Antigravity): `& "<config.local.json → python>" <SKILL>/scripts/<script>.py <args>`
- In bash / virtualenv: `python <SKILL>/scripts/<script>.py <args>`

## Before anything

1. Read `RULES.md`, then `brand/<brand>/BRAND.md`. Note the prime directive: **Zero terminal work for the user**. The user has no technical background. Never ask them to open a terminal, run commands, install packages, or edit config files. Execute all scripts, setups, and checks yourself.
2. First run on a machine or if any dependencies are missing:
   Run doctor to check readiness:
   `python <SKILL>/scripts/doctor.py`
   If any items are missing, unconfigured, or need setup:
   - **Do all installations yourself**: Run `python <SKILL>/scripts/setup.py`. If it reports missing system
     tools (FFmpeg, Node), ask the user in chat first, since installing them accepts the installers'
     agreements. On a yes, run `setup.py --install-system`. setup.py also applies the skill's local fix to
     flow-mcp (`scripts/patches/flow_mcp_patch.py`), so downloads wait for Flow to finish rendering.
     It automatically installs Python requirements (`pip install -r requirements.txt`), system dependencies (ffmpeg, Node.js via winget/brew if needed), clones and builds `flow-mcp` into `~/flow-mcp`, sets up `config.local.json` (`python` and `flow.mcp_dir`), initializes HyperFrames (`npx hyperframes doctor`), and automatically opens Google Flow in Chrome.
   - **Browser sign-in (the only human step)**: The Chrome window opens automatically on their screen. Simply tell the user in chat:
     *"I have opened Google Flow in Chrome for you. Please sign into your Google account in that window, open or create a Flow project, and keep it open. Let me know once you're signed in!"*
     *(Never tell the user to run `npm run login` or any terminal command. If the window was closed, run `python <SKILL>/scripts/flowapi.py open` to re-open it).*
   - Once the user confirms, verify with `python <SKILL>/scripts/flowapi.py` and proceed.
3. Nothing else needs to be running. `autopilot.py` starts flow-mcp's Flow driver itself from
   `config.local.json → flow.mcp_dir` with no panel (`scripts/flow_owner.mjs`), and it works in Flow's own
   Chrome window. If Antigravity's or Claude's `flow` MCP server is registered and running, that one is used instead.
   Don't open Flow Studio: the user doesn't want the panel.

## Working in SYRA Studio (when its tools are connected)

SYRA Studio is the team's video editor. When its MCP tools are there (`get_app_info` answers), the finished reel
becomes a SYRA Studio project that the user can play, check, tweak and undo, and you change it only through those
tools. When they aren't there, run everything as written below and skip every "In SYRA Studio" line.

- **Until the handoff, work as always.** Directing, stills, Flow clips and the first full build happen in the reel
  folder with this skill's scripts. Checkpoints 1 and 2 stay in the chat: they approve money, and there is no
  SYRA Studio project yet.
- **The handoff** (step 4): build without rendering, copy the built project into SYRA Studio's projects folder, then
  open it:
  `autopilot.py finish <reel> --no-render`, then `syra_handoff.py <reel> --name "<reel title>"`, then
  `open_project(<the folder it printed>)`. It opens in a window of its own and becomes the active project.
- **Several projects can be open, one window each.** Tools act on the window the user used last. Keep the
  `projectId` that `open_project` returns, and pass it to every tool when `list_open_projects` shows more than one.
- **After the handoff, the SYRA Studio project is the reel.**
  - Never run this skill's scripts on that folder, and never write its files directly: a direct write shows in the
    user's history as an unlabelled "External change". Reading its files is fine.
  - Don't rebuild from `reel.json` either: a rebuild would wipe what the user changed in the app (they change a
    card's words, colour and size themselves, in the inspector's Simple mode).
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
    and carry the clip's animations. `slip_clip` picks which part of an insert plays; `set_clip_speed` changes an
    insert's speed and its length (faster leaves a gap: fill it with `trim_clip`). The sound (`reel-audio`:
    voiceover, bed and effects in one file) is never cut, moved or sped up, and every beat is timed to it, so never
    pass `ripple`, and don't use `ripple_trim`, `ripple_delete`, `extract`, `insert_clip` or `cut_words`.
  - **Anything else in code** (a card's layout, an animation, CSS, a caption's words): read the project's current
    file, change only what is needed, and write the whole file back with `write_file(path, content, label)`. The
    label is what the user sees in History ("Moved the b04 title left"). It is checked at once and never refused for
    a finding: read its `summary` and fix what it lists.
  - **New media** (a re-made clip, a new sound): make it in the reel folder as usual, then `import_media([its full
    path])`. Use the path it returns, with `add_clip` or as a card's `src` in a `write_file`.
  - **A font the project doesn't have:** `add_font(family)` for SYRA Studio's own (Montserrat, JetBrains Mono, IBM
    Plex Sans Arabic), or `add_font(family, path)` for a file. Never copy font files or write `@font-face` by hand.
  - **Sound:** a sound effect from the app's library with `list_sounds` and `add_sound`; a sound's level and fades
    with `set_clip_audio`; `get_mix` shows the mix. Never `clean_audio` the reel's sound.
  - **Only when the user asks:** an effect or transition (`list_effects`, `apply_effect`, `set_effect`,
    `apply_transition`; an effect overrides that clip's own GSAP filter and clip-path tweens while it is on), or an
    SRT file (`transcribe("audio/mix.wav")`, `job_status` until complete, then `export_captions("srt")`). The reel
    has its own captions: never add SYRA Studio's (`add_captions`) over them.
- **Animation you write:**
  - Plain `tl.to(...)` / `tl.fromTo(...)` lines, never through a helper function: SYRA Studio's animation tools only
    edit plain lines.
  - Animate `x`, `y`, `scale` and `opacity`. Never `letterSpacing`, `wordSpacing`, `fontSize`, `left`, `top` or
    margins: they are lint errors.
  - Never animate a property a control owns (`references/cards.md` → Editable controls).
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
  - Then finish it in the reel folder: `render.py <reel> --from "<the project folder>/<file.path>" --project "<the
    project folder>"`. It puts the exact sound mix back, tags the colour, runs QA and writes the review page, as a
    normal render does. **When the sound was changed in the app** (`get_mix` lists a sound clip besides
    `reel-audio`, or a level, fade, duck or fader that isn't 0), use `--keep-audio` instead of `--project`: it keeps
    SYRA Studio's mix, which its render brings to −14 LUFS. QA's length line fails when the reel's length was
    changed in the app: that one is expected, say so.
  - Another format or only a part, only when the user asks: `exportAs` (`"square"`, `"landscape"`,
    `"transparent-mov"`, `"audio-wav"`) or `range: {start, end}`. Those files stay in the project's `renders/`; never
    give them to `render.py --from`.

## The run

Do every step without stopping, except at the three checkpoints.

**1. Direct** (exactly as in `reels`):

```
python <SKILL>/scripts/new_reel.py "<script.md>" "<voiceover>" --name reel-01 [--out <folder>]
```

Then:
- Write `reel.json` (`references/reel-json.md`, `references/directing.md`), with:
  - the beats (about 60% AI inserts, 40% motion graphics)
  - the pauses
  - the shots, with prompts per `references/prompts.md`. Choose **t2v or i2v per shot** (`prompts.md`):
    i2v when the opening frame must be exact or a free preview is worth having, t2v for open shots. A shot
    mixes shots of people with shots of places, objects and details: people are central (faces, hands, bodies
    carry the feeling), just not in every single shot. Add a `cast` only when the same person must appear again
  - the light, the sound, and how the reel arrives at the closing logo (`closing.transition`)
- Write `cards/<id>.html` for every motion-graphics beat. **Read `references/motion-craft.md` first:** it is
  the creative brief, and the bar is high. Then read `references/cards.md` for the contract, including
  **Editable controls**: every card declares the controls a person would reach for (its words, a colour,
  a size), so the reel can be changed in an editor without code.
- Run everything else in one call:
  `python <SKILL>/scripts/autopilot.py draft <reel>`
  (retime, brief, sound, draft build, stills, safe zones). Fix every error, lint line and safe-zone line.
- **Self-review** every motion-graphics beat in `snaps/` against `references/motion-craft.md`. Redesign
  any beat that fails, and after a fix re-capture only that beat: `snap.py <reel> --beats b04`. Look at
  all the stills in one pass, not one by one.
- **Check the controls at their limits** (`references/cards.md` → Editable controls):
  `build_reel.py <reel> --draft --controls max`, then `qa_reel.py <reel>`. Fix every safe-zone line.

**2. Stills (free):**

```
python <SKILL>/scripts/autopilot.py stills <reel>
```

This draws each i2v shot's first frame (and creates a Flow character only for a recurring person in a
text→video shot).
**Look at every still yourself** before showing the user. Fix and redraw what is wrong:
`--only s02 --redo`, after editing the prompt.

**✔ CHECKPOINT 1.** Send the user `auto/checkpoint-1.html` (and `snaps/contact-sheet*.jpg`) with clickable `file:///` links:
- the beat list in a few lines
- the AI share
- the credits estimate (`autopilot.py estimate <reel>`)
- the credits Flow shows left

Ask them to approve the plan and the spend. **Wait.** Apply any changes they ask for, redraw stills as
needed, and show them again.

**3. Clips (spends credits).** Only after an explicit yes covering the amount. Run it as a background
command, since generations are paced 25–70 s apart (in Antigravity, launch with `run_command` and wait for the completion notification; never poll in a loop):

```
python <SKILL>/scripts/autopilot.py clips <reel> --approve-spend <N the user approved>
```

It never spends more than N in total, and never more per shot than `flow.max_credits_per_shot` (Flow's
own quote is checked first). It saves `inserts/<shot>.mp4` and runs `ingest.py` (conform + house grade +
window). Every job is recorded before waiting, so if anything stops, run the same command again: it
resumes and never generates twice.

**Look at every clip yourself** (`inserts/<id>-sheet.png`, `auto/checkpoint-2.html`) against its purpose
and checks. A clip that fails (wrong action, someone speaking, readable garbage, broken hands, a cut
inside the shot) is a redo candidate. Propose it, with the reason and the changed prompt. Don't redo it
silently, because a redo costs credits.

**✔ CHECKPOINT 2.** Send `auto/checkpoint-2.html` (with a clickable `file:///` link): the credits spent, and your redo proposals. **Wait.**
- A redo needs its own yes and amount:
  `autopilot.py clips <reel> --only s03 --redo --approve-spend <n>`
- Adjusting where a clip starts or its speed is free: set `shot.in` / `shot.speed`, then
  `ingest.py --only <id>`.
- Add sound events for actions now visible in the clips.

**4. Finish:**

```
python <SKILL>/scripts/autopilot.py finish <reel>
```

This runs sound → build → stills → render → QA → the review page.

**In SYRA Studio:**
1. `autopilot.py finish <reel> --no-render` (sound → build → stills, no render). Look at `snaps/` and fix what's
   wrong, still in the reel folder.
2. `syra_handoff.py <reel> --name "<reel title>"`, then `open_project` with the folder it printed (keep its
   `projectId`).
3. `begin_task("Finishing <reel title>")`. Run `lint` and fix every error through the tools, then `end_task()`.
4. Checkpoint 3 below happens in the app.

**✔ CHECKPOINT 3 in SYRA Studio:**
- Ask the user in the chat to watch the reel in SYRA Studio, naming the times of the beats to check ("the hook at
  0:02, the product shot at 0:11…"). Apply their notes through the tools, each request as its own task.
- Once the user says it is right: `render("high")`, `job_status` until it is complete, then
  `render.py <reel> --from … --project …` (or `--keep-audio`, above).
- Send the MP4 and its review page. (`render` needs no task.) Later notes go through the tools too (see Notes, below).

**✔ CHECKPOINT 3.** Send the MP4 and its review page (`<name>_vN_review.html`, with clickable `file:///` links), the QA lines worth knowing, and the credits
spent. **Wait.** When the user is done generating for the session, `autopilot.py stop <reel>` stops the
Flow driver (the Flow window stays signed in). Notes go through `notes.py` exactly as in `reels`. **In SYRA Studio:** `notes.py plan` still tells you
which beat is on screen and what is said at each note's time, as built; when clips were moved in the app since,
`get_project` (or `render_frame` at the note's time) says what is there now. Then make each change in the project
through the tools (one task, one group per round, a label per change), never by rebuilding; skip `notes.py verify`.
Render again through SYRA Studio. A final render that passes QA
records its motion-graphics ideas in `memory/history.jsonl`.

## Money and safety rules

- Never spend credits before checkpoint 1 is approved, and never more than the approved amount. Free
  stills need no approval.
- Never regenerate a clip whose job finished without a file arriving. It is in the Flow project:
  fetch it with flow-mcp's free download (`flow_download`). The autopilot does this itself. It runs one
  clip at a time, compares the Flow balance before and after, and when flow-mcp gives up early (often
  "Flow's tile menu has no Download item": the clip is still rendering) it waits for the new tile and
  downloads it free. A failure with no change in the balance cost nothing and may be run again.
- First frames are the stills already in the Flow project (`asset:<title>`), never re-uploaded. An upload
  makes Flow show a "Rights to use this image" dialog that only the user may answer.
- Look at every clip to its last frame. A camera move that reveals a person the still didn't show
  (a tilt from hands up to a face) lets the model invent a new face. Use the part before the reveal, or
  give the shot a last frame of the real cast.
- If Flow is signed out, has no project open, shows a check or challenge, or reports a problem, run
  `python <SKILL>/scripts/flowapi.py open` to bring the window to front and ask the user in chat to check it.
  They fix it directly in the Flow Chrome window (zero terminal commands). Never sign in yourself, never solve a
  challenge, and never work around Flow's pacing.
- flow-mcp automates Flow's website, which Google may change, and automated use may be against
  Google's terms. The user runs it on their own account by their own choice. Mention this once when
  setting it up.

## Everything else

Directing, cards, sound, notes, brand constants and the files in a reel folder work exactly as in the
`reels` skill: see the references here. Auto-specific files are `auto/state.json` (every Flow job, its
status and credits) and `auto/checkpoint-*.html`.
