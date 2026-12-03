# SYRA Creative Flow — product

Script in → Claude directs → the video is built and previewed in SYRA Studio → video out. **No API keys anywhere.**

Claude (your own Claude app) is the Director. It connects to SYRA Creative Flow as an MCP server and does the work with
your other MCP servers and your browser. SYRA Creative Flow keeps the production, hands Claude one task card at a time,
checks what comes back, and shows everything live in its app, where you answer questions and can pause, stop or try again.
Why it is shaped this way: `../docs/02-claude-as-director.md` (revises `../docs/01-architecture.md`).

## How a video gets made

1. Open SYRA Studio. Open SYRA Creative Flow (the desktop app, below; or `npm run dev`).
2. Open Claude, paste your script, say **"make this video with SYRA Creative Flow"**.
   Or prepare it in the app (**Prepare for Claude**) and tell Claude the sentence the app shows.
3. Claude gives you the app link. Watch it there; answer its questions there or in the chat.
4. Claude: analyses the script and plans → chooses the look (SYRA Studio's style library) and the voice → records the
   narration (Fish Audio connector, Google AI Studio in Chrome, or your recording) → creates the SYRA Studio project and
   times every word → plans the scenes → builds each scene in SYRA Studio → mixes → checks quality → asks you to watch
   it in SYRA Studio → renders → the video appears in the app.

## The desktop app

SYRA Creative Flow is a Windows app: its own window and Start-menu icon, with the Flow Server running inside it.
Closing the window keeps it running in the tray (bottom-right, by the clock) so Claude can still reach it; right-click
the tray icon → **Quit** to stop it. The tray menu also has **Start with Windows**.

```powershell
cd "E:\Syra Creative Flow\product"
npm install
npm run package    # builds desktop\release\SYRA Creative Flow Setup 0.1.0.exe: run it once to install
npm run app        # or: run the desktop app straight from the source, without installing
```

The installer installs for this Windows user only (no admin), adds Desktop and Start-menu shortcuts, and keeps your
settings, token and skills (in `C:\SYRA\Creative Flow`) when you update or uninstall. It isn't code-signed, so
Windows SmartScreen may ask once: **More info → Run anyway**. The app's log is
`C:\SYRA\Creative Flow\logs\flow.log`. If a SYRA Creative Flow is already running on the port (for example
`npm run dev`), the app shows that one instead of starting a second.

## Developing

```powershell
npm run dev        # Flow Server + MCP on 127.0.0.1:4310 (restarts on change), app on http://127.0.0.1:5317
```

Then connect Claude once. The app's **Settings** shows the exact command, with this PC's token; it looks like:

```powershell
claude mcp add --scope user --transport http syra-creative-flow http://127.0.0.1:4310/mcp --header "Authorization: Bearer <token>"
```

The token is a local password between Claude and this app (127.0.0.1 only), not an API key. Claude also needs the
servers it works with, which you may already have: **syra-studio** (SYRA Studio's MCP), the **Fish Audio** connector,
**google-flow** (Google Flow in its own Chrome window), and **Claude in Chrome**.

## What Claude gets from SYRA Creative Flow (MCP tools)

| Tool | For |
|---|---|
| `flow_start`, `flow_status`, `flow_claim` | start from a script, list productions, take one prepared in the app |
| `flow_next`, `flow_submit`, `flow_fail` | the loop: a task card (goal, how, tools, skills, output shape) → the checked output → the next card |
| `flow_report`, `flow_decide` | one-line activity and creative decisions, shown live |
| `flow_skill` | the Skill Center (task cards include what they need) |
| `flow_add_asset` | register a file, an https URL (e.g. Fish's audio URL) or text; returns its path for SYRA Studio's `import_media` |
| `flow_capture_frame`, `flow_capture_style` | a frame rendered by SYRA Studio, a look's thumbnail: shown in the app |
| `flow_ask`, `flow_wait`, `flow_answer` | questions in the app and chat; waiting for answers, Try again, resume or stop |
| `flow_courses` | whole courses in production, each with its course session and free lesson sessions and their sentences; tells the chat given "Make my SYRA Creative Flow courses" to lead them (a sub-session per course) |
| `flow_work`, `flow_work_submit`, `flow_work_*` | a course session's loop (worker `<courseId>.master` or `<courseId>.L03`) |

Plus the prompt `produce` (in Claude Code: `/mcp__syra-creative-flow__produce`).

## Skills

Skills are the know-how Claude follows (writing, look, motion, quality…). The app's **Skills** screen:

- **Your Claude skills** (`~/.claude/skills`) appear by themselves, read in place and never changed.
- **Add** a skill that isn't in your Claude: upload a `SKILL.md`, `.zip` or `.skill` file, or write one in the app.
  You say when Claude uses it: the whole video, writing and planning, look and voice, building scenes, or checking
  quality. Added skills live in `C:\SYRA\Creative Flow\skills` and can be removed.
- **Every video**: a switch per skill. Your own skills start off (ticked per video); built-in skills start on and are
  always used unless you switch one off here.

Before each video, the start screen's **Skills** row lists only your own skills; tick the ones this video needs. The
production keeps its choice: task cards carry only the chosen skills, the brief lists them for Claude, and "whole
video" skills come with the first task. A skill that has scripts or other files tells Claude its folder. Claude can
also pass `skills` to `flow_start`.

## Tests

```powershell
npm test                                  # 30 tests: reducer, store, plan rules, skills (three sources, packages,
                                          # choice per production), data-folder move, app API + SSE, and a whole
                                          # production driven by a real MCP client (incl. the voice review)
npm run test:live                         # SYRA Studio must be open: connection, contract, tools, style library
$env:LIVE_STUDIO_WRITE="1"; npm run test:live   # also a "SYRA Flow integration test …" project and a 3 s draft render
```

## Layout

```
shared/   the contract both sides use: model, events, commands, reducer, derived views
server/   the Flow Server
  src/mcp/          the MCP server Claude connects to
  src/engine/       the tracker (task cards, checks, questions, commands) and the plan rules
  src/director/     task cards and the outputs each task must hand back
  src/api/          the app's HTTP API, SSE, local-only protections, file serving, /mcp
  src/store/        productions on disk (events.jsonl is the source of truth)
  src/skills/       the Skill Center: catalog (built-in + added folders), manage.ts (add, upload, write, remove)
  src/run.ts        starts the server; used by main.ts and by the desktop app
  src/studio/       SYRA Studio MCP client (status, frames, look thumbnails, opening projects)
  parked/           the earlier API-key Director, kept for reference, not built
web/      the app (React 19, Vite 8); /?simulation runs the design prototype
desktop/  the Windows app (Electron 45): src/main.ts (window, tray, server inside), scripts/bundle.mjs (esbuild:
          main + server into one file), electron-builder.yml (the installer), build/ (icons; scripts/make-icon.py)
skills/   the Skill Center: director, script-analysis, creative-direction, voice-direction, egyptian-arabic-explainer,
          explainer-video, media-without-keys, hyperframes-motion-design, quality-control
```

## Safety

- Local only: 127.0.0.1, foreign Host and Origin refused, no CORS; `/mcp` needs its token.
- Files come in only as audio, images, video, JSON or text; URLs only https and never to this PC or a private network;
  files are served by asset id from the production's own folder.
- Claude is told never to spend credits beyond what you approved and never to sign in for you; SYRA Studio edits go
  through its own tools inside labelled, undoable tasks.
- Google Flow automation drives Google's website from your account; Google may change it, and automated use may be
  against Google's terms. It runs by your choice.

## Known limits

- Claude must be open for a production to move; the app says when it is waiting for Claude.
- Whether a Fish Audio Arabic voice sounds Egyptian enough is untested; Google AI Studio or your own recording are the
  alternatives.
- SYRA Studio jobs can't be cancelled over MCP and don't survive a Studio restart.
- No real production has run end to end with a live Claude yet: that is the next step.
