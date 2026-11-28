# 03 · Bulk production: whole courses, five at a time

## 0. Where it runs

Status: **approved by the owner, 2026-11-28; being built.** It extends doc 02 (Claude is the Director, no API keys)
and leaves the single-video flow as it is. Facts marked *(checked)* were read from SYRA Studio's source or the
installed app on 2026-11-28; *(to prove)* means the first spike must confirm it.

**Where it runs (owner, 2026-11-28):** on the company's dedicated production PCs, run by the team, not on the owner's
laptop. Each PC has a **Claude Ultra** plan and a **paid Fish subscription**. So the design does **not** plan around
Claude usage limits, Fish per-call or credit limits, or a small PC's memory. Each production PC runs its own Flow app
and SYRA Studio, with its data under `C:\SYRA\…`.

---

## 1. In one page

**What goes in:** one folder per course: a script per lesson, maybe a course overview. Nothing else.

**What the owner picks, once per course** (or once for all five):
- **Style**: one look from the style library (the existing look picker).
- **Voice**: one narrator voice, from a saved list with a play button.
- **Theme**: a **primary** and a **secondary** colour.
- Optionally a direction line and their own skills, as today.

**What comes out:** one finished 1920×1080 MP4 per lesson. Every lesson of a course looks and sounds like one series,
and the voice is made by the app.

**How it gets fast without losing quality:**

1. **Claude only does the creative part.** Per course it plans the course and designs its frame. Per lesson it plans
   the scenes, designs them, checks the frames and picks the sound moments. Everything mechanical is done by the
   Flow server itself, with no Claude time and no tokens: reading the folder, joining voice parts, importing,
   transcribing, laying out the timeline, music, levels, rendering, checking the file, copying it out.
2. **Several Claude workers run at once** on the PC's own Claude login (no API keys). Each one takes the next task
   from one shared queue, so five courses move together.
3. **One SYRA Studio window per course, not one per lesson.** A course is one Studio project, and each lesson is a
   composition inside it. Five courses means five windows, not sixty.
4. **The Flow server is the only one that edits Studio.** It runs one edit at a time per project, so parallel
   workers never collide inside Studio.
5. **Studio's render queue never sits idle.** Studio renders one video at a time for the whole PC *(checked)*, so
   rendering is the real bottleneck. The queue is fed as soon as any lesson is ready, not when a whole course is.
6. **Quality is set once per course and then checked on every lesson.** Every lesson reads the same course plan,
   style, frame, sound map and music bed. Every lesson passes Studio's lint, Claude's frame check and the server's
   file checks (length, sync, loudness) before it counts as done.

```
 Team ──► Bulk screen: 5 course folders · style · voice · primary + secondary · Start
                │
                ▼
   ┌──────────────────────── Flow server (the conductor) ─────────────────────────┐
   │ intake ─► course records ─► ONE task queue (leases) ─► server runner            │
   │   │                            ▲        │                 │ join voice,       │
   │   │                            │        ▼                 │ import, transcribe│
   │   │                   Claude workers (N, the PC's login)  │ assemble, sound,  │
   │   │                   flow_work → card → flow_submit      │ render, QA        │
   │   │                   (Fish voice, scene design, review)  ▼                   │
   │   └─────────────────────────────────────────► Studio writer: 1 edit at a time  │
   └───────────────────────────────────────────────────────── per course project ─┘
                                                                   │
                                SYRA Studio: 1 project per course, 1 composition per lesson
                                one render queue for everyone ──► C:\SYRA\Courses\<course>\output\
```

---

## 2. What we learned before designing (2026-11-28)

| Fact | Source | What it means |
|---|---|---|
| Every Studio tool that edits or looks (add_clip, sound, mix, effects, render_frame, contact_sheet, **render**) takes a `composition` | `packages/mcp-server/src/tools.ts` *(checked)* | A lesson can be a composition inside one course project and still be built, mixed, checked and rendered alone |
| `open_project` opens **a window per project**; beta.3 has no tool to close one | tools.ts, `apps/desktop/src/main.ts` *(checked)* | Project-per-lesson would leave 60 windows open (the owner: "not a million tabs") |
| **One agent task per project.** A second `begin_task` silently ends the first | `packages/gateway/src/gateway.ts` beginTask *(checked)* | Several workers must never edit one project directly: the Flow server serialises edits |
| Studio renders **one job at a time for every project** | audit doc, render tool text *(checked)* | Rendering is the bottleneck; keep that queue busy |
| Studio 0.5.0-beta.4 is downloaded, not installed; it "adds windowless projects" | `%LOCALAPPDATA%\syra-studio-updater\pending` *(checked)*, details *unverified* | Possible plan B (§5.3), only after the owner installs it |
| Fish: ~2,000 characters per call for steady speed; long calls continue as `get_speech` tasks | Fish connector's tool description *(checked)* | Voice is made in chunks at sentence breaks (for speed, not limits: the production PCs have a paid plan) |
| Claude Code is installed with the Claude login (2.1.247 here) | `~/.claude/bin/claude` *(checked)* | Workers can run headless on the PC's own login |
| Studio ships FFmpeg at `resources\runtime\ffmpeg\ffmpeg.exe` | install folder *(checked)* | The server can join voice parts without new installs (or ship ffmpeg-static) |
| Flow already has `StudioSession`: pinned projectId, begin/end_task in a finally, job following | `server/src/studio/session.ts` *(checked)* | The Studio writer builds on existing code |

---

## 3. The pieces

### 3.1 Intake: from folders to courses (server, no Claude)

- The owner drops **one parent folder** (each subfolder with scripts is a course) or **several course folders**.
- Per folder the server:
  - finds the lesson scripts (`.txt`, `.md`, `.docx`, `.pdf`);
  - orders them by the number in the file name (`1.1`, `L03`, `Lesson 3`, `03 - …`), otherwise alphabetically;
  - takes the overview (named overview/outline/syllabus/about, or the one file that isn't a lesson);
  - extracts the text and detects the language (Arabic / English / mixed);
  - flags anything odd: an empty script, a duplicate number, a script far longer than the others.
- The owner sees one row per course ("Public Speaking · 12 lessons · overview found") and can rename the course and
  fix the lesson order. Their files are **never moved or changed**; copies go into the course folder.

### 3.2 Course and lesson records (event-sourced, like productions)

```
C:\SYRA\Courses\<course-id>\
  events.jsonl, course.json     truth + snapshot: title, language, lessons, picks, Studio project, status
  scripts\L01.txt …             extracted text
  style\look.md                 the picked look's DESIGN.md (Studio get_style), unchanged
  style\theme.json              primary, secondary, and the tokens derived from them
  style\plan.md                 the course plan (Claude): arc, series devices, per-lesson ideas
  style\style.md, sound.md      the course's visual and sound language (Claude)
  style\frame\                  intro, outro, background, overlay compositions (Claude) + music bed
  output\L01 <title>.mp4 …      the finished lessons (+ a course sheet of stills)
```

- **Each lesson is a production** (the existing `C:\SYRA\Productions\<id>`), with `input.course = {courseId, lesson}`.
  It runs a lighter plan (§3.6). The existing production screen, tracker, assets and events all keep working for a
  lesson.
- A **batch** is just the set of courses started together. It drives the dashboard and the one credit quote; it holds
  no work of its own.

### 3.3 The task queue and Claude workers

**One queue for every course.** Each task is a card, as today. New in bulk:

- **`flow_work` (new MCP tool):** "give me the next task". It returns a card and a **lease**: a task id, a token and
  an expiry. Two workers never get the same task. `flow_submit` and `flow_report` extend the lease. An expired lease
  (a worker crashed or was stopped) puts the task back in the queue.
- **Affinity:** a worker that just finished L03's scene plan gets L03's scenes next, so it keeps the lesson in its
  head. Cards then say "the course style and skills were given at the start of this lesson" instead of repeating
  several kilobytes of skill text on every card.
- **Priority:**
  1. course-level tasks, since they unblock a whole course;
  2. voice for every lesson, since it unblocks transcription and Fish runs while Claude designs;
  3. **lesson 1 of every course** (the pilot, so a course-wide problem shows early);
  4. then lessons in order, round-robin across courses, so all five keep moving and the render queue always has
     work.
- **No questions in bulk.** A worker never asks and never waits. It decides, records it with `flow_decide`, and keeps
  going. A task that fails twice goes to the "needs you" band with the reason. This also ends the `flow_wait`
  timeouts from HANDOFF §9.2 for bulk work.

**Who the workers are (decision D1, §6):**
- **Chosen:** the desktop app starts N headless Claude Code workers (`claude -p`, the PC's own Claude login, no API
  key; N is a setting, default one per course). Each gets a short brief ("you are a SYRA Creative Flow worker: call
  flow_work, do the card, submit, repeat"). It also gets a **tight tool allow-list**: only Flow's MCP tools and the
  Fish voice tools. No shell, no file edits, no direct Studio access. The app shows each worker ("Worker 2: Course B ·
  L04 · scene 3") and restarts one that exits.
- **Also works:** any Claude chat on the PC can join as a worker by being told "work on my SYRA batch" (same
  `flow_work` loop).

### 3.4 What Claude does (the creative cards)

| Card | Once per | Claude does | Server checks before accepting |
|---|---|---|---|
| `course_plan` | course | reads the overview and every script; writes the arc, the 5–8 **series devices** (how a key term, a do/don't, steps, a recap are shown), a chapter accent per chapter, and per lesson its point, big moments and reserved visual ideas | every lesson has a section; no two lessons share a reserved idea |
| `course_frame` | course | designs the intro ("Lesson N of 12", title), outro ("Next lesson …"), background and logo overlay in the picked look, with the owner's colours; writes `style.md` and the **sound map** (which kind of sound for which event, at which level); picks or makes the music bed | lint clean; the longest lesson title fits (a frame is rendered with it); contrast passes |
| `voice` | lesson | sends the script to Fish in chunks of ~2,000 characters at sentence breaks, the same voice and settings for every chunk; registers each part | every chunk present, in order, covering the whole script |
| `plan_scenes` | lesson | scenes on the word timings, using the series devices and the lesson's reserved ideas | covers the whole narration, no gaps over 3 s, one build task per scene |
| `build_scene` ×N | scene | writes the scene's HTML card (and sound cues by event name: "s04 · word 212 · figure lands") | the Studio writer applies it; Studio's own lint must pass, otherwise the submit is refused with Studio's message |
| `review` | lesson | looks at a contact sheet (intro, every scene's hero moment, recap, outro), fixes what's wrong | lint clean; every scene seen |

The quality rules of today's cards and skills stay: words appear as they're said, no captions, the look and colours
only, nothing off screen, Arabic right-to-left and unbroken. Chosen skills ride on every lesson card as a short
reminder (HANDOFF §9.3).

### 3.5 What the server does itself (no Claude)

| Step | How |
|---|---|
| Join voice parts | FFmpeg: concatenate in order, 20 ms crossfades, a WAV per lesson |
| Into Studio | `import_media` into the course project, then `transcribe` (Studio's local Whisper, in its queue) and `get_transcript` → word timings stored with the lesson |
| Lay out the lesson | creates `compositions/L03.html` as long as intro + narration + outro; places the frame pieces with the lesson's words, every scene on its time, the narration |
| Sound | places the course's music bed (looped and cut to length, `duck_music` under the voice) and each sound cue Claude named, using the course's sound map and levels |
| Render | `render("high", composition "lesson-03.html")`; follows `job_status`; re-renders once on failure |
| Check the file | length = timeline (±2 frames), has audio, voice in sync, loudness from `get_mix`; stills for the app |
| Deliver | copies to `output\`, shows it on the dashboard; the lesson is done |

### 3.6 The Studio side: one project per course (plan A, **proven in the spike**, §9)

- At the start, the server creates **one Studio project per course** (`create_project`, landscape, 30 fps) and keeps
  its window open for the whole run. It opens at most as many windows as courses running (a setting; default 5).
- Layout inside the project. **Each lesson is a top-level page of its own**, beside `index.html`: a full HTML document
  (`<!DOCTYPE html>`, `#stage` with `data-composition-id`, `vendor/gsap.min.js`) written with `write_file`. A lesson
  as a `compositions/…` sub-composition can't be rendered on its own (§9):

  ```
  lesson-03.html                lesson 3's timeline (frame pieces + scenes + narration + music + sounds); rendered alone
  compositions\frame-*.html     the course frame, written once, placed in every lesson
  compositions\L03-s04.html     lesson 3, scene 4 (one file per scene keeps each write small: 4 MB limit)
  media\L03-voice.wav, sounds\  the narration, the music bed, the sounds
  ```
- **Track numbers are per lesson** (lesson N uses tracks N×10 … N×10+9). Studio's lint counts tracks across the
  whole project and warns when two lessons' voices share a track.
- `create_composition` lowercases names (`L01` → `compositions/l01.html`). The writer uses the path Studio returns,
  never the name it asked for.
- **The Studio writer** (server) holds a queue per project and runs each change as one labelled Studio task
  ("L03 · Scene 4"), with `end_task` in a finally. Read-only calls (frames, contact sheets, mix) run alongside.
  Studio's history stays readable, and the owner can still open any lesson in Studio and edit it.
- The windows can stay minimised. Rendering and frames run in Studio's own background processes. Whether a
  minimised window slows anything down is to prove in the spike.

### 3.7 The theme: primary + secondary

- **Primary** = the hero colour: titles, the frame's accent, the one thing each scene is about (`--accent-0`, plus
  lighter and darker steps derived from it).
- **Secondary** = the support colour: diagram parts, steps, icons, highlights, secondary cards (`--support-0`, plus
  steps).
- The look keeps its ground, ink and materials; only its accent colours are replaced. The server computes the tokens
  and their contrast. If a pair would be unreadable (text on the ground under 4.5:1), the picker says so and suggests
  the nearest readable step, before anything is made.
- **Saved themes** ("Soft Skills: pink + teal") so a category's courses reuse the same pair in one click.
- The SYRA mark is on screen the whole time, in every lesson (course-animate's rule).

### 3.8 The voice

- A **voice list** in Settings: voices the owner has used, each with a name, its Fish voice id, a delivery line and a
  short sample to play.
  - *Add a voice:* paste a Fish voice link, or ask Claude to find one (search_voices). Claude saves it with a sample
    through a small Flow tool.
- One voice per course (or one for all). The same voice id and settings go on every chunk of every lesson, so the
  narrator sounds the same from lesson 1 to 12.
- **Credits:** the production PCs have a paid Fish plan. Pressing **Start** on a batch is the approval to make its
  voices (once per batch, not 60 times). Nothing is spent before Start.

---

## 4. Screens (Orbit Glass, plain words)

1. **Start → "Make courses"** next to today's single video.
2. **New batch** (one page):
   - Course folders: drop or browse; one row per course with lesson count, overview found, warnings, editable title.
   - **Same for every course** switch (on by default). When it's off, each row gets its own pickers.
   - **Style** (look picker), **Voice** (voice list with play), **Theme** (primary + secondary, saved themes, a live
     preview frame in the chosen look), optional direction line and skills.
   - Summary: courses, lessons, words of narration, workers, a rough time *once real runs give numbers*. Then
     **Start**.
3. **Batch dashboard:**
   - One row per course with a small tile per lesson: waiting · voice · designing · in Studio · rendering · done ·
     needs you.
   - The Studio render queue ("Rendering: B · L03. Next: A · L05, C · L02").
   - The workers and what each is doing.
   - **Pause all**, pause one course, the "needs you" band. Every number is a real count; no fake progress.
4. **Course view:** the frame and the plan, every lesson's stills and finished video. **Notes on a lesson**
   ("0:42 – bigger title") go back into the queue as a fix task for that lesson, then it renders again.

The desktop app keeps the PC awake while a batch runs, and shows a Windows notification when a course finishes or
something needs the owner.

---

## 5. Speed and risks

### 5.1 What sets the pace
- **Studio's render queue.** Studio renders one video at a time for every project on a PC (a Studio rule, not a
  hardware one), so a PC's total time ≈ the sum of its lessons' render times. The server keeps that queue fed from
  the first ready lesson on. More PCs = more queues: a team can split a batch's courses across production PCs.
- Claude plan, Fish plan and PC size are **not** design constraints (owner, 2026-11-28, §0).

### 5.2 Risks and how they're handled

| Risk | Handling |
|---|---|
| A course project with ~150 compositions gets slow (open ≈40 s, writes 9–28 s on heavy projects, audit doc) | the spike's small project wrote in 0.1–0.9 s; watch it on the first real course; if too slow, split a course into two projects (L01–06, L07–12): still a handful of windows |
| ~~Audio inside a lesson doesn't render alone~~ | settled by the spike: lessons are top-level pages (§3.6, §9) |
| Studio restarts and loses its in-memory jobs | the server notices the missing job and queues the render again |
| A worker crashes or is stopped mid-task | the lease expires and the task goes back to the queue; no half-applied Studio edit, since the writer applies a scene in one task |
| Two lessons look like copies | reserved ideas in the plan, used ideas recorded per lesson, a course sheet check at the end |
| The owner edits a lesson in Studio during the run | Studio answers `interrupted_by_user`; that lesson stops as "needs you", the others go on |

### 5.3 Plan B (not needed)
Plan A passed the spike (§9). Studio beta.4's "windowless projects" stay a possible later improvement, not a need.

---

## 6. Decisions (owner approved the design, 2026-11-28: "go on")

| # | Decision | Taken |
|---|---|---|
| D1 | Who runs the workers | the app starts N headless Claude Code workers on the PC's Claude login; Claude chats can also join |
| D2 | Studio layout | one project per course, one composition per lesson (plan A), proven first in a spike |
| D3 | Check before everything renders | start at once. Optional switch per batch: "show me each course's first lesson before the rest render" |
| D4 | How far a worker may decide alone | everything creative inside the chosen style, voice and theme; voices only for the batch that was started; never change the course style mid-run |

---

## 7. Build order

0. **Before anything:** `git init` and a first commit (with the owner's OK). This is a big change.
1. **Spike, with Studio open** (one session): two short lessons in one course project:
   - nested scene compositions;
   - `render(composition)` with narration and music;
   - transcription;
   - timings for open, write and render;
   - one headless worker doing a card through Flow with the allow-list;
   - a Fish chunked voice.

   The spike decides plan A or B and gives the real time per lesson.
2. **Intake and records:** course folders → courses, lessons as productions, the New batch screen with the style,
   voice and theme pickers. No Claude yet.
3. **Queue and server runner:** `flow_work` with leases, the Studio writer, voice join, transcribe, assemble, render,
   checks. One course, one worker, end to end.
4. **Workers and dashboard:** the desktop app's worker manager, five courses at once, pause/resume, recovery, keep
   awake, notifications.
5. **Quality loop:** course sheet, notes → fix tasks, re-render, the time estimate from real runs.

Each step ends with tests (the MCP test drives a whole course with a fake Studio) and a check in the real window.

## 8. Build status

| Step | State (2026-11-28) |
|---|---|
| 0 · git | done: first save point `85f5518` |
| 1 · spike | **done** (§9): plan A works with lessons as top-level pages; headless worker locked down and working |
| 2 · intake and records | **built, not shipped**: `server/src/courses/` (intake, store, batches), `shared/src/courses.ts` + `theme.ts`, API (`/api/bulk`, `/api/courses`, `/api/courses/scan`, `/api/batches`, `/api/voices`, `/api/themes`, `/api/pick-folders`), the desktop folder picker, the **Courses** screen (`web/src/screens/CoursesScreen.tsx`, `components/PicksEditor.tsx`). 10 tests in `server/test/courses.test.ts`. Checked in the browser on an isolated server. Not yet: reading PDF scripts (the team is told to save as .docx/.txt); a course's lessons don't run until step 3 |
| 3 · queue and server runner | **built, not shipped**: `courses/engine.ts` (task list per course, leases, priorities with lesson affinity, the server's own steps, recovery after a restart), `courses/cards.ts` (cards + outputs), `courses/assemble.ts` (voice join with Studio's FFmpeg, frame words per lesson, the lesson page), `studio/writer.ts` (one Studio task at a time per project), MCP tools `flow_work`, `flow_work_submit`, `flow_work_try`, `flow_work_frame`, `flow_work_add_font`, `flow_work_decide`, `flow_work_fail`. Test: `server/test/bulk.test.ts` drives a whole two-lesson course over MCP with a stand-in Studio (incl. a review that sends a scene back, and no overlapping Studio tasks). **Change from §3.2:** a lesson's progress lives in its course record (tasks + lesson fields), not as a separate production: simpler, and the single-video flow stays untouched. Not yet: music bed, sound effects, pause/stop, the desktop worker manager and dashboard (step 4) |
| 4 · workers and progress (lean, owner's ask: efficient in time and PC resources) | **built, not shipped**: `courses/workers.ts` starts Claude Code workers itself (`claude -p`, the PC's login, locked to Flow's work tools + Fish's three voice tools), **only while creative work waits**, at most `settings.workers.max` (default 4; chosen on the Courses screen); an idle worker is told to stop (no idle processes); a stopped worker is started again under its name and takes back its task; a crash loop pauses starts for 2 minutes with a plain reason. Fish's tool names are found from `claude mcp list`. Pause / resume / try again per course; the Courses screen shows the workers and what each is doing, step counts, notes, and plays finished lessons. Logs: `C:\SYRA\Creative Flow\logs\worker-wN.log`. Tests: `server/test/workers.test.ts`. Not done (later): keep-awake and Windows notifications from the desktop app, a live event stream instead of the 5-second refresh, music and sound effects |
| 5 | not started |

## 9. Spike results (2026-11-28, SYRA Studio 0.5.0-beta.3, this laptop)

Test project: `C:\SYRA\Projects\SYRA Flow spike bulk course 202611281037` (two lessons, Windows TTS narration, a
generated music bed). Script: driven through Flow's own `StudioClient` / `StudioSession`.

| What | Result |
|---|---|
| `create_project` (opens 1 window) | 1.2 s |
| `import_media` ×3 | 1.8 s |
| `create_composition`, `write_file` (scene), `add_clip` | 0.1–0.9 s each; a composition grows to hold its clips |
| Lesson as `compositions/l01.html` (sub-composition), `render(composition)` | **refused**: Studio's pre-render check treats it as a standalone page, rejects the `<template>` wrapper and can't resolve its relative paths (`L01-s01.html`, `../media/…`) |
| Lesson as a top-level page `lesson-01.html` + scenes from `compositions/` | **works**: lint clean, renders alone; 12 s video, both scenes and sound in the file (checked frames at 3 s and 9 s, 1920×1080, 30 fps, 12.14 s) |
| Render times, 12 s lesson | draft 44.6 s, high 38.8 s (mostly fixed start-up: real times for 5-minute lessons come from the first real course) |
| Loudness | Studio normalises each render to −14.1 LUFS / −1.5 dBTP |
| `duck_music` inside a lesson page | works: −12 dB, 4 dips under the voice |
| `contact_sheet` of a lesson page | 4 frames in 3.3 s |
| `transcribe` + `get_transcript` of a lesson's narration | works, large-v2 on GPU: 34.8 s for 11 s (includes loading the model) |
| Lint across lessons | warns when two lessons use the same track number → tracks per lesson (§3.6) |
| Headless worker: `claude -p --tools "" --permission-mode dontAsk --allowedTools mcp__syra-creative-flow__flow_status --no-session-persistence --output-format json` | works in 15 s: called Flow, and its attempt to call a Studio tool was **refused** (listed in `permission_denials`) |
| Fish in a headless worker | the connector is available there as "claude.ai fish studio" (`claude mcp list`); a real voice call wasn't made (no credits spent in the spike) |

Not covered: a real Fish voice, a 5-minute lesson's render time, several course projects open at once, a lesson with
the full frame (intro/outro/overlay).

## 10. First live course (2026-11-28, step 3)

One Arabic course of one lesson (25 words), look "Flat vector", theme #F0468E / #2E86AB, voice Fatima (Fish), one
headless Claude worker (Opus, `claude -p` locked to Flow's `flow_work…` tools + Fish's three voice tools), real SYRA
Studio 0.5.0-beta.3, isolated Flow server. Result: **all 15 steps done first time, no retries**;
`L01 الثقة.mp4` 1920×1080, 19.52 s (planned 19.48: 5 s intro + 10.47 s narration + 4 s outro), sound, the SYRA mark on
every frame, Arabic right-to-left, Studio's transcription word-for-word with the script; 231 Fish credits.

| Finding | Fixed |
|---|---|
| Studio's check wants `@font-face` inside every composition (the worker worked it out from Studio's message) | the server copies the rules Studio writes into `index.html` into every scene and frame piece |
| The frame's labels were English on an Arabic course ("Lesson 1 of 1", "Course complete") | labels follow the course language (الدرس 1 من 12 · الدرس التالي · نهاية الكورس) |
| A recap planned after the narration was squeezed to 5 ms | such a plan is refused with the reason; scenes must last ≥ 1 s within the narration |
| GSAP transforms on SVG `<g>` render displaced (worker's finding) | the composition rules say so |
| `flow_work_decide` reasons over 300 characters were refused | limit raised to 1,200 |
| **Pace:** 38 min of one worker for a 10-second lesson (long thinking, 12 trial renders) | not changed: speed comes from more workers in parallel (step 4); choosing a faster model for scene work is a later option for the team |

## 11. The Courses option = the start screen's choices, in bulk (owner, 2026-11-28)

The owner's definition: the Courses option is **bulk generation of the original production option**. It differs from
a single video only by **course folders** (scripts for every lesson, maybe an overview) and the **theme** (primary +
secondary colour). So a course's choices are exactly the start screen's:

| Choice | As on the start screen | In a course |
|---|---|---|
| Look | the look picker, "Director chooses" by default | the course plan picks one look from Studio's library for every lesson when it is "Director chooses" |
| Voice | Director chooses / Fish Audio / Google AI Studio | a new step **course_voice** chooses one narrator once (in the chosen generator) and every lesson uses it; "My own recording" doesn't apply (folders hold scripts only) |
| Format | 16:9 / 9:16 / 1:1 | the Studio project, the lesson pages and every composition use that size |
| Skills, Direction | the same controls | applied to every lesson |
| Check with me | guided / only if stuck | one check: **listening to each lesson's voice** (below); everything else runs unattended |

**Per course, and listening first (owner, 2026-11-28 evening).** Every course in a batch carries its own choices: the
look (a style from SYRA Studio's library), voice, format, primary and secondary colour, skills and direction. The
Courses screen shows them in each course's card (a new course starts with the previous course's choices; "Use for every
course" copies them). The old "same for every course" switch is gone. Then the app makes the voices, and **the team
listens to each lesson's narration before anything of that lesson goes into SYRA Studio**: a team task
`voice_listen` (`by: "team"`) sits between `voice_join` and `lesson_transcribe`. The course card shows a "ready to
listen" panel: play, **Sounds good** (one lesson) or **All N sound good**, or **Record it again** with a note (the
lesson's narration task goes back to the queue with the note on its card, then waits to be listened to again). A lesson
that waits reads "Ready to listen" (amber tile); approved lessons go on at once while the others wait. `listenFirst:
false` in a course's choices skips it ("Let me listen to each lesson's voice first", on by default). API:
`GET /api/courses/:id/voice/:n` (the WAV), `POST /api/courses/:id/voice[/:n]` `{ok: true}` or `{redo: "…"}`.
Tests: `courses.test.ts` (per-course choices, the task graph), `bulk.test.ts` (a team that listens, sends one back,
approves). Verified in the browser on an isolated server (real narrations, play, approve one, redo with a note, approve
all).

The separate Fish-only "voice list" from step 2 is gone. **Google AI Studio** narrations are made by a worker in the
team's Chrome (Claude in Chrome; workers get `--chrome` only while a course uses it), one at a time for the whole PC,
and the app picks each downloaded file up from the Downloads folder (`settings.downloadsFolder`, default
`~/Downloads`). A worker that hits a sign-in page or a quota reports it with `forTeam` and the lesson waits for the team.
Tests: `server/test/ai-studio.test.ts`.

## 12. Experiment: 2 English courses × 10 lessons, Google AI Studio voice (2026-11-28, this laptop)

Setup: "Clear Emails" (look: Director chooses → it chose **Swiss Grid**) and "Better Meetings" (Flat vector), 10 lessons
of 12–16 s each, voice Google AI Studio (direction: Rami), 16:9, 4 background workers, isolated Flow server, real SYRA
Studio 0.5.0-beta.3.

**Narration through the Claude app's built-in browser.** Background workers (`claude -p`) can't reach a browser here
(Claude in Chrome isn't connected to the account; the built-in browser belongs to the app's own sessions). So AI Studio
narrations go only to a worker that says it has a browser (`flow_work { browser: true, only: "voice" }`): in this run,
the Claude session in the app. 20 narrations took **~25 minutes** (14:44–15:08), one at a time, while the 4 background
workers designed in parallel. AI Studio now has **2,000+ voices** (Rami is one of the newer ones), a free-text style box,
and a Download button; a generated 13 s line is ready in ~18 s.

**Downloads.** The built-in browser saves to `~/Downloads` but keeps a file as `<id>.tmp` until someone clicks Save. The
app now takes a `.tmp` that is a complete WAV (RIFF size = file size), and never takes the same narration twice (content
fingerprint), since waiting `.tmp` files can later reappear as `.wav` copies with fresh times.

**PC resources (16 GB laptop).** 4 workers ≈ 1.7 GB together (~420 MB each); SYRA Studio 1.6–3 GB; Flow server ~0.2 GB;
free memory ~3.3 GB (low 0.8 GB at start-up); CPU ~93% while Studio renders and workers think. 4 workers is the right
number here. Saving to do: each worker also starts every MCP server registered in Claude Code on the PC (Creative OS,
Google Flow, Studio…) that it never uses.

**Found and fixed during the run.**
- A course voice saved as name "Rami" / voice "Iapetus": the card now says AI Studio has 2,000+ voices (incl. Rami), and
  for AI Studio the voice and the name must be the same.
- AI Studio's keyboard shortcut (Ctrl+Enter) doesn't always start a generation; the Run button does.
