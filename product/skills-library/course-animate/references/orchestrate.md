# The course session: from a course folder to a finished course

You are the course's director. You do the work that must be the same for every lesson (the look, the plan, the
style, the frame, the music) and the checks with the user. One lesson session per video does the rest, all at the
same time, while the user is away. Two phases:

- **Phase A, with the user at the PC** (an hour or so): inputs → transcription in the background → **the look: the
  user picks a SYRA Studio style and gives the palettes** → plan and course style → **checkpoint 1: the frame** →
  **checkpoint 2: a 3-second sample** → pre-flight.
- **Phase B, the user away**: start every lesson session at once → watch → check the course matches → report.

The user may have started you directly with one course, or a **root session** may have started you as one of several
courses running at once (`references/courses.md`). The steps are the same; read "When the root session started you"
at the end as well in that case.

Everything in Phase A that can run in the background does. Nothing in it measures or benchmarks: the only waits are
the user's answers.

Keep the task list current as you go (one step per heading below), and tell the user in one line where you are
whenever a step takes more than a few minutes. **Mark your phase** at each heading, so whoever watches the course
(the root session, the user in `course.py fleet`) knows where it is and what it waits for:
`python <SKILL>/scripts/course.py phase "<course>" --set <phase> --note "<one line>" [--waiting "<what the user must do>" | --waiting ""]`.
Phases: `inputs`, `look`, `plan`, `style`, `frame`, `sample`, `preflight`, `lessons`, `checking`, `done`, `failed`.
Set `--waiting` every time you end your turn on a question, and clear it (`--waiting ""`) when the answer comes.

## Phase A — with the user

### A1. The inputs (`--set inputs`)

The user gives a course folder (voiceovers + scripts + an overview; the overview may be a PDF, read it with your
file tools), and maybe the course's **category** and **subcategory** (ask in A2 when they didn't).

1. `python <SKILL>/scripts/course.py init "<course>" [--category <slug> --subcategory <slug>] --language <en|ar|auto>`.
   Check the pairing it prints (voiceover ↔ script). When a pairing is wrong or a script wasn't extracted, fix
   `course.json` by hand.
2. **Start the transcription now, in the background** (run it with your shell tool's background option, so you are
   told when it ends): `python <SKILL>/scripts/transcribe_all.py "<course>"`. It takes one lesson after another on
   the GPU (with other courses running, it takes turns with theirs) and logs to `_course/transcribe.log`. Everything
   below runs while it works; nothing waits for it before A5.
3. Read the overview and every script, all the way through. Fill `course.json`: the course `title` and `subtitle`,
   `language`, `glossary` (names and terms as written in the scripts), and per lesson its `code`, `chapter`,
   `chapter_title` and `title` exactly as the overview writes them. `course.py show` prints the result.

### A2. The look: the style, the palettes, the type (`--set look`)

**Always ask the user for both the style and the palettes before going on**, even when saved ones exist: the user
decides the look of every course. Ask both in the same turn where you can, so the user answers once.

**1. The style, picked in SYRA Studio.** SYRA Studio has a library of looks (`list_styles`: name, family, what it
looks like, what it suits; each has a sample video the user can watch in the studio).

1. Choose 3–6 that suit this course: its topic, its learners, its level, the category's palette, and a voiceover of
   minutes (a look that stays clear and calm over a long lesson beats a 15-second promo look). `list_styles` with
   `query` words from the topic and "education", "explainer", "course", "lesson"; read the cards; `get_style(id)` for
   the ones you're unsure of.
2. **Take the Styles view.** SYRA Studio has one Styles view and one set of picks for the whole PC, so with several
   courses running, one course session at a time uses it:
   `python <SKILL>/scripts/course.py slot take styles-view --owner "<course>"`.
   Exit 3 = another course has it (it prints which). Tell the user in one line ("course X is using the Styles view:
   finish picking there, then tell me 'go'"), set `--waiting "pick in SYRA after <course X>"`, go on with A3 (the plan
   needs no look) and try again on their next message.
3. `show_styles` with your suggestions, best first, each with why in a few words, and a `note` naming the course
   ("<course title>: pick the look for all 12 lessons"). Then ask the user in the chat: watch the samples in SYRA
   Studio's Styles view, pick one (or several to mix, with a note in the studio like "motion from Kinetic Notes,
   calmer"), and say "done" here. Set `--waiting "pick a style in SYRA Studio's Styles view"`.
4. When they say done: `get_style_picks`. Say back in one line what you read ("Kinetic Notes, mixed with Calm Serif:
   'calmer'") so a mix-up shows at once. Then free the view:
   `course.py slot free styles-view --owner "<course>"`.
5. Save the look for every session of this course: `get_style(id)` for each pick and write its `design` text to
   `_course/style/look/<id>.md` (unchanged; add its `samplePath` and `sourcePath` on the first line as an HTML
   comment), then `python <SKILL>/scripts/course.py look "<course>" --set <id> [<id> …] --note "<their note>"`.

The user may also name a style in the chat, or say "you choose": then no Styles view is needed. Take theirs, or take
your first suggestion and say which. Never go on with no look at all.

**2. The palettes** (`categories/README.md`): the category's primary (`categories/<category>/palette.json`) and the
subcategory's secondary, support one (`categories/<category>/<subcategory>/palette.json`).

- No category or subcategory in `course.json` yet: ask which (show the ones in `categories/`, `doctor.py` lists them).
- **A saved palette:** show its colours with their roles in one line each and ask: use these, or give new ones?
- **None saved, or new ones:** the user gives them now (hex values, a Refero Styles link, a picture: map them to
  roles, and say anything you had to decide). Where nothing was saved for that category or subcategory, save it there.
  Where one was saved, ask whether the new colours replace it for every later course of the category, or are for this
  course only: then write the whole `{"colors": …}` block (primary + `support`) to `<course>/_course/palette.json`,
  which `course.py palette` uses instead of the saved ones.
- `course.py palette "<course>"` prints this course's colours, merged.

**3. How the style, the palettes and the brand fit together.** What the user asks for wins, then the brand rules,
then the style:

- **The style gives the look:** its materials and drawing language, composition, motion and transitions, how it shows
  things, its sound, its character. It is a reference, never a template: design fresh from it, never reuse its
  sample's scenes. Read its `sourcePath` only to see how an effect is made.
- **The palettes give the colours.** The style describes its colours by job (the ground, the ink, the one accent, the
  "wrong" colour); give each job a role from the palettes (the ground → `--bg`, the signature accent →
  `--accent-0`, a second accent → a support colour…) and write that map into `style.md`. Never the style's hex values.
- **The brand gives the logo:** the SYRA mark by `brand/brand.json → logo_rules`, always on, never the style's own
  logo placement or end lockup if they differ.
- **The type:** `brand/brand.json → fonts` when the brand sets them. Otherwise the style's fonts, when they suit
  teaching (readable at 36 px, distinct weights, an Arabic companion when the course has Arabic); else the closest
  that do. Show them at checkpoint 1. Write them into `brand.json` only when the user says these are the fonts for
  every course.

### A3. The course plan (`--set plan`, `_course/plan.md`)

Written from all the scripts at once: this is what only the course session can do, and what keeps twelve parallel
sessions one course.

- **The arc:** what the course promises, how each chapter builds on the last, the words the course uses for its key
  ideas (use the same word for the same idea in every lesson).
- **The series devices** (5–8): the moves that come back in every lesson, each described as a principle and an
  example, not a layout, in the picked look's language. Typical ones for a course: how a lesson opens after the
  intro (its question or promise), how a key term is set, how a do/don't or a right/wrong pair is shown, how steps and
  checklists build, how a worked example is staged, how numbers land, how a lesson recaps its 2–4 takeaways before
  the outro. Give each **chapter one accent colour** from the palette (its badge, its highlights): a learner always
  knows where they are.
- **Per lesson:** its one-sentence point; its 3–6 big moments (with the script's words that carry them); the visual
  ideas reserved for it, so that no two lessons share a hero idea. When a script lends itself to a recurring scene
  across lessons (the same room, the same presenter figure, the same checklist growing lesson by lesson), say so: a
  through-line across a course is the best kind of series feel.

(The plan doesn't need the look to start; finish its devices once the look is picked.)

### A4. The course style (`--set style`, `_course/style/`)

`references/course-style.md` says what goes in it. Make it with full creative effort: it carries twelve videos.

1. `tokens.json` = `course.py palette`'s colours (primary + secondary) + the fonts (A2.3) + this course's radius,
   shadow and motion, from the look (`references/design-system.md`). Then
   `python <SKILL>/scripts/design.py build --style "<course>/_course/style"`.
2. **The frame**, in `chrome/`, designed in the picked look: `background.html`, `intro.html` (course title, chapter,
   "Lesson N of 12", lesson title: 4–6 s), `outro.html` (the takeaway space is the lesson's own; the outro says what's
   next: "Next lesson" + its title, or "Course complete" on the last one: 4–6 s), `overlay.html` (the SYRA mark, always
   on: copy `<SKILL>/brand/syra-mark.svg` into `chrome/`, follow `brand.json → logo_rules`). A look with its own
   persistent chrome (a ruler, a timecode, a paper edge) may lend it to the frame, kept clear of the logo's corner.
   `style.json` names the pieces and the `fields` they show (`course.py fields <course> <n>` gives each lesson's words).
3. **The sound:** the intro and outro sounds (a short sting, a soft tail: from `list_sounds`, or made:
   `references/sound.md`), in the look's sound language when it has one, and the **music bed**. In order of
   preference: a track the user gives; a fitting bed from SYRA Studio's library (`list_sounds` with "music", "bed",
   "ambient", "corporate", "background"; it needs a project open: any open project, or the frame preview's, A5.2);
   otherwise compose one:
   `python <SKILL>/scripts/compose_bed.py --out "<course>/_course/style/chrome/music-bed.wav" --mood <bright|warm|focus>`.
   It must sit under a voice for minutes without tiring: calm, steady, nothing that competes with speech. Write
   `style.json → music` (`course-style.md`).
4. Write `style.md` and `sound.md` now, before any lesson: the visual and sound language, concrete enough that twelve
   sessions reading it would design in the same course (`course-style.md` lists the sections; "The look" says what
   is taken from the picked style and how its colour jobs map to the palettes). You'll update them from the sample
   after checkpoint 2.

### A5. Checkpoint 1: the frame (`--set frame`)

1. As soon as lesson 1's raw transcript exists (`course.py status`, or `course.py wait-raw "<course>" 1`), make the
   frame preview: `python <SKILL>/scripts/sample.py "<course>" --frame --lesson 1 --at <a sentence start> --length 3`.
   It is the intro, 3 s of lesson 1's body and the outro, on lesson 1's timeline.
2. Write its `storyboard.json` (`chrome.fields` from `course.py fields`) and one body scene, simple and in the look
   (a key term or the lesson's question, with one support colour in it so the secondary palette is seen). Build,
   `render.py --check-only`, then render it straight to an MP4 with
   `python <SKILL>/scripts/render.py "<course>/_course/frame"` (the HyperFrames CLI: quick, no queue). Hand it to SYRA
   Studio too only when the user wants to play it there (`syra_handoff.py "<course>/_course/frame" --name "<course
   title> — frame"`, `course.py slot take syra --owner "<course>" --part frame`, `open_project(<folder>)` with a
   window, since they will watch it), and `close_project` + `slot free … --part frame` once the frame is approved.
   `list_sounds` answers only with a `projectId`: when you need it before the sample's project exists, hand the
   frame over in the background (`window: false`, a place `--part frame`) for it, and close it once you have the
   sounds.
3. Show the user: the MP4's path (it is in `<course>/output/`), the look it follows, the colours with their roles
   (primary and support, and which support colour does what), the fonts, and stills from its contact sheet
   (`_course/frame/qa/`). Ask: is the frame right? (`--waiting "approve the frame"`.) Apply their notes, rebuild, show
   again. Don't go on without a yes.

### A6. Checkpoint 2: the 3-second sample (`--set sample`)

The sample is a real moment of a real lesson, made exactly as a lesson session will make it, sound and SYRA Studio
included. It is the dress rehearsal: a problem in any part shows up now, while the user can still answer.

1. Pick a moment worth showing: 3 s where something lands (a key term, a number, the start of a list), in a lesson
   that is transcribed. `python <SKILL>/scripts/sample.py "<course>" --lesson <n> --at <start> --length 3`.
2. Make it as `lesson.md` Steps 3–8 say (storyboard, cards, build, check, handoff to SYRA Studio as
   `"<course title> — sample"` with a `syra` place `--part sample` and `window: false`, music bed with
   `music_bed.py`, sound design, `render("high")`, `wait_render.py`, `render.py --from`). Keep the project open (it
   is the one project the user plays). Give it the effort of a hero shot: this sets the bar every lesson is held to.
3. Show the user the MP4. To play it in SYRA Studio with sound, `show_project(projectId)` gives it a window (same
   project, its History and undo kept); say so. Ask: is this the course? (`--waiting "approve the sample"`.) Apply
   notes (through SYRA Studio's tools), render again, show again. Don't go on without a yes.
4. Once approved, close it: `close_project(projectId)`, then `course.py slot free syra --owner "<course>" --part
   sample`. It is refused when the user used its window in the last 5 minutes: free the place anyway, and ask them to
   close that window ("Close it") when they are done with it.
5. Then update `style.md` and `sound.md` from what the sample and the frame actually do (real sizes, eases,
   colours, sound levels), copy 4–8 frames into `style/stills/`, and note in `plan.md` which lesson and moment the
   sample covered (that lesson's session may start from its cards).

### A7. Pre-flight (`--set preflight`), in the same turn as the user's yes

**Do A7 and B1 in the turn the user's "yes" to the sample started, without ending it in between:** a session can
only start other sessions from a turn the user started. So nothing here waits for the transcription: a lesson that
isn't transcribed yet is prepared by its own session.

Go through this list and fix what fails, then tell the user it is ready and what to leave on.

- `python <SKILL>/scripts/course.py prepare-all "<course>"`: every transcribed lesson's timeline and transcript (the
  others print "not transcribed yet: skipped"). Every prepared line ok.
- `course.py status`: what is ready. A lesson whose transcription failed (`transcribe.log`, its
  `transcribe.out.txt`): start `transcribe_all.py "<course>" --lesson <n>` again in the background.
- SYRA Studio answers (`get_app_info`) and is 0.5.0-beta.4 or later: its `tools` have `close_project`. Older: ask
  the user to update SYRA Studio before the lessons start (without it every lesson stays open in a window, and many
  at once crash it).
- `course.py slot list`: the `syra` places (12 for the PC by default, `config.json → syra_projects_at_once`). The
  lessons queue for them by themselves.
- **Permissions:** the lesson sessions start in this session's permission mode and must never stop to ask. If this
  session is in a mode that asks before commands or edits, ask the user to switch it to a mode that doesn't (auto or
  bypass permissions), before you start the sessions.
- `request_keep_awake(until: "session_idle")`, and tell the user: keep the PC plugged in and the lid open, leave
  SYRA Studio open, close other heavy apps (SYRA Studio keeps up to 12 lesson projects open in the background, and
  the renders need memory too). The lessons' projects have no window; SYRA Studio's start page lists them, and
  "Show" opens one, but editing it while its session works interrupts that lesson.
- Tell the user roughly what happens next: twelve sessions design at the same time; renders then run one by one in
  SYRA Studio's queue (shared with every other course running) as each lesson is ready; you check the course at the
  end and leave a report here.

## Phase B — the user away

### B1. Start the lesson sessions (`--set lessons`)

Do this **while the user is still at the PC**, as the last step of the pre-flight: starting a session in the course
folder may show them a card (trusting the folder, a permission), and an unanswered card would hold the whole night.
Check every session started (each `start_session` result, then `list_sessions`), and only then tell the user they can
leave.

One session per lesson, all in the same message, after a one-line title for the batch (the user asked for them, so
`initiation: "user_asked"`). For each, `start_session` with:

- `title`: `"<course short title> · L03 <lesson title>"` (under 60 characters), `name`: `l03` (with several
  courses, prefix the course's short name: `vbl-l03`).
- `context: "fresh"`, `cwd`: the course folder, `wake_when_done: true`. Leave the permission mode as this session's.
- `background` (the same for all): what the course is, that this skill runs it, that the course's look, style and
  plan are approved and read-only, that the other lessons' sessions run at the same time (and other courses' too,
  when there are) and share one SYRA Studio and one GPU, that the user is away and nobody will answer a question.
- `prompt` (the brief):

```
You are the lesson session for lesson <n> of the course in "<course folder>".
Use the course-animate skill (<SKILL path>): read its SKILL.md, then references/lesson.md, and follow lesson.md
from Step 0 to the end, alone. The user is away: never ask a question, never wait for an answer. Decide, note what you
decided, and keep going.
Your lesson: <code> "<title>" (chapter <c>: <chapter title>). Work dir: <course>/_course/lessons/L<nn>.
The course's look: <the picked style name(s)> (_course/style/look/), in the course's own colours.
Your lesson's section of _course/plan.md is "<the heading>"; the sample covered <lesson/moment, or "another lesson">.
SYRA Studio project name: "<course title> — L<nn> <title>". Always pass its projectId.
Report progress with course.py mark after every step. Finish with course.py mark --step done (or failed, with why)
and a short report: the video's path, the scenes, the sounds, and anything you're unsure about with its time.
```

### B2. Watch

1. Start the watcher **in the background**: `python <SKILL>/scripts/course.py wait "<course>"`. It returns when every
   lesson is done or failed (exit 0), or when one has gone quiet too long (exit 2, naming it). You are woken when it
   returns, and also each time a lesson session ends a turn.
2. Each time you wake: `course.py status`. For a lesson that is **done**, nothing to do yet. For one that **failed**
   or **stalled**: read its status note and its session's last report, decide the fix, and send it to that session
   with `SendMessage` (to its `local_…` id): what went wrong, what to do, from which step. Its context is still there;
   never start a second session for a lesson. If a fix needs the course style changed (it shouldn't), don't change it
   under running sessions: note it for the user.
3. Start the watcher again whenever it has returned and lessons are still open.

### B3. Check the course (`--set checking`)

When every lesson is done (or failed for good):

1. `python <SKILL>/scripts/course.py sheet "<course>"`, then **look** at `output/_course-sheet.png`: every lesson's
   intro, three body moments and outro, row by row. They must read as one course: the same frame, colours, type,
   logo, the look and the series devices used the same way, no lesson that looks like a different hand made it. Also
   look for a lesson whose body is thin, flat or repetitive next to the others.
2. For a lesson that doesn't match or falls short: `SendMessage` its session with exactly what to change (as timed
   notes, `references/direct.md`), and wait for it as in B2. One round per lesson; a second only for a real defect.
3. `python <SKILL>/scripts/course.py report "<course>"` writes `_course/report.md`.

### B4. Report (`--set done`, or `failed` with why)

Leave the user a short message for when they are back: where the videos are (`<course>/output/`), the course sheet,
one line per lesson (its file, length, anything a session was unsure about with its time), what failed and why if
anything did, and how to give notes (`L03 0:42 - …`, one lesson's notes go to that lesson's session). Offer to
archive the lesson sessions once the user is happy (only on their yes).

## When the root session started you

You are one of several courses made at once; the root session started you and watches every course from
`course.py fleet` (`references/courses.md`). For you that changes little:

- **The user answers you here**, in this session, at their own pace: they go from course to course. Ask your
  questions as clearly as if you were the only course (the course's title in the question, so they know which one
  they're answering), set `--waiting` each time, and keep working on whatever doesn't need the answer.
- **Shared on this PC:** the Styles view (take it with `course.py slot`, free it as soon as you've read the picks),
  the GPU and the HyperFrames checks (the scripts take turns on their own), SYRA Studio's one render queue, and its
  `syra` places (at most `syra_projects_at_once` projects open for the whole PC, every course's lessons together:
  skip the frame's SYRA handoff unless the user wants it, and close the sample as soon as it is approved).
- **Never touch another course's folder, palette file, sessions or SYRA Studio projects.** A saved category palette is
  shared: change it only when the user says the new colours are for every later course (A2.2).
- **The root session may write to you** (a question from the user, a fix after it compared the courses). Treat it as
  the user's message it relays; anything it asks beyond your course, decline and say why.
- Your phase (`course.py phase`) is how the root and the user see you: keep it current, and set `done` (or `failed`,
  with why) at the end.

## When something breaks

- **The transcription fails** for a lesson: its `transcribe.out.txt` says why. CUDA out of memory: nothing else should
  be on the GPU; run that lesson again. A wrong language: set `course.json → language` and run it again with `--force`.
- **The Styles view stays taken** (`course.py slot list` shows who holds it and for how long): ask the user whether
  that course is still picking; if not, `course.py slot free styles-view --owner "<course>" --force`.
- **SYRA Studio isn't answering** during Phase B: lesson sessions mark `failed` at the handoff. Note it; once it's
  back (the user may need to restart it), send each such session "SYRA Studio is back: continue from Step 6".
- **SYRA Studio projects left open** (a lesson session stopped between its handoff and its render):
  `list_open_projects` shows them (`window: false`). Once that session is stopped or done, `close_project` each of
  your course's (never another course's), and `course.py slot free syra --owner "<course>" --part L<nn>`. A place
  not marked for 4 hours is taken back by itself, but the project stays open until closed.
- **A render fails** in the queue (`job_status` failed): the session renders once more; if it fails again it marks
  failed with the job's message. Low memory is the usual cause: say so in the report.
- **Usage limits** stop sessions mid-way: they keep their work dirs and status; once the limit resets, send each
  open session "continue from your last step" (its status says which).
