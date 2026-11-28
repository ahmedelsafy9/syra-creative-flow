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
| Render | `render("high", composition L03)`; follows `job_status`; re-renders once on failure |
| Check the file | length = timeline (±2 frames), has audio, voice in sync, loudness from `get_mix`; stills for the app |
| Deliver | copies to `output\`, shows it on the dashboard; the lesson is done |

### 3.6 The Studio side: one project per course (plan A)

- At the start, the server creates **one Studio project per course** (`create_project`, landscape, 30 fps) and keeps
  its window open for the whole run. It opens at most as many windows as courses running (a setting; default 5).
- Layout inside the project:

  ```
  compositions\frame-*.html     the course frame, written once
  compositions\L03.html         lesson 3's timeline (frame pieces + scenes + narration + music + sounds)
  compositions\L03-s04.html     lesson 3, scene 4 (one file per scene keeps each write small: 4 MB limit)
  media\L03-voice.wav, sounds\  the narration, the music bed, the sounds
  ```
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
| A course project with ~150 compositions gets slow (open ≈40 s, writes 9–28 s on heavy projects, audit doc) | spike measures it; if too slow, split a course into two projects (L01–06, L07–12): still a handful of windows |
| Audio inside a lesson composition doesn't render, or render(composition) ignores nested scenes | spike, first thing; plan B below |
| Studio restarts and loses its in-memory jobs | the server notices the missing job and queues the render again |
| A worker crashes or is stopped mid-task | the lease expires and the task goes back to the queue; no half-applied Studio edit, since the writer applies a scene in one task |
| Two lessons look like copies | reserved ideas in the plan, used ideas recorded per lesson, a course sheet check at the end |
| The owner edits a lesson in Studio during the run | Studio answers `interrupted_by_user`; that lesson stops as "needs you", the others go on |

### 5.3 Plan B: one project per lesson on Studio beta.4
If plan A fails in the spike and beta.4's "windowless projects" let the server work on a project without opening a
window, each lesson becomes its own project again with no window cost. That needs the owner to install beta.4 first
(it is waiting in the updater), then a check of what "windowless" really allows.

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
