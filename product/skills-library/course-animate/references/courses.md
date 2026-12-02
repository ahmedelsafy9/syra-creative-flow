# The root session: several courses at once

When the user gives more than one course, the work is a tree:

```
root session (you)                      references/courses.md: takes the list of courses, starts and watches them
├─ course session, course A             references/orchestrate.md: asks the user for the look and the palettes,
│  ├─ lesson session A·L01              holds the frame and sample checkpoints, starts its lessons, checks them
│  ├─ lesson session A·L02              references/lesson.md: one lesson, alone
│  └─ … one per lesson
├─ course session, course B
│  └─ …
└─ … one per course
```

You do only what is the same for every course: the inputs, the PC, starting the course sessions, watching them, the
final report. **Never design a course, pick its look or its palettes, or answer for the user:** every course session
asks the user itself, in its own session. A single course needs no root: the user starts a course session directly.

Keep the task list current, one step per heading below.

## R1. The courses

The user gives the course folders (one per course: its voiceovers, scripts and overview), and may add each course's
category and subcategory and its language. For each folder:

1. It exists and holds voiceovers (list its files). Anything wrong: say which course and what, and ask.
2. `python <SKILL>/scripts/course.py init "<course>" [--category <slug> --subcategory <slug>] [--language <code>]`:
   the pairing it prints, one line per course to the user ("Delivering with Voice and Body Language: 12 lessons, every
   voiceover has its script"). A bad pairing is the course session's to fix; mention it.

## R2. The PC

1. `python <SKILL>/scripts/doctor.py` once; fix anything marked `[!!]`. SYRA Studio answers (`get_app_info`).
2. SYRA Studio is 0.5.0-beta.4 or later (`get_app_info`: its `tools` have `close_project`). Older: ask the user to
   update it first; with it, every lesson stays open in a window and many courses at once crash it.
3. `python <SKILL>/scripts/course.py fleet "<course A>" "<course B>" …`: the lessons in all, the RAM, and SYRA
   Studio's share. Every lesson's project opens without a window and closes once its render is queued, and at most
   `syra_projects_at_once` (`config.json`, 12 by default) are open at once for the whole PC, every course together:
   about 0.3 GB each while open, so SYRA Studio stays near 4–5 GB at the busiest however many courses run. Tell the
   user the numbers plainly. On a PC with little free memory (under ~6 GB free), offer to lower
   `syra_projects_at_once` in `config.local.json` (lessons then wait longer for a place); with lots, it can go up.
   The user decides.
4. **Permissions:** every course session, and every lesson session under it, starts in this session's permission
   mode, and lesson sessions must never stop to ask. If this session asks before commands or edits, ask the user to
   switch it to auto or bypass permissions before R3.
5. Tell the user the cost plainly: every course and every lesson is a session running at the same time, so usage
   limits come sooner; sessions stopped by a limit keep their work and continue when sent "continue".

## R3. Start the course sessions

One session per course, all in the same message, after a one-line title for the batch (the user asked for several
courses at once, so `initiation: "user_asked"`). For each, `start_session` with:

- `title`: `"<course short title> — course"` (under 60 characters), `name`: a short slug of the course (`vbl`).
- `context: "fresh"`, `cwd`: the course folder, `wake_when_done: true`. Leave the permission mode as this session's.
- `background` (the same for all): that the user is making N courses at once with the course-animate skill, that a
  root session (you) started each one and watches them, that each course is its own and shares the PC (GPU, SYRA
  Studio and its one Styles view, its one render queue, the memory) with the others.
- `prompt` (the brief):

```
You are the course session for the course in "<course folder>", one of <N> courses made at the same time.
Use the course-animate skill (<SKILL path>): read its SKILL.md, then references/orchestrate.md, all of it, with its
section "When the root session started you", and follow it from A1.
Known so far: category <slug or "ask">, subcategory <slug or "ask">, language <code or "ask">; course.py init has run.
The user answers you here, course by course. Start A1 now, then ask the user for the course's look (a style from SYRA
Studio's library) and its palettes as soon as you can: nothing in the course is designed before both are chosen.
Mark your phase with course.py phase at every step, and set --waiting whenever you wait for the user.
```

Check every session started (each `start_session` result, then `list_sessions`). Starting a session in a course
folder may show the user a card (trusting the folder, a permission): they answer it now.

Then tell the user what happens next, in a few lines: each course session asks for its look (picked in SYRA Studio's
Styles view, one course at a time, since the view is one for the PC) and its palettes, then for its frame and its
3-second sample; they go from course to course in the sidebar (links to each). A course's lessons start the moment its
sample is approved, and the user can leave once every course shows `lessons` in `course.py fleet` (you'll say so).

## R4. Watch

1. Start the watcher **in the background**: `python <SKILL>/scripts/course.py wait-fleet "<course A>" "<course B>" …`.
   It returns when every course is done or failed (exit 0), or when a course that is running its lessons has gone
   quiet too long (exit 2, naming it). You are also woken each time a course session ends a turn: while the courses
   are still with the user that is often, and most of those wakes need one line from you at most.
2. Each time you wake: `course.py fleet …`. Tell the user, in a line, only what changed for them: which courses wait
   for them and for what (`waiting`), which have started their lessons. Once **every** course is in `lessons` or
   later, say the user can leave.
3. A course quiet too long, or a course session stopped (a usage limit, an error): `SendMessage` it (its `local_…`
   id): what you see, and "continue from your phase". Never start a second session for a course, and never send its
   lesson sessions anything yourself: that is the course session's work.
4. A question from the user about one course: answer from `fleet`, or pass it on to that course session with
   `SendMessage`, quoting the user's words. Decisions about a course (its look, colours, notes on its lessons) are
   made in that course's session.
5. Start the watcher again whenever it has returned and courses are still open.

## R5. Report

When every course is done (or failed for good): read each course's `_course/report.md` and look at its
`output/_course-sheet.png`. Leave the user a short message for when they are back: per course, where its videos are,
how many lessons are done, what failed and why, anything its session flagged; and how to give notes (in that course's
session: `L03 0:42 - …`). Courses look different from each other by design (each has its own look and palettes);
only within a course must the lessons match. Offer to archive the sessions once the user is happy (only on their
yes).

## When something breaks

- **The Styles view stays taken** (`course.py slot list`: who holds it, for how long) and that course is no longer
  picking (its session stopped): ask the user, then `course.py slot free styles-view --owner "<that course>" --force`
  and tell the waiting course session to try again.
- **SYRA Studio stops answering** or renders start failing across courses (low memory, the usual cause): tell the
  user, and offer to lower `syra_projects_at_once` (`config.local.json`); once SYRA Studio is back, send each course session "SYRA Studio is back: continue" (they pass it to their
  lessons).
- **Usage limits** stop sessions: once the limit resets, send each course session "continue from your phase"; it
  continues its lessons the same way.
