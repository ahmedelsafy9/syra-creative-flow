# 04 · Course sessions: a master per course, a session per lesson

Owner's decision, 2026-12-01: bulk production works like the `course-animate` skill. Every course has **one master
session** and **one session per lesson** (12 lessons → 13 sessions; 5 courses → 65). Replaces doc 03 §3.3's shared
pool of 4–5 workers, which split courses into one-scene tasks that any worker could take.

## 1. Why

On 28 Nov a scene took 10–15 worker-minutes (52–63 scenes per course). The causes:
- a worker never kept a lesson in mind;
- every scene card repeated the course's style, plan and skills;
- five workers on one course waited for each other at that course's single Studio writer.

course-animate keeps each lesson in one head and has the team approve the look before anything else is made.

## 2. Sessions

| Session | Name (its `flow_work` worker name) | Does |
|---|---|---|
| Master | `<courseId>.master` | course plan, course voice, course frame, **3-second sample**, **final check** |
| Lesson N | `<courseId>.L03` | its narration (Fish), scene plan, every scene (and realistic clip), its review, fixes from the master |

- **Who owns a task** follows from its kind (`sessionFor` in `shared/src/courses.ts`). `pick` gives a session only its
  own tasks. Any other name gets only Google AI Studio narrations (`browser: true`), as before.
- **One conversation per session.** `courses/workers.ts` (SessionManager):
  - It starts a session's Claude process (`claude -p`, the PC's login, the same tool lock as before) only while that
    session has work.
  - New sessions get `--session-id <uuid>`; restarts get `--resume <uuid>`, so the session remembers its lesson.
  - Ids are kept in `<data>/workers/sessions.json`. A resume that fails at once starts a fresh conversation next time.
- **Sessions at once.** At most `sessionsAtOnce` processes run together: the team's number (Courses screen, 0–65), or
  by default `defaultSessions()` from the PC's memory (≈0.5 GB per session after 12 GB; 16 GB → 8, 32 GB → 40,
  48 GB+ → 65). Order: sessions holding a task first, then masters, then lesson 1 of every course, then lesson 2…
- **No idle waiting.** A session waits for its next card only when a quick server step (join, transcribe, put
  together) is about to give it one. If it is waiting on the team, another session or a render, it stops at once and
  frees its memory; the app resumes it later.
- **Shorter cards.** In one process, the first card of each kind carries the skills in full; later cards of that kind
  say they were given.
- Unchanged: one Studio project per course (Studio 0.5.0-beta.3 has no windowless projects), the app as the only
  Studio writer, one render at a time, leases and retries.

## 3. Checkpoints and the final check (new tasks)

```
plan ─ frame ─ frame-ok (team) ─┐
         L01 transcribe ────────┴─ sample (master) ─ sample-render ─ sample-ok (team) ─ every Lxx-scenes
voices, listening and transcription of every lesson run meanwhile
every Lxx-render ─ check (master) ─ fixes → those lessons' scenes, review, render again (one round)
```

- **frame-ok**: when the frame is handed in, stills of lesson 1's intro and outro are saved (`frame.stills`). The team
  answers **Looks right**, or sends notes (the frame task goes back to the master with them; the sample is made again
  after).
- **sample**: the master picks 3 s of lesson 1 where something lands and builds it as `compositions/sample-scene.html`.
  The app puts it on `sample.html` with the background, the overlay and the narration from that point
  (`data-media-start`). It renders before any lesson. The team plays it: **This is the course**, or notes. The master
  may also hand in a sharpened `styleMd`.
- **check**: one contact sheet per lesson goes to the master. It passes the course, or names scenes to fix per lesson.
  Those scenes go back to their lesson sessions with the note, and those lessons are reviewed and rendered again. One
  round only. A course is done only when every task, this one included, is done.
- API: `GET /api/courses/:id/frame/:i`, `GET /api/courses/:id/sample`,
  `POST /api/courses/:id/checkpoint/frame|sample {ok:true}|{redo}`, `POST /api/workers {max}|{auto:true}`. The Courses
  screen and the course page show the panel (`web/src/components/CheckpointBox.tsx`), and the course page also shows
  the session chips.
- Courses started before this change keep their old task list (no checkpoints, no check), but their tasks still go to
  sessions.

## 4. Tested / not yet

- Tests: `bulk.test.ts` runs a whole 2-lesson course with its master and 2 lesson sessions over MCP, the frame sent
  back once, the sample, and a final check with a fix. `workers.test.ts` covers the limit, masters first, resume and
  the memory default. `ai-studio.test.ts` covers browser narrations with sessions. 65 tests pass.
- Seen in the browser on an isolated server with a stand-in Studio: both panels, send back with notes, the course page
  note and the session chips.
- **Not yet:** a live run with real Claude sessions and SYRA Studio. Still to measure: how many sessions a production
  PC holds, how long `--resume` takes, and whether context grows too much over a long lesson.
