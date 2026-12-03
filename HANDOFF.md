# SYRA Creative Flow — development handoff

Last updated **2026-11-29**. Give this file to a new session first: it is the shortest complete picture. Everything
here was checked when written; verify anything marked *unverified* before relying on it.

---

## NEWEST (2026-12-03) — Connect Codex / Connect Antigravity buttons (docs/04 §7)

Settings → "Connect Codex or Antigravity": one click writes SYRA Creative Flow (this PC's address and token) into
Codex's `config.toml` or Antigravity's `mcp_config.json`, keeping everything else. `server/src/setup/agents.ts`,
`test/agents.test.ts`.

## Same day — one chat leads all the courses (docs/04 §10)

After Start, the Courses screen shows the one sentence "Make my SYRA Creative Flow courses" at once. The agent chat
that gets it (Claude, Antigravity, Codex…) is the lead: `flow_courses` tells it to start one sub-session per course with
that course's sentence; each course session (`<id>.master`) starts its lessons' sub-sessions when `flow_work` has nothing
for it. The app's own Claude Code sessions are now off unless the team picks a number or Automatic. Finished lessons
play inline in each course's row. **Not run live yet** with real sub-sessions.

## Same day — no frame approval, no 3-second sample

The owner removed the course frame stills and their approval, and the 3-second sample with its render and approval
(docs/04 §3, §9). The master still designs the frame (lessons are built on it); nobody approves it. Courses started
with those tasks have them marked done ("Skipped") and go on. Nothing else changed: one sentence for all courses,
courses one at a time, sessions, the usage limit and the final check are as before. The two paragraphs below that
mention approving the frame and the sample are history.

---

## 2026-12-01 — course sessions (docs/04-course-sessions.md)

The owner chose to make bulk production work like the course-animate skill. Each course now has **one master session**
(plan, voice, frame, 3-second sample, final check) and **one Claude session per lesson**, and these replace the shared
pool of 4–5 workers. The app starts and resumes sessions itself (`--session-id` / `--resume`). How many run at once is
the team's choice on the Courses screen, or by default set from the PC's memory (16 GB → 8, up to 65).

Before any lesson is designed, the team approves the course frame (stills) and the sample (video) on the Courses screen
or the course page. At the end the master compares every lesson and sends one round of fixes back.

Same day, at the owner's request (docs/04 §5–6): several courses are produced **one at a time**. Every course's frame and sample are made and approved first; then each course's lessons are designed only after the earlier course is finished. When Claude's **usage limit** stops sessions, the app waits for the reset time, keeps their tasks reserved, and continues them in their own conversations.

Typecheck is clean and 69 tests pass; the UI was checked on an isolated server. **Not run live yet** with real
Claude/Studio. Pushed at the owner's word (release 0.2.13+).
course-animate itself is still not installed on this PC (only `Downloads\course-animate2.0.rar` and `3.0.rar`).

---

## START HERE (2026-11-29, evening) — the state today

**Released: 0.2.12** (GitHub, public installer). **Installed on the owner's PC: 0.2.10** (it updates itself; the owner
may install by hand). Git: `main` = `24b2a0b`, everything pushed, working tree clean.

**How shipping works now (no manual installer builds):**
- Code: **private** repo `ahmedelsafy9/syra-creative-flow` (this folder; `gh` CLI signed in as `ahmedelsafy9`, at
  `C:\Program Files\GitHub CLI\gh.exe`, not on bash's PATH).
- **Every push to `main` = a release for all users.** `.github/workflows/release.yml`: typecheck → tests → version
  `0.2.<run number>` → build (`--publish never`) → upload installer + blockmap + `latest.yml` to a draft in the
  **public** repo `ahmedelsafy9/syra-creative-flow-releases` → check → publish. A failed check publishes nothing.
  Secret `RELEASES_TOKEN` = fine-grained PAT (Contents R/W on the releases repo only), **expires ~2027-11**.
  Batch edits before pushing; a doc-only push also makes a release.
- Download link for users (always newest): https://github.com/ahmedelsafy9/syra-creative-flow-releases/releases/latest/download/SYRA-Creative-Flow-Setup.exe
  (running it over an install updates in place). Unsigned → SmartScreen "More info → Run anyway".
- Installed apps update themselves (`desktop/src/updates.ts`, electron-updater): check at start + every 2 h (owner
  wants 2 h, not shorter), download quietly, "Restart to update" bar in the app + tray; installs on quit otherwise.
- App UI in a browser while the app runs: http://127.0.0.1:4310/ . Claude's MCP: http://127.0.0.1:4310/mcp (token).

**Built 2026-11-29 (all tested; see git log for details):**
1. *Skill Center for everyone:* `product/skills-library` (13 skills from the owner's PC; refresh with
   `node scripts/sync-skills.mjs` in `product/`, then push). On every start the installed app installs missing skills
   into `~/.claude/skills`, updates only the ones it installed and the user didn't change, never touches the user's own
   (or skills added in the app), and connects Claude to `syra-creative-flow` and `google-flow` when missing
   (`server/src/setup/claude.ts`, `skills/library.ts`). Google Flow MCP ships in `product/vendor/google-flow-mcp` (MIT
   fork) and runs on the app's own Node. Skills are stored byte for byte (`.gitattributes`); empty folders go through
   the manifest (the installer builder drops dot-files).
2. *Save to folder:* courses and single videos can name a folder; narrations and videos land there by themselves.
3. *Realistic scenes (Google Flow):* credit budget set up front; `flow_spend` / `flow_work_spend` book each clip's
   dry-run price, refused past the budget. **Unverified live** (no real clip made yet; a `<video>` in a lesson not
   rendered by Studio yet).
4. *Own voice-overs in courses:* Voice = "Upload our own voice-overs": a folder, matched to lessons by number → title
   → order (`courses/intake.ts` `scanVoices`); voice-overs beside the scripts are found by themselves. The course
   records nothing (no `course_voice` / `lesson_voice`); WAV/MP3/M4A all work (tested with real files).
5. *Render by itself:* "Looks good, render it" on a production now renders in SYRA Studio from the app
   (`tracker.renderInStudio`); before, it waited for a Claude chat and "did nothing". Try again re-renders.
   **Not yet tried on the owner's real production** ("The Version of You Ahead", eacx, still waiting for its render).
6. Course page per course (`#/c/<id>`), voice listening step, per-course choices, Studio projects reopen by themselves.

**Open / next:**
- Owner's courses BK-RET-02 and BK-RET-04 are paused waiting on Google AI Studio voices (need a Claude session with a
  browser). BK-RET-04's stuck Studio setup is fixed in 0.2.11+: press Try again after updating.
- The experiment server (port 4399, scratchpad) is gone; its report was never written.
- Workers load every MCP server registered in Claude (Creative OS, Google Flow) → memory: consider
  `--strict-mcp-config` plus the servers they need.
- Ideas the owner parked: a per-course "course director" session (like course-animate's master session: frame and
  3-second-sample approvals, final course check).

**Gotchas from these sessions:** backslashes in tool commands are halved (write scripts with the Write tool, or use
forward slashes); PowerShell variables ignore case (`$s` = `$S`); in a `&&` chain, `grep` hides a failing test —
check the test summary before committing; GitHub's build machine is faster, so tests must not depend on timing.

---

## 0. LATEST (2026-11-28, ~15:20) — bulk course production: read this first

**The major update in progress** is bulk production ("Courses"): `docs/03-bulk-production.md` is the design and its
§8–§12 the build status and live results. The owner's definition (§11): it is **bulk generation of the original
production option** — the same choices as the start screen (look, voice generator, format, skills, direction) plus
**course folders** (scripts for every lesson, maybe an overview) and a **primary + secondary theme**. Goal: 5 courses at
once, efficient in time and PC resources, same quality. Runs on the company's production PCs (Claude Ultra, paid Fish):
don't design around usage/credit/PC limits (memory note `production-pcs-no-limits`).

**Code (all under `product/`):** `shared/src/courses.ts`, `theme.ts`; `server/src/courses/` (`intake.ts` folders,
`store.ts` records in `C:\SYRA\Courses`, `batches.ts`, `engine.ts` task queue + leases + server steps, `cards.ts`,
`assemble.ts` lesson pages, `workers.ts` starts headless `claude -p` workers); `server/src/studio/writer.ts` (one Studio
task per project at a time); MCP tools `flow_work*`; web `screens/CoursesScreen.tsx`, `components/PicksEditor.tsx`.
Tests: `server/test/{courses,bulk,workers,ai-studio}.test.ts` — **49 pass** (5 shared + 44 server), typecheck clean.

**Git:** commits `85f5518` (save point), `02a31b9` (steps 2–3). **Everything after that is uncommitted**: step 4
(workers, pause/resume/retry, progress view), the start-screen-choices rework, Google AI Studio voices, fixes from the
live runs. Delete `product/server/voice-worker.tmp.ts` (experiment helper) before committing. Commit only with the
owner's OK. **Installed 2026-11-28 17:42** at the owner's word (`npm run package` + installer): the app now has
bulk courses, per-course choices, listening first, and the fixes below. Settings, token, productions kept; MCP 200.

**Key facts learned live:** a lesson must be a top-level page (`lesson-NN.html`) to render alone; Studio allows one
agent task per project; background `claude -p` workers can't use a browser here (Claude in Chrome isn't connected), so
**AI Studio narrations go to a worker with a browser** (`flow_work {browser:true, only:"voice"}`) — in the experiment,
the Claude app session using its built-in browser; the built-in browser keeps downloads as `.tmp` until Save (the app
now takes a complete-WAV `.tmp`, and never the same narration twice); AI Studio has 2,000+ voices (Rami is one).

**Live experiment RUNNING at hand-off** (owner authorized running to the end and saving downloads on the PC):
- 2 English courses × 10 lessons (Clear Emails: look chosen = Swiss Grid; Better Meetings: Flat vector), voice AI
  Studio "Rami", 4 workers. Isolated Flow server on **port 4399**, data in the scratchpad:
  `C:\Users\ahmed\AppData\Local\Temp\claude\ff7527d7789117ef\68ef45cf-572d-4e5d-973c-82f4cdbf46a6\scratchpad\flowlive3`
  (courses in `flowlive3\courses\<id>\output\`; resource log `scratchpad\experiment\resources.csv`).
- State at 15:16: **all 20 narrations done**; Better Meetings 3/10 lessons rendered; Clear Emails 0/10 (designing);
  ~23 creative steps queued. Expect 1–2 h more.
- To continue: `curl http://127.0.0.1:4399/api/courses` (or open `http://localhost:4399/#/courses`). If the server
  died with the old session, restart it: `node <scratchpad>\flowlive3\run.mjs` (from anywhere; it sets
  `SYRA_FLOW_DATA` and port 4399) — courses and leases resume by themselves; workers restart automatically.
- **16:50–17:00 (Cairo), next session:** the run had stalled 15:30–16:50. At 15:30 SYRA Studio stopped answering, and
  this PC's Claude account hit its **session limit** ("resets 4:50pm") at the same time: workers retried every ~2 min
  until the reset. Studio came back with **no project windows open**, so reviews and scenes were refused ("No project
  is open"); I reopened both course projects with `open_project` and pressed Try again on Clear Emails L01. Worker
  **w2 got no work for an hour** with 19 tasks waiting: its name had once been used with `only:"voice"`, which stuck to
  the name. Cleared live with one `flow_work {worker:"w2", browser:true}` call. Both fixed in code (uncommitted,
  tested; the running server still has the old code): `engine.work` sets a worker's abilities on every call
  (`submit` carries them on), and `StudioWriter.ensureOpen` reopens a course's project before every Studio edit/read
  and the render. Tests: ai-studio (sticky caps), bulk (reopen after a Studio restart). 49 pass.
- **~17:30, owner's request, built and tested (uncommitted):** every course has its own look, colours, voice,
  format, skills and direction; the team **listens to each lesson's voice before anything goes into Studio**
  (`voice_listen` team task; doc 03 §11). The running experiment (old code, started before) has no listening step.
  Parked for later at the owner's word: a per-course "course director" session like course-animate's master session
  (approvals of frame + 3-second sample, final course check).
- **~18:10: course page + a real bug.** Built a page per course (`#/c/<id>`, `web/src/screens/CourseScreen.tsx`,
  `GET /api/courses/:id/activity`, `POST …/open-in-studio`), checked in the browser on a copy of the experiment's
  courses. It showed a **review bug**: `engine.submit` applied a review's "redo these scenes" and then marked the review
  done, so the render started at once with the old scenes. Fixed (mark done first, then apply the answer); the bulk
  test now proves the second review and the render order (it fails on the old order). **In the experiment (old code),
  10 of 13 finished videos are stale**: BM L01–L06, CE L02, L03, L04, L06 rendered before their redone scenes. Their
  Studio compositions have the fixes; they need rendering again. **The installed app (17:42) still has this bug.**
- **~18:20, owner said "fix the run":** stopped the experiment tree (server + 4 workers), set those 10 lessons' render
  tasks back to waiting in course.json (event `render.requeued` in each events.jsonl), and restarted the server from
  this session on the **fixed code** (`node flowlive3/run.mjs`). Workers resumed their leases under the same names;
  the 10 re-renders queue one at a time. Each worker also loads Creative OS + 2 Google Flow MCP servers it never uses
  (next step 2, `--strict-mcp-config`).
- **18:10, installed again at the owner's word:** the app now has the course page and the review fix (checked in the
  bundle: the task is marked done before the answer applies). Status, Studio, MCP 200 and the 4 productions all OK.
- **~18:30, GitHub + auto-update:** code pushed to **private** `ahmedelsafy9/syra-creative-flow` (commit 939e47b);
  installers go to **public** `ahmedelsafy9/syra-creative-flow-releases` (README = install page).
  `.github/workflows/release.yml` builds 0.2.<run> on every push to main and publishes with secret `RELEASES_TOKEN`
  (fine-grained PAT, Contents R/W on the releases repo). **At hand-off the secret was NOT found** (API: 0 secrets), so
  the first run (46165484036) will fail at "publish": owner re-adds the secret, then `gh run rerun 46165484036 -R
  ahmedelsafy9/syra-creative-flow`. App side: `desktop/src/updates.ts` (electron-updater), `/api/update`,
  `web/src/components/UpdateBar.tsx`; owner installs the first published release by hand once. The experiment
  server was stopped from outside (lessons 7–10 unfinished); restart with `node flowlive3/run.mjs`.
- **~20:15, publishing works end to end.** Every push to `main` → GitHub Actions (private repo) checks, tests, builds
  `SYRA-Creative-Flow-Setup-0.2.<run>.exe` with `--publish never`, then uploads the installer, its block map and
  `latest.yml` to a draft in the public releases repo, checks all three, and publishes it (electron-builder's own
  upload raced and broke v0.2.2, which is missing latest.yml; leave it or delete it). Secret `RELEASES_TOKEN` =
  fine-grained PAT, Contents R/W on the releases repo only, **expires in about a year**. The owner's PC runs the
  published 0.2.3 (installed from the release page; its update check reached GitHub). The app icon is the logo
  (small sizes use a closer crop, `desktop/build/icon.ico`, `tray.png`).
- **2026-11-29, owner's three features (built and tested; see git log):**
  - *Skill Center for everyone:* `product/skills-library` = the 13 skills of the owner's PC, refreshed with
    `node scripts/sync-skills.mjs` (leaves out build folders, config.local.json and memory; blanks the Freesound key;
    stops if anything key-like remains). Stored byte for byte (`.gitattributes -text`): the app compares skills by
    fingerprint. On every start the installed app (`App.runSetup`) installs missing skills into `~/.claude/skills`
    (marker `.syra-skill.json`), updates only ones it installed and the user hasn't changed, never touches the user's
    own; then connects Claude to `syra-creative-flow` (token) and `google-flow` when missing (`setup/claude.ts`, via
    `claude mcp add --scope user`). The Google Flow MCP (MIT fork, `product/vendor/google-flow-mcp`, packages installed
    by `desktop/scripts/vendor.mjs`) runs on the app's own Node (`ELECTRON_RUN_AS_NODE`).
  - *Save to folder:* courses and single videos can name a folder; narrations (`Voices\L01 <title>.wav`) and videos
    land there by themselves. The browser's Save prompt was never needed (narrations are taken from Downloads as .tmp).
  - *Realistic scenes:* a Google Flow credit budget set up front (start screen, course choices, `flow_start`). Single
    videos: `flow_spend` books each clip's dry-run price (refused past the budget). Courses: a lesson's plan may mark
    its share of clips; each is a `scene_clip` step (one at a time for the PC) booked with `flow_work_spend`, imported
    into Studio, and its scene built around it. **Unverified live:** no real Flow clip has been made through it yet
    (it spends credits), and a `<video>` inside a lesson composition hasn't been rendered by Studio yet.
- When both courses are done: check each video (length, frames), the resource log, and report to the owner: time per
  lesson, PC resources, problems; then stop the server and the resource sampler (PowerShell `sample.ps1`).

**Next steps after the experiment:** (1) report + commit with the owner's OK; (2) workers load every MCP server
registered in Claude Code — try `--strict-mcp-config` while keeping the Fish connector; (3) a better way for AI Studio
narrations without a person's session (or recommend Fish/Gemini API — owner's call); (4) music bed + sound effects;
(5) desktop keep-awake + notifications, live stream instead of the 5 s refresh; (6) package and install with the owner.

---

## 1. What this is

**SYRA Creative Flow** turns a script into a finished video. **Claude is the Director**: it runs in the owner's own
Claude app, on their Claude plan, with **no API keys anywhere**. Claude connects to SYRA Creative Flow's **MCP server**
and builds the video in **SYRA Studio** (the team's HyperFrames-based Electron editor) through Studio's own MCP server
(`syra-studio`). Media comes from the owner's own services: the **Fish Audio connector** (voice), **google-flow MCP**
(stills and clips), and **Claude in Chrome** (e.g. Google AI Studio voices).

SYRA Creative Flow itself:
- keeps each production as an event-sourced folder on disk;
- hands Claude one **task card** at a time and checks every output;
- shows everything live in its **desktop app** (Windows, "Orbit Glass" look), where the owner prepares videos,
  picks the look, skills and direction, answers questions, listens to the voice, previews and approves.

## 2. Read in this order

1. This file.
2. `docs/product-vision.md`: the owner's brief. Non-negotiables: simple UI, one Director, reuse SYRA Studio, never
   rebuild its editor, timeline or renderer.
3. `docs/02-claude-as-director.md`: **the current design** (the "no API keys" revision).
   **`docs/03-bulk-production.md`: the major update in progress (2026-11-28)**: whole courses from folders of
   scripts, five at a time, run by the team on production PCs (Claude Ultra, paid Fish: no usage or credit limits to
   design around). Its §8 says what is built, §9 holds the Studio spike's results.
4. `product/README.md`: how to run, the MCP tools, tests, layout, safety.
5. `docs/01-architecture.md`: the original architecture. Its event contract, module rationale, UX spec and Studio
   integration still hold; its D1 (API-key Director) is replaced by doc 02.
6. `docs/00-audit.md`: SYRA Studio's 91 MCP tools (verified live) and answer shapes; lessons from Creative OS and
   OpenMontage.
7. The memory notes in `~/.claude/projects/E--Syra-Creative-Flow/memory/` (owner feedback from real productions).

## 3. Where things are

```
E:\Syra Creative Flow\
  HANDOFF.md                      this file
  docs\                           vision, 00-audit, 01-architecture, 02-claude-as-director (+ HTML render of 00/01)
    visual-directions.html        the six visual directions shown to the owner (self-contained; owner chose 4)
    visual-directions-src\        its builder + template, and orbit-theme.mjs (the script that rethemed app.css once)
  backups\                        product-before-desktop-and-skills-2026-11-27.tar (plain backup; no git)
  references\                     read-only extracts: SYRA-Studio, SYRA-Styles, OpenMontage. NEVER modify.
  .claude\launch.json             preview configs: flow-dev (server+app), flow-web (app only, Vite :5317), docs (:5420)
  product\                        the app (npm workspaces, Node 24, TypeScript)
    shared\src\                   contract shared by server and app: model.ts, events.ts, commands.ts, reducer.ts, derive.ts
    server\src\
      main.ts, run.ts, app.ts     startup (run.ts = startFlowServer, used by npm run dev AND the desktop app); App wires
                                  settings, store, Studio client, skills, tracker, MCP token, uploads, data migration
      config\paths.ts, settings.ts  data folder (C:\SYRA\Creative Flow), skill folders, settings schema
      mcp\server.ts               the MCP server Claude connects to: 15 tools + prompt "produce" + instructions
      engine\tracker.ts           the core: task cards, output checks, plan updates, assets, questions/waits, commands
      engine\plan.ts              task kinds → stages, plan validation, expandScenes, withVoiceReview
      director\cards.ts           the card text per task kind (HOW, which tools) + the production brief
      director\outputs.ts         zod schemas: what flow_submit must contain per task kind
      api\http.ts                 app API (REST + SSE), /mcp (token), local-only guards, file + thumbnail serving
      store\                      productionStore.ts (events.jsonl = truth, production.json snapshot), atomic.ts
      skills\catalog.ts           Skill Center: three sources (built-in, Claude, added), on/off defaults, cards' skills
      skills\manage.ts            add (upload .md/.zip/.skill, or write in the app), change use, remove
      studio\                     SYRA Studio MCP client (port scan, token, contract check), session lock, launcher
      parked\api-key-director\    the earlier API-key Director: NOT built, reference only
    server\test\                  units, api, skills, migrate, mcp (a whole production via a real MCP client), live\
    web\src\                      React 19 + Vite 8
      data\liveSource.ts          snapshot + SSE + commands (data\source.ts = the boundary; mock\ = /?simulation)
      screens\                    Start, Production, Skills, Settings
      components\                 DirectorPanel, StageList, VideoPanel, NeedsYou (the one "needs you" band),
                                  BriefPanel, DetailsPanel, LookPicker (search + grid), bits.tsx (BrandMark,
                                  TrackPlayer, AudioClip, Dialog, toast…)
      styles\app.css              all styling; the "ORBIT GLASS" block at the end is the current look
    web\public\                   logo.png (top bar), favicon.png
    brand\                        logo-source.webp (the owner's original logo), logo-square.png (margin trimmed)
    skills\                       the built-in skills (9)
    desktop\                      the Windows app (Electron 45)
      src\main.ts                 window, tray, single instance, log, show-another-server-then-take-over
      scripts\bundle.mjs          esbuild: main + the whole server → dist\main.mjs (no node_modules ship)
      electron-builder.yml        NSIS one-click per-user installer; extraResources: skills, web, icons
      build\                      icon.ico/png, tray.png (cut from the logo). scripts\make-icon.py = OLD star icon, unused
      release\                    build output: "SYRA Creative Flow Setup 0.1.0.exe" + win-unpacked\
    scripts\dev.mjs               runs server + app together

Outside the repo:
  C:\SYRA\Creative Flow\          SYRA's data: settings.json, mcp-token (Claude's local password), skills\ (added in
                                  the app; has reels-auto), uploads\, logs\flow.log. NOT in AppData: see §11.
  C:\SYRA\Productions\<id>\       each production: events.jsonl, production.json, assets\, inbox\ (Claude's drop folder)
  C:\SYRA\Projects\               SYRA Studio's projects (Studio decides this folder)
  ~\.claude\skills\               the owner's Claude skills: read in place as SYRA skills (never written to)
  ~\.claude.json                  Claude config: `syra-creative-flow` MCP registered at USER scope (token 0826…)
  %LOCALAPPDATA%\Programs\SYRA Creative Flow\   the installed app
  %APPDATA%\SYRA Creative Flow\   OLD data folder (migrated once) + electron\ (the app's browser cache)
  %APPDATA%\SYRA Studio\mcp-token Studio's MCP token (read at runtime, never copied)
```

**Git since 2026-11-28** (first commit `85f5518`, owner's OK). `references\`, zips and `backups\` are ignored. Commit
only when the owner asks.

**Other Claude sessions work in this same folder** (e.g. one ran productions as Director and left the memory notes).
Check file times before big edits, and don't stop dev servers you didn't start.

## 4. Run, develop, ship

```powershell
cd "E:\Syra Creative Flow\product"
npm install
npm run dev          # Flow Server + MCP on http://127.0.0.1:4310 (/mcp), app (Vite) on http://127.0.0.1:5317
npm test             # 30 tests (5 shared + 25 server)
npm run typecheck    # all four workspaces
npm run build        # the app into web/dist (served on :4310 and packaged into the desktop app)
npm run test:live    # SYRA Studio must be open: connection, contract "0", tools, style library
npm run app          # the desktop app from source (builds the app, bundles, starts Electron)
npm run package      # builds the app AND the installer: desktop\release\SYRA Creative Flow Setup 0.1.0.exe
```

- **Shipping a change to the owner:** `npm run package`, then quit the installed app and run the installer from
  `desktop\release`. It upgrades in place (settings, token, skills, productions stay) and reopens the app. Always ask
  the owner first: it closes their window (unsaved text on the start screen is lost).
- **The desktop app** runs the Flow Server inside Electron on port 4310 with the data in `C:\SYRA\Creative Flow`.
  Closing the window hides it to the tray (the server keeps running for Claude); tray → Quit stops it; tray → Start
  with Windows (packaged only). If something already answers `/api/status` on the port (e.g. `npm run dev`), the window
  shows that one, and starts its own server ~10 s after the other stops.
- **Testing without touching the owner's data:** set `SYRA_FLOW_DATA` to a temp folder (with a settings.json whose
  `productionsFolder` is temp too) and `SYRA_FLOW_PORT=4399`. For Electron add `--user-data-dir=<temp>` (a second
  instance) and `--remote-debugging-port=9333` to screenshot the window over CDP (`Page.captureScreenshot`).
- **Browser pane:** `flow-web` runs Vite on :5317, proxying `/api` to whatever serves :4310 (usually the installed app,
  i.e. the owner's real data: look, don't create productions there).
- `tsx watch` restarts the server on changes and **holds files open**: stop it before renaming server files.

## 5. How a production runs (the contract)

1. The owner prepares a video in the app (**Prepare for Claude** → a `draft`) and tells Claude the sentence the app
   shows, or gives Claude a script ("make this video with SYRA Creative Flow").
2. Claude: `flow_skill("director")` once, then `flow_start(script, … skills, direction)` or `flow_status` +
   `flow_claim(id)`.
3. Loop: `flow_next` → a **task card** (goal, how, tools, the chosen skills inline, the `submit` schema, and the
   production brief) → Claude works with the named tools → `flow_submit`, checked against `director/outputs.ts`
   (a bad output is refused with the reason) → the next card. `flow_add_asset` registers files/URLs/text,
   `flow_capture_frame` shows a Studio frame in the app, `flow_report` / `flow_decide` show activity and decisions.
4. Questions: `flow_ask` → the app's "needs you" band; Claude waits with `flow_wait` (see §9.2: keep waits short);
   a chat answer is recorded with `flow_answer`.
5. The app's Pause, Stop, Try again and "Looks good, render it" are tracker commands Claude sees on its next call.
6. Task kinds, planned by Claude in `analyze_script` and checked by `plan.ts`:
   `analyze_script → creative_direction → voice → voice_review → studio_setup → transcribe_voice → plan_scenes →
   build_scene×N → assemble → review → preview_gate → render` (+ optional `image`).
   - `voice_review` is **added by the server** after every `voice` task; its submit is refused until the owner chose
     "Sounds good, continue" (approval kind `voice`). "Record it again" needs a note; the card tells Claude to
     re-record, register a new "Narration" and ask again. The app plays it with `TrackPlayer`.
   - `plan_scenes` re-plans to exactly one `build_scene` per scene.
   - `preview_gate` is mandatory; its submit is refused until the owner chose "render".
   - Guided mode: `creative_direction` is refused until a `direction` question was answered.
7. The brief carries the owner's **direction prompt** (`input.directionPrompt`, from the start screen's "Direction for
   this video") with a rule that it outranks Claude's taste and skill defaults; the analyze_script and
   creative_direction cards point at it. `instructions` (notes) still exists for "Change instructions" mid-production.
8. Retries: a retryable `flow_fail` hands the task back once; then `waiting_for_user` until the owner presses Try again.

## 6. Skills

Three sources, read by `skills/catalog.ts` in this order (the first with a name wins):
1. **built-in** — `product/skills` (packaged into the app). Always used as set on the Skills screen: on unless listed
   in `settings.disabledSkills`. Not shown on the start screen.
2. **claude** — the owner's Claude skills in `~/.claude/skills`, **read in place** (never copied or changed). Linked
   folders and loose frontmatter accepted (an unquoted ": " in a description, descriptions over 1,024 characters are
   shortened); the folder name is the id. A skill installed in Claude shows up by itself.
3. **added** — uploaded (`SKILL.md`, `.zip`, `.skill`; zip-slip guarded, 300 MB / 5,000 files) or written in the app,
   stored in `C:\SYRA\Creative Flow\skills`. Removable. Has `reels-auto` (copied from `Downloads\agent-skills`).

- The **start screen's Skills row lists only the owner's own skills** (claude + added). They are ticked by default only
  if in `settings.enabledSkills` (the "Every video" switch, `POST /api/skills/:id/default {on}`).
- A production stores its choice in `input.skills` (built-ins that are on + the ticked own skills + always `director`).
- Cards get the chosen skills whose `applies_to` names the task kind (`forKind(kind, chosen)`). Skills with no
  `applies_to` ("whole video", which is every Claude skill) **come only with the first card** (`analyze_script`) and
  are listed in the brief with a rule to follow them; a skill with extra files gets its folder path in the card.
  See §9.3: this is too weak in practice.
- Use choices for added skills (`manage.ts` `SKILL_USES`): whole video / writing and planning / look and voice /
  building scenes / checking quality → `applies_to` task kinds.

Built-in skills: `director` (always; the charter), `script-analysis` (v1.2.0: analysis, planning, the task-kind
table incl. voice_review), `creative-direction`, `voice-direction`, `egyptian-arabic-explainer`, `explainer-video`,
`media-without-keys`, `hyperframes-motion-design`, `quality-control`.

## 7. Visual identity: "Orbit Glass"

Chosen by the owner from six directions (`docs/visual-directions.html`; references: Linear, Raycast, Runway, Spline,
Krea, Egyptian geometry). Deep-space background with a fixed star field and nebula glows (`body::before`), glass panels
(translucent surface, pink rim, blur), pink gradient primary buttons with glow, the Director as a glass panel with an
orbit ring, dark everywhere (`color-scheme: dark`).
- Tokens keep their old names: `--violet` is pink `#f0468e`, `--violet-2` `#ff9cc8`, `--surface` is glass,
  `--surface-solid` for popovers/dialogs/toasts, `--grad` the pink gradient, `--glow`, `--rim`. Green = done,
  amber = waiting for you, red = failed.
- New UI should use the tokens; the "ORBIT GLASS" block at the end of `app.css` holds the glass, buttons and Director.
- Logo files: see §3 (`brand\`, `web\public\`, `desktop\build\`). Windows may show an old shortcut icon until its
  icon cache refreshes.

## 8. Status

**Verified working**
- 30 automated tests pass; typecheck clean. The MCP test drives a whole production (script to completed video),
  including the voice review with a redo.
- The installed app (2026-11-28 07:4x build): Orbit Glass, look search (68 looks), 12 Claude skills + reels-auto in
  the picker, direction box, voice review, Claude's MCP connection 200.
- Live checks against SYRA Studio 0.5.0-beta.3 (contract "0"): import, write composition, lint, frame, draft render.

**Waiting on the owner**
- *(Installed 2026-11-28 17:42, so this is fixed in the owner's app.)* Long reference-image file names made
  "Prepare for Claude" fail ("Too big: expected string to have <=80 characters"); `App.upload` now shortens names to
  40 characters (extension kept) and the request accepts ids up to 120. Workaround until installed: short file names.
- **Leftovers for the owner to delete** (a safety check stopped me): `C:\SYRACreative Flow` (a mistyped copy of the
  token, settings and reels-auto); old Electron cache folders in `%APPDATA%\SYRA Creative Flow`; the test project
  "SYRA Flow integration test 2026-11-27-14-40" in `C:\SYRA\Projects`.

**Productions on disk (all paused at "your preview", none rendered yet)**

| id | title | notes |
|---|---|---|
| `20261127-production-9rw7` | مية جنيه والتضخّم | first real run: Flat vector, voice Fatima (Fish), 6 scenes, mix −15.5 LUFS |
| `20261127-imagine-you-re-standing--4i24` | The Version of You Ahead | Shadow Play look, 16 scenes, skill `animate` |
| `20261128-imagine-you-re-standing--eacx` | The Version of You Ahead | "Cold Present, Golden Future", 6 scenes + Google Flow clips (54 of 200 approved credits spent), voice review used |

To finish one: the owner watches it in SYRA Studio, presses "Looks good, render it" in the app, then in a new Claude
chat says "continue my SYRA Creative Flow production" (`flow_status` → `flow_next` → submit `preview_gate` → render).
**Render → final video in the app → `production.completed` has not been verified with a live Claude yet.**

## 9. Next steps (priority order)

1. ~~Install the pending fix~~ (installed 2026-11-28 17:42).
2. **Questions must be seen, and Claude must not hang.** `flow_wait` waits up to 280 s, but Claude's MCP client times
   out long before ("The operation timed out"), so Claude looked stuck for ~10 min and the owner never saw the
   direction question. Lower the server cap to ~45 s (`mcp/server.ts` flow_wait schema + tracker), update the
   instructions/cards to loop short waits, and make sure an open question is unmissable in the app (also an OS
   notification from the desktop app when a question opens while the window is hidden).
3. **Chosen skills and look must visibly lead** (owner feedback, memory note `chosen-skills-and-look-visible`):
   - Whole-video skills only ride on the first card: also put a short reminder of each chosen skill (title + what to
     apply) on every card, or include them in `creative_direction` and `build_scene` cards too.
   - At the direction check, Claude must say for each chosen skill how it will be used, or why not (add to the
     creative_direction card and the `creative-direction` skill).
   - Attach the chosen look to the Studio project (`create_project` with style picks / `show_styles`) in the
     studio_setup card.
   - Owner's rule: Google Flow footage is an **add-on** inside the chosen design, never the whole look.
4. **Activity goes stale during long work:** emit an automatic activity line on `task.started` ("Building scene 3") and
   ask for a `flow_report` at the start and end of each task in the cards.
5. **Finish one production end to end** (render → final video panel with a real MP4 → completed).
6. **Narration longer than a Fish call allows** (free plan: 500 bytes/call): a small server tool to join WAV parts into
   one asset, so Claude needs no Bash.
7. **Music:** Studio's sound library has no music beds; decide a source (licensed local folder, or generation with
   approval).
8. **"Waiting for Claude"** on the production screen when a production is running but Claude hasn't called for minutes
   (`directorSeenAt` is per production in the tracker).
9. **Desktop:** links Claude gives (`http://127.0.0.1:4310/#/p/<id>`) open in the browser, not the app (a
   `syra-flow://` protocol could route them); code signing; auto-update once builds are published somewhere.
10. **Skills:** edit an added skill's text in the app; a per-skill "use" choice for Claude skills (stored in settings,
    since their files are never written); changing a production's skills after it started.
11. **Later ideas:** more video types and skills, a production library, approval settings per production, replacing an
    asset from the app (tells Claude).

## 10. Rules for whoever continues

- **Never modify** SYRA Studio, its MCP server, `references\`, OpenMontage, Creative OS (`E:\CREATIVE-OS`) or the
  owner's `~/.claude/skills`. All Studio work goes through Studio's MCP tools, inside `begin_task` / `end_task`.
- **No API keys, ever.** No provider REST calls from the server. The only secrets are the two local MCP tokens.
- **Credits** (Fish, Google Flow) only with the owner's approval: quote first, then ask. Never sign in for the owner,
  never solve a challenge. Google Flow automation drives Google's site from the owner's account (may break, may be
  against Google's terms); mention once, it runs by the owner's choice.
- **Shared data stays out of AppData** (§11). Anything both Claude-launched and normally launched processes read goes
  under `C:\SYRA\…`.
- **Ask before restarting or reinstalling the owner's app.**
- **The owner:** non-technical Egyptian creative team lead. Calm, premium, plain-English UI; no jargon, no fake
  progress, no node graphs. Short messages, Arabic and English. Wants questions asked in the app (and said plainly in
  the chat), and wants their choices (skills, look, direction) visibly honoured.
- **Process:** inspect before coding, keep modules few, test every integration, verify UI changes in the real window
  (CDP screenshots or the browser pane), never claim something works until tested. Commit only when asked.

## 11. Gotchas learned the hard way

- **Windows AppData redirection (the 401 mystery).** The Claude desktop app is a packaged (MSIX) app. Files that any
  process started from it (Claude Code's tools, a dev server it launched) writes under `%APPDATA%` go to a private copy
  in `%LOCALAPPDATA%\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Roaming\…`; normally started processes (the installed
  app, via Explorer) see the real folder. Same path, different files: two tokens, two settings. Hence
  `C:\SYRA\Creative Flow` (migration: `App.moveLegacyData`; the token check also re-reads the token file on mismatch).
  `~/.claude.json` isn't redirected.
- **Backslashes in tool commands get halved** before reaching bash/python/node (`\\n` arrives as `\n`): edits with
  backslashes produced real newlines, control characters and broken Windows paths (`C:SYRACreative Flow`). Use the
  Edit/Write tools for text with backslashes, forward slashes for Windows paths in scripts, then scan for control
  characters.
- **Line endings are mixed (LF and CRLF) per file.** Python text mode on Windows writes CRLF: read/write with
  `newline=""`, or use the Edit tool.
- **Studio answer shapes:** `import_media` → `{ imported: [{ path }] }` (that path is the `mediaId` for `transcribe`);
  `render` → `{ status: "started", job, output }` then `job_status(id)` (`file.path` relative to the project);
  `create_project` → `{ projectId, dir }` (refuses an existing folder name; root composition starts at 10 s);
  `get_style` → `samplePath`/`sourcePath`, `thumbnail.jpg` beside `sample.mp4`; `lint.errors` is a count (details in
  `findings`, `blocksRender`).
- **Studio limits:** jobs live in memory (no cancel over MCP, lost on restart); its MCP refuses requests with an
  `Origin` header (server-side only); 4 MB body limit (one composition per scene); the task lock never auto-releases
  (always `end_task` in a `finally`).
- **Electron 45** downloads its runtime on first use (`node node_modules/electron/install.js` to fetch it now). npm 11
  holds back unapproved install scripts (`npm install-scripts ls`). **electron-builder 26** rejects unknown config
  keys; keep the desktop package's runtime `dependencies` empty. The install folder name comes from
  `extraMetadata.name`.
- **Electron's `userData`** defaults to `%APPDATA%\<productName>`: set to `…\electron` in `main.ts` so Chromium's cache
  stays apart from data.
- **CSS:** a grid inside a fixed-height scroller shrinks rows when cards clip (`overflow: hidden`) → use
  `grid-auto-rows: max-content`; `content-visibility: auto` squashed cards; multi-layer `background` gradients on
  `body` tile and seam → put the sky in one fixed `body::before`.
- **A background Electron window pauses CSS animations:** a CDP screenshot can catch a dialog mid fade-in. Not a bug.
- **Arabic:** RTL text inside LTR buttons needs `dir="rtl"`; with `direction: rtl`, SVG `text-anchor="start"` is the
  right edge; Arabic project titles show reordered next to Latin path parts (render paths with `dir="ltr"`).
- **MCP SDK:** `@modelcontextprotocol/sdk` 1.32 (client and server), zod 4.
