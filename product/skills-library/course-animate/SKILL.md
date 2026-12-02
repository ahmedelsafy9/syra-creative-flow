---
name: course-animate
description: course-animate — make a whole course of educational motion-graphics videos (e.g. 12 lessons) from voiceovers and their scripts, every lesson in one course style built from a look the user picks in SYRA Studio's style library, the category's primary palette, the subcategory's secondary (support) palette and the SYRA brand, with sound design and a music bed, through SYRA Studio (HyperFrames → MP4). A course session takes the inputs, asks the user for the look and the palettes, designs the course frame, gets the user's approval on the frame and a 3-second sample, then runs one lesson session per video in parallel and checks that they match. Several courses at once: a root session starts one course session per course. Use for "make this course", "make these courses", "animate the course in <folder>", "course videos", "/course-animate", a course session's brief ("you are the course session for …"), a lesson session's brief ("you are the lesson session for lesson N of <course>"), or timed notes on a course lesson. Voiceover only, no person on screen. Not for talking-head cuts (animate) or the مستقبل مصر series (mostaqbal-misr-animate).
---

# course-animate — a whole course, every lesson the same series

A course comes in as a folder: one voiceover and one script per lesson, and an overview. It goes out as one finished
1920×1080 video per lesson, every one in the same course style, so a learner who watches lesson 1 and lesson 9
knows at a glance they are the same course. The bar is **impressive**: every lesson designed with full creative
effort, never a slideshow, never a template filled in twelve times.

Three roles use this skill, in a tree. Find yours first:

```
root session          only when the user gives several courses: starts and watches one course session per course
└─ course session     one course: asks the user for its look and palettes, holds the checkpoints, starts its lessons
   └─ lesson session  one lesson, alone, while the user is away
```

- **The root session** (the user gave you several course folders): read `references/courses.md` and follow it. It
  starts one course session per course and watches them; it never designs a course or decides for the user.
- **A course session** (the user gave you one course folder, or your brief says "you are the course session for …"):
  read `references/orchestrate.md` and follow it. It takes the inputs, **asks the user to pick the course's look in
  SYRA Studio and to give its palettes before anything is designed**, builds the course style, holds the two
  checkpoints with the user, starts and watches the lesson sessions, and checks the course at the end.
- **A lesson session** (your brief says "you are the lesson session for lesson N"): read `references/lesson.md` and
  follow it. You make one lesson, alone, start to finish, with nobody to ask.
- **Notes on a finished lesson** ("L03 0:42 - make the title bigger"): `references/direct.md`, in that lesson's SYRA
  Studio project.

The voiceover is each lesson's master timeline. Never cut, move, speed up or change it; every graphic and sound is
timed to it.

This skill is written for any agent and any LLM. Paths below are relative to this skill's folder (`<SKILL>`); scripts
are plain Python, so run them the same way on Windows, macOS or Linux.

## What makes twelve videos one series

The **course style** (`<course>/_course/style/`, `references/course-style.md`) is made once by the course session and
read by every lesson. It is built from five layers, each changing at a different speed:

| layer | where | the same across | holds |
|---|---|---|---|
| brand | `<SKILL>/brand/` | every course | the SYRA mark (always on screen), the type when the brand sets one |
| category | `<SKILL>/categories/<category>/palette.json` | every course of the category | the primary palette: hero colours and the frame |
| subcategory | `<SKILL>/categories/<category>/<subcategory>/palette.json` | every course of the subcategory | the secondary palette: support colours (diagrams, charts, icons, highlights, secondary cards) |
| look | SYRA Studio's style library, picked by the user per course; saved in `<course>/_course/style/look/` | every lesson of the course | the materials, drawing language, motion and sound character (never its colours or logo: the palettes and the brand win) |
| course | `<course>/_course/style/` | every lesson of the course | the frame (background, intro, outro, logo overlay, their fixed sounds), the visual language (`style.md`), the sound language and music bed (`sound.md`, `chrome/music-bed.wav`), the series devices |

And one plan: `<course>/_course/plan.md`, written by the course session from all the scripts at once. It holds the
course's arc, the **series devices** (the recurring moves every lesson makes the same way: how a key term is shown,
how a lesson recaps, how a do/don't is set, how the chapter's colour is used) and, per lesson, its main ideas and the
visual ideas reserved for it, so twelve sessions working at the same time don't all reach for the same picture.

The frame and the devices are the same everywhere. The body of every lesson is designed fresh for its own script, in
the course's language: two lessons should feel like the same course and never like copies of each other.

## Before anything (both roles)

1. Read `<SKILL>/RULES.md`. It holds every lesson from past corrections. It overrides defaults in this file.
2. Read `<SKILL>/config.local.json` (this machine's settings; `config.json` holds the shared ones). Its `python` is
   the interpreter to use; on the user's machine this is the CapRoughCut venv, which already has faster-whisper and
   CUDA. If it's missing or empty, use `python`. Every command below written `python` means this interpreter.
3. First run on a machine (the root session, or the course session when there is no root):
   `python <SKILL>/scripts/doctor.py`. Fix anything marked `[!!]`.

## The course folder

The user's folder holds their files: the voiceovers, the scripts, the overview. Never change or move them. Everything
this skill makes goes in `<course>/_course/`, and the finished videos in `<course>/output/`:

```
<course>/_course/
  course.json        the lessons: number, code (V1.2), chapter, title, voiceover, script; written by course.py init,
                     completed by the course session from the overview. Every lesson session reads it.
  scripts/LNN.txt    each script's text
  palette.json       only when the user gave this course its own colours (else the category's are used)
  plan.md            the course plan (above)
  ideas.md           the scene ideas each lesson used (course.py idea), so the others can avoid them
  style/             the course style (references/course-style.md)
  frame/, sample/    the two checkpoint previews
  lessons/LNN/       each lesson's work dir (raw/ = its transcript before the style existed)
  status/LNN.json    each lesson session's progress (course.py mark); course.py status reads them all
  status/_course.json the course session's phase and what it waits for from the user (course.py phase)
  transcribe.log, locks/, report.md
<course>/output/     LNN <code> <title>_vN.mp4 (+ _review.html), _frame_vN.mp4, _sample_vN.mp4, _course-sheet.png
```

## Working in SYRA Studio (both roles)

SYRA Studio is the team's video editor. Each lesson becomes a SYRA Studio project, and the sound design and the
render happen there. **Dozens of projects go through it (more with several courses), and many sessions use it at the
same time.** SYRA Studio 0.5.0-beta.4 or later is needed: `get_app_info`'s `tools` list must have `close_project`.

- **Open every project without a window:** `open_project(path, {"window": false})`. A project in a window costs about
  0.43 GB, one in the background 0.09 GB (0.28 GB once `render_frame` or `contact_sheet` has run on it). Every tool
  this skill uses works on it; only `get_selection`, `seek` and the `studio_*` tools need a window, and this skill
  doesn't use them. The user can still look at any of them: SYRA Studio's start page lists them ("Show").
- **At most `syra_projects_at_once` open at once, across every course** (`config.json`, 12 by default). Before
  opening a project, take a place: `python <SKILL>/scripts/course.py slot take syra --owner "<course>" --part L<nn>`
  (`--part sample` / `frame` for the course's own). Exit 3: all taken; wait (`--max-wait 540`) and run it again.
- **Close it as soon as you are done with it:** `close_project(projectId)`, then
  `course.py slot free syra --owner "<course>" --part L<nn>`. A render already queued keeps going after the close
  (`job_status` still answers, and the file lands where `render` said), so close right after `render` is accepted. To
  change it again later, `open_project(path, {"window": false})` again, and use the `projectId` it returns.
- **Always pass `projectId`.** Keep the one `open_project` returns and give it to every SYRA Studio tool, every time.
  Without it a tool acts on the window the user used last (someone else's project), or is refused when only
  background projects are open.
- **The style library is one for the PC.** Only a course session uses `show_styles` / `get_style_picks`, and only
  while it holds the Styles view (`course.py slot take styles-view`, `orchestrate.md` A2). Lesson sessions read the
  look from `_course/style/look/`.
- **Until the handoff, work in the work dir** with this skill's scripts. **The handoff:**
  `syra_handoff.py <workdir> --name "<project name>"`, take a `syra` place, then
  `open_project(<the folder it printed>, {"window": false})`.
- **After the handoff, the SYRA Studio project is the video.**
  - Never run this skill's scripts on that folder, and never write its files directly: a direct write shows in the
    user's history as an unlabelled "External change". Reading its files is fine.
  - Don't rebuild from `storyboard.json`: a rebuild would wipe what was changed in the app and every sound placed.
  - Start each request with `get_project(projectId)`.
- **Every request is a task.** `begin_task(label, projectId)` before the first change, `end_task(projectId)` when it
  is done, also when you stopped early or something failed. Changes that belong together go in one
  `begin_group(label)` / `end_group()`: one undo step. `undo_group()` takes back your last step;
  `snapshot(label)` before a risky change.
- **How to change things:**
  - **A card's text, colour or size:** `set_control(control, value)`, never a rewrite. A value outside its limits is
    refused, with the limits.
  - **Timing:** `move_clip`, `trim_clip`, `split`, `delete`, `add_clip`, `nudge`, `add_marker`. They snap to frames
    and carry the clip's animations. The voiceover clip is never cut, moved or sped up, and the cards are timed to
    the words, so never use the tools that close gaps or change speed: `ripple_trim`, `ripple_delete`, `extract`,
    `insert_clip`, `cut_words`, `set_clip_speed`, `rate_stretch`.
  - **Anything else in code** (a card's layout, an animation, CSS): read the project's current file, change only what
    is needed, and write the whole file back with `write_file(path, content, label)`. The label is what the user sees
    in History ("Moved the title left"). Read its `summary` and fix what it lists.
  - **A new logo or picture:** fetch it into the work dir (`fetch_logo.py`), then `import_media([its full path])`,
    and use the path it returns.
  - **A font the project doesn't have:** `add_font(family)` or `add_font(family, path)`. Never copy font files or
    write `@font-face` by hand.
  - **Never captions** (`add_captions`, `import_captions`, subtitle-style text): words on screen are designed scenes.
- **Animation you write:** plain `tl.to(...)` / `tl.fromTo(...)` lines, never through a helper function. Animate `x`,
  `y`, `scale` and `opacity`; never `letterSpacing`, `wordSpacing`, `fontSize`, `left`, `top` or margins (lint
  errors). Never animate a property a control owns.
- **Lint:** `end_group` and `write_file` return the lint. Fix every error before the next step; `lint` checks the
  whole project as a render does.
- **If a tool answers `interrupted_by_user`,** the user took over that project (they gave it a window and edited).
  Don't retry: `get_project` to see what they changed, and leave that project alone until they say otherwise (a
  lesson session notes it and stops).
- **To see your result:** `render_frame(time)` or `contact_sheet(times)` (up to 10 frames). Seeing tools need no task.
- **Render:** `render("high", projectId)` lints strictly first (`refused_lint_errors`: fix and render again), then
  waits its turn in SYRA Studio's job queue: **one render at a time for every open project**, so a lesson's render may
  wait behind the others. The answer gives its `output` path at once: close the project now (`close_project`, free
  the `syra` place); the render goes on without it. Wait with
  `python <SKILL>/scripts/wait_render.py "<project folder>/<output>"` (repeat while it says still waiting), confirm
  with `job_status(id)`, then `python <SKILL>/scripts/render.py <workdir> --from "<project folder>/<file.path>"`: it
  copies the render to `<course>/output/`, runs QA and writes the review page.

## Drawing rules (both roles; from the animate skill)

Every scene, the frame included, follows the card contract (`references/storyboard-and-cards.md`) and the Arabic
rules (`references/arabic-and-mixed-text.md`). Read both before writing the first card. Non-negotiables:

- Colours only from `var(--accent-0..4) / --bg / --surface / --text / --muted / --on-accent / --stroke` (primary)
  and `var(--support-N) / --support-surface` (secondary: supporting parts only, never the frame or a scene's hero;
  `categories/README.md`). Fonts only
  from `var(--font-heading|body|ar-heading|ar-body|mono)`. Corners from `var(--radius-card)`. No generic look.
- No `<script>`, no remote URLs, no `@keyframes`, no `@font-face` in a card. Motion is declared with `data-anim-*`,
  and every animated element has a unique id prefixed with the card id.
- **Every key word, number and element appears as it is said** (`data-anim-word`). That is what makes the picture
  follow the narration.
- Words on screen are part of the design, never the narration line by line: a title of ≤ 6 words, a supporting line
  of ≤ 12. Sizes at 1920×1080: headings 64–120 px, body 36–48 px, labels ≥ 28 px.
- Arabic or mixed text sits in `class="ar"` (RTL); never `chars`/`typewriter` on Arabic. On-screen English terms stay
  in English.
- The logo's corner is the overlay's: keep it free in every scene.
- Declare **editable controls** on each scene's words, key colour and size.
- Real logos of anything named (`fetch_logo.py`), never redrawn.
- Nothing runs off screen. Look at the frames before you hand anything over.

## Files of the skill

`SKILL.md` (this), `RULES.md`, `references/` (`courses.md`, `orchestrate.md`, `lesson.md`, `course-style.md`,
`storyboard-and-cards.md`, `arabic-and-mixed-text.md`, `design-system.md`, `sound.md`, `transcription.md`,
`direct.md`), `brand/`, `categories/`, `scripts/` (each one's `--help` says what it does), `assets/vendor/`.
