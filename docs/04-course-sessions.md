# 04 · Course sessions: a master per course, a session per lesson

Owner's decision, 2026-12-01: bulk production works like the `course-animate` skill. Every course has **one master
session** and **one session per lesson** (12 lessons → 13 sessions; 5 courses → 65). Replaces doc 03 §3.3's shared
pool of 4–5 workers, which split courses into one-scene tasks that any worker could take.

## 1. Why

On 28 Nov a scene took 10–15 worker-minutes (52–63 scenes per course). The causes:
- a worker never kept a lesson in mind;
- every scene card repeated the course's style, plan and skills;
- five workers on one course waited for each other at that course's single Studio writer.

course-animate keeps each lesson in one head.

## 2. Sessions

| Session | Name (its `flow_work` worker name) | Does |
|---|---|---|
| Master | `<courseId>.master` | course plan, course voice, course frame, **final check** |
| Lesson N | `<courseId>.L03` | its narration (Fish), scene plan, every scene (and realistic clip), its review, fixes from the master |

- **Who owns a task** follows from its kind (`sessionFor` in `shared/src/courses.ts`). `pick` gives a session only its
  own tasks. Any other name gets only Google AI Studio narrations (`browser: true`), as before.
- **One conversation per session.** `courses/workers.ts` (SessionManager):
  - It starts a session's Claude process (`claude -p`, the PC's login, the same tool lock as before) only while that
    session has work.
  - New sessions get `--session-id <uuid>`; restarts get `--resume <uuid>`, so the session remembers its lesson.
  - Ids are kept in `<data>/workers/sessions.json`. A resume that fails at once starts a fresh conversation next time.
- **Sessions at once** (since 2026-12-03 "The app's own sessions", none by default, §10). At most `sessionsAtOnce`
  processes run together: the team's number (Courses screen, 0–65), or with Automatic `defaultSessions()` from the PC's memory (≈0.5 GB per session after 12 GB; 16 GB → 8, 32 GB → 40,
  48 GB+ → 65). Order: sessions holding a task first, then masters, then lesson 1 of every course, then lesson 2…
- **No idle waiting.** A session waits for its next card only when a quick server step (join, transcribe, put
  together) is about to give it one. If it is waiting on the team, another session or a render, it stops at once and
  frees its memory; the app resumes it later.
- **Shorter cards.** In one process, the first card of each kind carries the skills in full; later cards of that kind
  say they were given.
- Unchanged: one Studio project per course (Studio 0.5.0-beta.3 has no windowless projects), the app as the only
  Studio writer, one render at a time, leases and retries.

## 3. The frame and the final check

```
plan ─ frame (master) ─┐
Lxx transcribe ────────┴─ Lxx-scenes
voices, listening and transcription of every lesson run meanwhile
every Lxx-render ─ check (master) ─ fixes → those lessons' scenes, review, render again (one round)
```

- **frame**: the master designs the course frame (intro, outro, background, overlay, `style.md`, sound map). Every
  lesson is built on it. Nobody approves it: the lessons follow as soon as it is handed in.
- **No frame approval and no 3-second sample (owner, 2026-12-03).** From 2026-12-01 to 2026-12-03 the team approved
  stills of the frame (`frame-ok`) and a 3-second sample video (`sample`, `sample-render`, `sample-ok`) before any
  lesson. The owner removed both: "All I need to cancel … is frames generated before course starting. Also the preview
  of the 3 seconds generated for each course before it starts production." New courses don't get these tasks. A course
  started with them has them marked done with the note "Skipped" on the next tick (`skipPreviews` in
  `courses/engine.ts`), so it goes on. The task kinds stay in `shared/src/courses.ts` only so old courses still read.
- **check**: one contact sheet per lesson goes to the master. It passes the course, or names scenes to fix per lesson.
  Those scenes go back to their lesson sessions with the note, and those lessons are reviewed and rendered again. One
  round only. A course is done only when every task, this one included, is done.
- API: `POST /api/workers {max}|{auto:true}`. The course page shows the session chips. (The frame still, sample and
  checkpoint routes and `CheckpointBox.tsx` were removed on 2026-12-03.)
- Courses started before 2026-12-01 keep their old task list (no check), but their tasks still go to sessions.

## 4. Tested / not yet

- Tests: `bulk.test.ts` runs a whole 2-lesson course with its master and 2 lesson sessions over MCP: the frame once,
  no sample, only lessons rendered, and a final check with a fix. `workers.test.ts` covers the limit, masters first, resume and
  the memory default, and that an old course's frame approval and sample are skipped. `ai-studio.test.ts` covers browser narrations with sessions. Also `workers.test.ts`: the course line and the limit (parsing, pause, held task, resume). 76 tests pass (2026-12-03).
- Seen in the browser on an isolated server with a stand-in Studio: both panels, send back with notes, the course page
  note and the session chips.
- **Not yet:** a live run with real Claude sessions and SYRA Studio. Still to measure: how many sessions a production
  PC holds, how long `--resume` takes, and whether context grows too much over a long lesson.

## 5. Courses one at a time (owner, 2026-12-01)

Several courses are **produced in order**, oldest first, then in each batch's own order. Nobody has to approve
anything before or between courses (no frame approval or sample since 2026-12-03, §3).
- Only the oldest unfinished course designs its lessons (`lesson_scenes` and everything after it).
- Every later course gets `queuedBehind`: its lessons wait with the note "Waiting for “X” to finish".
- Masters, voices, listening and transcription of later courses go on meanwhile.
- A course is "finished" for this rule when its status is done.
- Paused courses don't hold the line, and neither does a course whose only open work is failed steps (it waits for
  Try again).
- Session order: masters first, then lessons course by course (the course in production first).

## 6. Claude's usage limit (owner, 2026-12-01)

All sessions share the PC's Claude account, so the master can't watch the limit (it is stopped by it too). The app's
session manager does:
- **Detecting it.** It reads each session's own Claude Code messages, never tool results. It recognises "usage limit
  reached|<unix time>", "… limit reached ∙ resets 4:50pm" and "resets Dec 3, 9am"; "now using Sonnet" is not a limit.
- **While limited.** It starts no session until the reset time plus 1 minute; with no time given, it tries again after
  30 minutes. Every task a session holds stays reserved for it until then (`holdLeasesUntil`), so nothing is handed out
  again or counted as a failure. The Courses screen says when work continues.
- **At the reset.** The stopped sessions continue first, each in its own conversation. A limit exit doesn't count as a
  crash and doesn't drop the conversation.

## 7. Any agent, not only Claude (owner, 2026-12-01)

- **Connecting.** Settings shows the one Claude Code command (owner's choice, 2026-12-02: the multi-agent command
  and other connection forms were tried and taken out). Since 2026-12-03 Settings also has **Connect Codex** and
  **Connect Antigravity** buttons (`server/src/setup/agents.ts`, `POST /api/connect/codex|antigravity`). The app writes
  only its own entry: in `~/.codex/config.toml` a `[mcp_servers.syra-creative-flow]` table with `url` and
  `http_headers`, and in `~/.gemini/config/mcp_config.json` (and `~/.gemini/antigravity/mcp_config.json` if it
  exists) an `mcpServers` entry with `serverUrl` and `headers`. The rest of each file is kept; Antigravity JSON it
  can't read is left alone with the reason. Clicking again after a new token or port updates the entry. Checked with
  the real Codex CLI 0.163 (`codex mcp get` reads it as streamable HTTP with the Bearer header); not yet with a live
  Codex or Antigravity chat.
- **Course sentences.** Like a single video's "Copy the sentence", every course has one sentence per session: the master
  and each lesson ("Give it to your own agents" on the Courses screen and the course page). Pasting one into any
  connected agent makes that agent that session. While an outside agent works on a session (any call in the last
  90 s), the app starts no session of its own under that name (`engine.activeNames`).
- **Wording.** The app says "agent" instead of "Claude". The exceptions name real things: the Settings connect
  section, the start-up setup that registers the app in Claude Code, and the command line the app uses to
  start course sessions by itself.
- **Not yet:** the app still starts its own course sessions with the Claude Code command line. Any other agent takes
  part through the sentences.

## 8. Scripts or voice-overs (owner, 2026-12-02)

The Courses screen starts with one choice for the courses being added:
- **Scripts**: as before, a script per lesson (and an overview); SYRA Creative Flow makes every voice-over (Director
  chooses, Fish Audio or Google AI Studio). The old "upload our own voice-overs" voice option is gone from this screen.
- **Voice-overs**: a folder of audio files is a course (a folder of course folders adds several), each file one
  lesson, ordered by number then name, titled from the file name, measured with SYRA Studio's ffprobe; an overview
  beside them is read; no scripts are needed or used. The course's voice is the team's own, with nothing to listen to
  (`source: "voiceovers"`, `picks.voice "own"`, `listenFirst false`).
  - Each lesson's transcription (SYRA Studio's words) becomes its script (`scripts/LNN.txt`), with its word count and
    language; the course's language follows.
  - The course plan waits for every lesson's transcription (it reads all the texts at once).
  - Every card of such a course says the texts are transcripts: names and terms may be misheard, the recording is the
    truth.

Switching the choice clears the list of courses not yet started. Courses already made, including ones with scripts
and the team's own voice-overs, run as before.

## 9. One sentence for all courses (owner, 2026-12-02)

"The user is not going to wait for one course preview at a time: they leave the PC to make all the courses and check
them the next day."
- **One sentence for all courses.** The "Waiting for an agent" card (Courses screen and course page, while a session
  has work nobody runs) copies "Make my SYRA Creative Flow courses". The agent calls `flow_courses`, takes the free
  sessions one after another (masters first), and keeps going until the courses are done. More chats go faster. The
  per-session sentences are still on the course page ("A sentence per session").
- **Previews removed (2026-12-03).** The same day the frame and the sample were made together, and every course's
  preview came before any lesson (`previewsFirst`). On 2026-12-03 the owner removed the frame approval and the sample
  altogether (§3), and with them that hold. Courses are made one at a time as in §5.
- **The team's sitting:** start the courses, give the sentence to one agent chat (§10) and leave. Nothing waits for
  the team.

## 10. One chat leads all the courses (owner, 2026-12-03)

"The sentence to claim the bulk courses is visible once the user clicks Start courses; he takes it to a Claude session;
this session is the master for all courses sessions; courses sessions are masters for the lessons' sub-sessions", in
any agent chat ("Claude, Antigravity or Codex").
- **The sentence shows at once.** On the Courses screen the "Give your courses to an agent" card shows whenever a
  course is running or queued, and after **Start** it scrolls into view and flashes. It is the same one sentence:
  "Make my SYRA Creative Flow courses" (`COURSES_SENTENCE` in `shared/src/courses.ts`).
- **The lead.** The chat that gets it calls `flow_courses` with no course. Its `howTo` makes it the lead: for every
  course whose course session is free it starts one sub-session of its own (a sub-agent, a background task or a new
  chat) with that course's sentence; it calls `flow_courses` again every few minutes and starts whatever is free, until
  every course is done. It never makes videos itself, except as a fallback when its agent can't start sub-sessions (then
  it takes the free sessions one after another, as before).
- **Course sessions** (worker `<courseId>.master`, sentence "Direct my SYRA Creative Flow course “…”: you are its course
  session (the master of its lesson sessions), worker …"): plan, voice, frame, final check, as before. When `flow_work`
  has nothing for one, it lists that course's free lesson sessions with their sentences, and the course session starts
  one sub-session per lesson, waits for them, then calls `flow_work` again for the final check. If its lessons wait
  for an earlier course, it stops and the lead starts it again later. `flow_courses {course}` ("Make my SYRA Creative
  Flow course “…”") makes a chat that course's session.
- **Lesson sessions**: unchanged; with nothing to do they stop and report, and their course session or the lead starts
  them again.
- Some agents don't let a sub-session start its own sub-sessions: the lead then starts the course's free lesson sessions
  itself (`flow_courses` lists them per course, with their sentences).
- **The app's own sessions are off by default.** Unset now means 0 (`workers.auto` turns on the memory default), so the
  app doesn't compete with the lead for the same sessions. The team can still pick a number or Automatic ("The app's own
  sessions" on the Courses screen).
- **Finished lessons play in each course's row** on the Courses screen (a green square plays it there, Close hides it),
  besides the player on the course page. No preview is made before production (§3).
- Tested: `bulk.test.ts` checks the lead's `howTo`, the course and lesson sentences, the course-only `howTo`, and the idle
  course session's list of free lessons; `workers.test.ts` checks the new default. Not yet run live with a real lead
  and sub-sessions in Claude, Antigravity or Codex.
