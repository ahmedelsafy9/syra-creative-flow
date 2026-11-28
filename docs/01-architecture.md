# SYRA Creative Flow — Product & Architecture Definition (Phase 1 proposal)

Status: **approved by the owner on 2026-11-27**, then **revised the same day: Claude is the Director, no API keys** — see `docs/02-claude-as-director.md`, which replaces D1 (and parts of D2/D3). Phases 2–3 are built in `product/` (`product/README.md`); the first real end-to-end video with a live Claude is next.
Decisions that need the owner are collected in §13; until they are answered, the recommended option is assumed.

---

## 1. The product in one paragraph

A person pastes a script, optionally adds references, a look or a voice, and presses **Start**. One AI Director (Claude)
reads it, decides the creative direction, plans the production as a small task graph, and runs it: voice from a voice
provider, visuals designed as HyperFrames motion graphics (and generated images where the plan calls for them), scenes
built **inside SYRA Studio** through Studio's own MCP tools, checked with Studio's lint, frames and mix, then rendered by
Studio. The person watches real progress, answers the few questions that matter, opens the project in SYRA Studio at any
time to preview or adjust, and gets the final video in the same window.

Everything that *edits video* is SYRA Studio. Everything that *decides* is the Director. Everything else is a thin
backend that keeps the production durable, safe and observable.

## 2. Architecture at a glance

```
 ┌──────────────────────────┐   HTTP + SSE    ┌────────────────────────────────────────────┐
 │  Web UI (React, Vite)    │ ◄─────────────► │  Flow Server (Node 24, TypeScript)          │
 │  Script → Director →     │  stable app API │  127.0.0.1 only                             │
 │  Production → Video      │                 │                                             │
 └──────────────────────────┘                 │  api ─ productions ─ engine ─ director      │
                                              │          │             │        │           │
                                              │        store        capabilities skills     │
                                              │     (files on disk)    │                    │
                                              │                     studio (MCP client)     │
                                              └───────┬──────────────┬──────────┬───────────┘
                                                      │              │          │
                                  Anthropic Messages API   Voice / image   SYRA Studio MCP
                                  (the Director)           providers       127.0.0.1:3820/mcp
                                                           (Fish, Gemini)  (91 tools, renders,
                                                                            preview, undo, lock)
```

- **One process** to run (the Flow Server), serving the built web UI on the same origin. No database server, no queue
  server, no gateway, no second editor.
- **SYRA Studio stays untouched.** We are an MCP client of the server it already runs. Studio's own rules (task lock,
  undo, lint-gated render, path checks) remain the safety net for every edit.
- **The Director lives in the backend** (an app-owned Claude tool loop), not in an outside Claude Code chat. This is
  the main departure from Creative OS and from Studio's original "agent runs outside" stance; Studio does not change
  because of it — from Studio's point of view we are simply another MCP client.

## 3. Modules (and why each exists)

Eight backend modules, one web app, one shared contract package. Each has one job and a typed boundary.

| Module | Job | Why it must exist | Size target |
|---|---|---|---|
| `shared/` | Types + zod schemas for Production, Task, Event, API DTOs | Frontend and backend must agree on one contract; mock and real data use the same types | small |
| `server/api` | HTTP routes, SSE stream, upload, file serving, local-origin protection | The UI must never touch internals (§9) | small |
| `server/store` | Production folder on disk: `production.json` snapshot, `events.jsonl`, assets; atomic writes | Productions survive restarts (§6) | small |
| `server/engine` | Validates the plan graph, runs ready tasks, concurrency, pause/resume/cancel, retries, approvals, invalidation | Dynamic plans need a scheduler; it is ~400 lines, not a framework | medium |
| `server/director` | The Claude loop: prompts, tools, skill loading, per-task transcripts, structured outputs | Principle 2: one Director | medium |
| `server/skills` | Skill Center: scan `skills/*/SKILL.md`, index metadata, load on demand, validate | Principle 4; adding a skill = adding a folder | small |
| `server/capabilities` | Tool Center: capability → provider adapters (voice, image…), availability, cost, results | Principle 5; providers swap without touching skills or plans | small–medium |
| `server/studio` | MCP client to Studio, connection/port/token, contract check, task-lock guard, project pinning, launch/open | Principle 9; one place that knows Studio's quirks | medium |
| `server/config` | Settings file, secrets (Windows Credential Manager / env), paths | Principle 13; keys never leave the backend | small |
| `web/` | The production interface | Principle 1, 8, 11 | — |

Things deliberately **not** built (each was considered and rejected — see audit §5/§6): a tool gateway/proxy, a workflow
DSL or graph editor, multiple agents, a policy-tier engine with tickets, a 15-stage Director state machine, a SQLite
schema, a plugin marketplace, a separate observability app, our own renderer or preview.

## 4. The Director contract

### 4.1 How it runs

- **Runtime:** Anthropic **Messages API** with tool use, driven by our own loop in `server/director` (official
  `@anthropic-ai/sdk`). Our loop is required because the engine must interleave approvals, pause/cancel, persistence and
  event emission between turns, and because the Director's tools are local (Studio on `127.0.0.1`), so a hosted agent
  could not reach them. (Alternatives and the decision: §13 D1.)
- **Model:** `claude-opus-5-5`, adaptive thinking; effort `high` for analysis/direction/planning/review, `medium` for
  building. Server-side refusal fallback enabled. Prompt caching on the stable prefix (system prompt + tools + loaded
  skills). Server-side compaction for long build tasks.
- **One Director, many short focused turns.** Each *director task* in the plan (analyse, direct, plan scenes, build
  scene N, review) is a separate conversation that starts from the **production brief** (script, direction, scene plan,
  decisions — a compact, always-current document) plus the skills that task needs. Same identity, same charter, same
  memory document — not multiple agents. This keeps context small, makes each task resumable and retryable on its own,
  and isolates failures.

### 4.2 What the Director receives

1. **Charter** (system prompt): role, taste rules, the production principles, the Studio building rules (from Studio's
   agent contract), the event-friendly reporting rules ("say what you're doing in one short sentence").
2. **Skill index**: name + one-line description of every enabled skill (never the bodies).
3. **Production brief**: script, user preferences, current direction, scene plan, decisions, what the user changed.
4. **Task card**: the task's kind, goal, inputs (asset refs), acceptance checks, and the skills pre-selected for it.

### 4.3 Director tools (what it can call)

| Tool | Purpose |
|---|---|
| `load_skill(id)` / `read_skill_file(id, path)` | Pull a skill body or one of its reference files into context |
| `report(text)` | One-sentence activity line for the UI ("Pairing a calm teal look with the clinic scenes") → `director.activity` |
| `record_decision({topic, choice, options, reason})` | Append to the decision log (shown as "Important decisions") |
| `submit_plan(plan)` | (planning task only) the task graph, validated by the engine before it is accepted |
| `submit_result(output)` | Finish the current task with a structured output matching the task kind's schema |
| `ask_user({question, options, recommended, why})` | Raise an approval/choice; the task waits (`approval.required`) |
| `generate_voice(…)`, `generate_image(…)` | Capability calls through the Tool Center (provider chosen by the backend) |
| Studio tools (curated subset, §8.3) | Build and inspect inside SYRA Studio; `projectId` injected automatically |

The Director **cannot**: run shell commands, read or write arbitrary files, call providers directly, render the final
video on its own (render is an engine task after the gate), or approve its own questions.

## 5. Skill Center contract

```
product/skills/<id>/
  SKILL.md            frontmatter + instructions (Agent Skills compatible: `name`, `description` required)
  references/*.md     optional deeper material, loaded one file at a time
  examples/           optional
```

```yaml
---
name: egyptian-arabic-explainer          # id, kebab-case, = folder name
description: Writing, pacing and voicing explainers in Egyptian Arabic. Use when the script or audience is Egyptian.
title: Egyptian Arabic explainers         # shown in the Skill Center
category: language                        # creative | story | visual | motion | audio | language | quality | studio
version: 1.0.0
enabled: true
applies_to: [analyze_script, creative_direction, voice, build_scene]   # task kinds where it is offered
uses: [voice.generate]                    # capabilities it expects (validation: warns if unavailable)
---
```

- **Discovery:** at start the server scans the folder and builds the index (id, title, category, description,
  applies_to, version, hash). Invalid skills are listed with the reason and skipped — the app still starts.
- **Selective loading:** the Director sees only the index. The planner attaches skill ids to tasks; the engine
  pre-loads those for that task; the Director may `load_skill` more. Every load emits `skill.loaded`.
- **Versioning:** the skill's version + content hash is recorded on each task that used it, so a production shows which
  expertise shaped it and a changed skill can be detected.
- **Enable/disable:** a flag in frontmatter, overridable in settings. Install = drop a folder; update = replace it.
- **Not now:** marketplace, signing, dependency resolution, permissions beyond `uses`.
- **Seed skills for the first milestone:** `director` (core charter extension), `script-analysis`, `explainer-video`,
  `egyptian-arabic-explainer`, `voice-direction`, `hyperframes-motion-design` (how to build well in Studio:
  distilled from Studio's `docs/agent-contract.md`, `library/building-blocks.md`, style DESIGN.md conventions),
  `quality-control`. Knowledge sources to distil from: the owner's existing skills (`masry-lesson-script`, `animate`,
  `animate-whiteboard`, `hyper-pro`…), Creative OS `director/protocols/*.yaml` (rubric, stage questions), OpenMontage
  `skills/meta/reviewer.md` (critique rules).

## 6. Tool Center (capabilities) contract

```ts
interface Capability<I, O> {
  id: 'voice.generate' | 'image.generate' | /* later */ 'music.generate' | 'video.generate' | ...;
  input: ZodSchema<I>;                       // provider-neutral: what, not how
  providers: ProviderAdapter<I, O>[];        // ordered by settings preference
}
interface ProviderAdapter<I, O> {
  id: string; name: string; models: string[];
  availability(): Promise<{ ok: boolean; reason?: string }>;   // key present, reachable
  estimate(input: I): { usd: number | null; seconds?: number };
  run(input: I, ctx: RunContext): Promise<CapabilityResult<O>>;
}
interface CapabilityResult<O> {
  ok: boolean; output?: O; files: { path: string; kind: 'audio'|'image'|'video'; mime: string }[];
  provider: string; model: string; costUsd: number | null; durationMs: number;
  seed?: string | number; error?: { code: string; message: string; retryable: boolean };
}
```

- The Director asks for **what** (`generate_voice({ text, language: "ar-EG", direction: "calm documentary, warm",
  voice?: "<id or description>" })`); the backend picks the provider by preference ∩ availability, records the choice.
- Results are written into the production's `assets/` and registered as **Assets** (with provider, model, prompt, seed,
  cost, input hash). The input hash makes regeneration idempotent: same inputs → reuse, unless the user asked to
  regenerate.
- Retries: provider errors marked retryable get up to 2 retries with backoff; then the task fails cleanly.
- Cost: every call records actual cost; a production **spend limit** (setting) pauses for approval before an action
  whose estimate would cross it.
- First providers: **Fish Audio** (voice; adapter lifted from Creative OS `src/voice/fish.mjs`), **Gemini TTS**
  (voice, second choice), **Gemini image** (image, if D3 approves). Everything Studio already does (transcription,
  sound library, audio clean-up, mixing, effects, render) is **not** a capability here — it is a Studio call (§8).

## 7. Production Job, Task and Event model

### 7.1 On disk (one folder per production)

```
<ProductionsFolder>\<id>\                 default C:\SYRA\Productions\<yyyymmdd-slug-xxxx>
  production.json        snapshot of the whole Production (atomic write after every event)
  events.jsonl           append-only events, each with a monotonic seq
  director\<taskId>.jsonl  the Director's conversation for that task (for resume and audit)
  assets\                 generated and uploaded files (voice, images, frames, final video copy)
```

The Studio project itself stays where Studio puts it (`C:\SYRA\Projects\<title>`) and is referenced by path.
State is **event-sourced lite**: every change is an event; `production.json` is the reduced snapshot, so a crash loses
nothing that was announced, and the UI can be rebuilt from events.

### 7.2 Types (abridged — full zod schemas go in `shared/`)

```ts
type ProductionStatus = 'draft'|'running'|'paused'|'waiting_for_user'|'failed'|'completed'|'cancelled';

interface Production {
  id: string; title: string; createdAt: string; updatedAt: string; status: ProductionStatus; seq: number;
  input: { script: string; language?: string; aspect: '16:9'|'9:16'|'1:1'; style?: string; voice?: string;
           instructions?: string; references: AssetRef[]; approvals: 'guided'|'autopilot' };
  direction?: { summary: string; tone: string; audience: string; styleIds: string[]; voice: VoiceChoice;
                pacing: string; durationTargetSec: number };
  plan?: { version: number; stages: Stage[]; tasks: Task[] };
  studio?: { projectDir: string; projectId: string; composition?: string; lastFrame?: AssetRef };
  assets: Asset[]; decisions: Decision[]; approvals: Approval[];
  cost: { spentUsd: number; estimatedUsd: number | null; limitUsd: number | null };
  output?: { video: AssetRef; durationSec: number; renderedAt: string; studioRenderPath: string };
  error?: UserFacingError;
}

interface Stage { id: string; title: string; kind: StageKind; taskIds: string[] }   // what the UI shows (≤ 8)

type TaskStatus = 'pending'|'queued'|'running'|'completed'|'failed'|'needs_review'|'waiting_for_approval'
                |'skipped'|'cancelled'|'stale';

interface Task {
  id: string; stageId: string; kind: TaskKind; title: string; why: string;
  deps: string[]; status: TaskStatus; executor: 'director'|'capability'|'studio';
  skills: { id: string; version: string; hash: string }[];
  input: unknown; output?: unknown; inputHash: string;
  attempts: { n: number; startedAt: string; endedAt?: string; error?: UserFacingError; costUsd?: number }[];
  progress?: { fraction?: number; label: string };          // only from real signals
}

type TaskKind = 'analyze_script'|'creative_direction'|'plan_scenes'|'voice'|'transcribe_voice'|'image'
              |'studio_setup'|'build_scene'|'assemble'|'review'|'preview_gate'|'render';
```

### 7.3 Dynamic planning without a DSL

- The plan is **data the Director writes** (`submit_plan`), composed from a fixed vocabulary of task kinds. Each kind
  has: executor, input/output schema, allowed tools, default skills, whether it may run in parallel.
- The engine validates: acyclic, known kinds, every input produced by a dependency, Studio-mutating tasks serialized
  (Studio has one task lock per project), at most one render.
- The engine runs ready tasks: capability tasks in parallel (limit 3), Studio-mutating tasks one at a time, director
  thinking tasks one at a time per production.
- **Invalidation:** retry/regenerate/replace marks the task and everything downstream `stale`; only those re-run.
  Completed upstream work (and assets whose input hash still matches) is reused.
- **Replanning:** a changed instruction triggers a `replan` director task that may edit only not-yet-completed tasks
  (plan version +1, `plan.updated`).

Typical first plan for a short Egyptian Arabic explainer (the Director decides; this is an example):

```
analyze_script → creative_direction ─┬─ voice ─ transcribe_voice ─┐
                                     ├─ plan_scenes ──────────────┼─ studio_setup ─ build_scene ×N ─ assemble ─ review ─ preview_gate ─ render
                                     └─ image ×k (optional) ──────┘
```

### 7.4 Event contract

Envelope (one line in `events.jsonl`, one SSE message):

```ts
interface FlowEvent { seq: number; at: string; productionId: string; type: EventType;
                      taskId?: string; data: Record<string, unknown> }
```

| Group | Types |
|---|---|
| Production | `production.created`, `production.updated`, `production.paused`, `production.resumed`, `production.cancelled`, `production.failed`, `production.completed` |
| Director | `director.started`, `director.activity` (one sentence), `director.analysis.completed`, `director.direction.chosen`, `decision.recorded`, `skill.loaded` |
| Plan & tasks | `plan.created`, `plan.updated`, `task.queued`, `task.started`, `task.progress` (real signals only), `task.completed`, `task.failed`, `task.stale`, `task.needs_review` |
| Assets | `asset.created`, `asset.replaced` |
| Studio | `studio.connected`, `studio.unavailable`, `studio.project.created`, `studio.scene.updated`, `studio.preview.updated` (new frame/contact sheet), `studio.user_took_over` |
| Approvals | `approval.required`, `approval.resolved` |
| Quality | `quality_check.started`, `quality_check.completed` (findings, blocking?) |
| Render | `render.started`, `render.progress`, `render.completed`, `render.failed` |
| Cost | `cost.recorded` |

Progress honesty: `task.progress` only carries numbers that come from a real source (Studio `job_status`, provider
streaming, scene i of N built). Otherwise the UI shows an indeterminate state with the Director's activity sentence.

### 7.5 Real-time delivery: SSE

`GET /api/productions/:id/events` (Server-Sent Events). Chosen over WebSockets because traffic is one-way
(server→UI), SSE reconnects automatically and resumes with `Last-Event-ID` = `seq`, and it needs no extra library.
On connect the server sends a `snapshot` message (the current `production.json`) and then live events after that `seq`;
on reconnect it replays from `events.jsonl` after `Last-Event-ID`. Commands go through normal POSTs. No polling by
the UI.

## 8. SYRA Studio integration contract

### 8.1 Connection

- Endpoint `http://127.0.0.1:3820/mcp` (Streamable HTTP), bearer token read at runtime from
  `%APPDATA%\SYRA Studio\mcp-token`; if 3820 is busy Studio moves port — try 3820–3830 (as Creative OS's adapter does).
- On connect: `get_app_info` → check `contractVersion` (today `"0"`) and that every tool we use exists; otherwise
  `studio.unavailable { reason: 'needs_update' }` with a plain message.
- Studio not running → `studio.unavailable { reason: 'not_running' }`; the UI offers **Open SYRA Studio**, which the
  server does by launching the installed exe (path from settings; default
  `%LOCALAPPDATA%\Programs\SYRA Studio\SYRA Studio.exe`). Productions pause at the next Studio task until it is back.

### 8.2 Lifecycle mapping

| Production step | Studio tools (existing) |
|---|---|
| Choose a look | `list_styles`, `get_style` (DESIGN.md as reference, never a template) |
| Create project | `get_style_picks` (detect stale tray, §13 D5), `create_project(title, format, fps)` → pin `projectId`/`dir`; the root starts at 10 s, so the build sets `index.html`'s `data-duration` to the voice length with `write_file` |
| Bring assets in | `import_media(absolute path inside the production folder)` |
| Fonts (Arabic) | `add_font` |
| Build scenes | `begin_task` → `begin_group` → `write_file` (compositions/cards), `create_composition`, `add_clip`, `move_clip`, `trim_clip`, `set_control`, `studio_*` element edits, `apply_transition`, `apply_effect` → `end_group` (returns lint) → `end_task` |
| Voice timing | `transcribe(mediaId)` → `job_status` → `get_transcript` (word ids to anchor scenes) |
| Sound | `list_sounds`, `add_sound`, `get_mix`, `set_track_audio`, `duck_music`, `clean_audio` |
| See the result | `render_frame(time)`, `contact_sheet(times)` (frames to the Director and to the UI) |
| Quality | `lint`, `get_mix` loudness, contact-sheet review by the Director |
| Safety | `snapshot(label)` before risky edits, `undo_group` to take back a step |
| Preview | the person in SYRA Studio (`open_project` fronts the window); our UI shows Studio-rendered frames |
| Render | `render(preset)` → `job_status(id)` until done → output path in `<project>\renders\` |

### 8.3 Rules the `studio` module enforces (so the Director cannot get them wrong)

1. **Always pass `projectId`.** Studio tools otherwise act on the last-focused window.
2. **Task lock guard:** every Studio-mutating task is wrapped in `begin_task(label)` / `end_task()` in a `finally`;
   labels are human ("SYRA Flow · Building scene 3"). No forgotten locks (Studio has no auto-unlock).
3. **User took over:** a `{"status":"interrupted_by_user"}` answer ends the task as `needs_review`
   (`studio.user_took_over`), never retried; the next director task re-reads `get_project`.
4. **No blind retries of edits** (Studio's own advice). Read-only calls may retry once.
5. **Curated tools:** the Director gets ~35 of the 91 tools (build, inspect, see, sound, fonts, snapshot/undo). Rough-cut,
   Premiere export, three-point editing etc. are not exposed until a production type needs them.
6. **Paths:** `import_media`/`open_project` only with absolute paths inside the production or project folder.
   Compositions are split per scene (`compositions/scene-N.html`) so no `write_file` comes near Studio's 4 MB request limit.
7. **Polling stays server-side:** Studio sends no progress notifications, so the `studio` module polls `job_status`
   (every 2 s while a job runs) and turns it into `task.progress` / `render.progress` events; the UI never polls.
8. **Render** is an engine task after the preview gate; a lint refusal (`refused_lint_errors`) becomes a
   `needs_review` with the findings, sent back to the Director as a fix task.

### 8.4 Opening in SYRA Studio (the user's path)

**Open in SYRA Studio** → `open_project(dir)` via MCP (fronts the existing window or opens it); if Studio is not running,
launch `SYRA Studio.exe "<projectDir>"` (single-instance hand-over is built in). The production keeps running only for
tasks that do not touch Studio while the person has the project in front of them; at the preview gate the production
waits for **Looks good — render** or **Change something** (free text → replan).

## 9. Application API (stable, UI-facing)

All JSON. Served on `127.0.0.1` only; requests must carry the same-origin session cookie and a matching `Host`; any
foreign `Origin` is refused (DNS-rebinding and cross-site protection).

| Method & path | Purpose |
|---|---|
| `GET /api/status` | Studio connection, Director ready (key present), providers available — plain-language |
| `GET /api/options` | Choices for the input screen: styles (thumbnails via Studio), voices, aspect ratios, defaults |
| `POST /api/uploads` | Upload a reference/script/voice file → `AssetRef` (type and size checked) |
| `POST /api/productions` | Create and start `{ script, aspect, style?, voice?, instructions?, references[], approvals }` |
| `GET /api/productions` | Recent productions (title, status, thumbnail, updated) |
| `GET /api/productions/:id` | Snapshot |
| `GET /api/productions/:id/events` | SSE stream (§7.5) |
| `POST /api/productions/:id/pause` · `/resume` · `/cancel` | Control |
| `POST /api/productions/:id/approvals/:approvalId` | `{ choice: optionId \| 'approve' \| 'reject', note? }` |
| `POST /api/productions/:id/instructions` | `{ text }` → replan of unfinished work |
| `POST /api/productions/:id/tasks/:taskId/retry` | Retry a failed task |
| `POST /api/productions/:id/tasks/:taskId/regenerate` | `{ note? }` → regenerate output, invalidate downstream |
| `POST /api/productions/:id/assets/:assetId/replace` | Replace an asset with an upload; downstream goes stale |
| `POST /api/productions/:id/open-in-studio` | Open/front the Studio project |
| `POST /api/productions/:id/render` | Approve the preview gate and render |
| `GET /api/productions/:id/files/:assetId` | Stream an asset (audio, frame, video), path-checked |

## 10. Frontend experience specification

### 10.1 Screens

1. **Start** (empty state and home). A calm composer:
   - Large script field (`dir="auto"`, Arabic-ready font), "Upload script" (.txt/.md/.docx later), character/duration hint
     ("≈ 45 seconds of narration").
   - Optional row of chips, each defaulting to **Auto**: *Look* (opens a visual style picker with Studio thumbnails),
     *Voice* (auto / pick / upload my own voice-over), *Format* (16:9 · 9:16 · 1:1), *Approvals* (Guided · Autopilot).
   - "Add references" drop zone (images, video, logo). "Anything else?" expands a one-line instruction field.
   - One primary button: **Start production**. Below: recent productions as a quiet list (thumbnail, title, status).
2. **Production** (the main screen, inspired by the reference: Script → Director → Production → Video, read left to
   right on wide screens, stacked on narrow ones):
   - **Brief** (left, compact): script excerpt, chosen options, *Edit instructions*.
   - **Director** (centre top): the Director mark and a status line in plain words ("Planning 6 scenes"); the current
     activity sentence (live); a **Creative direction** card once chosen (look thumbnail, tone, voice, duration,
     "why" in one line); a short plan summary; "Important decisions" (2–4 latest, expandable).
   - **Production** (centre): a vertical list of stages (≤ 8) with clear state icon + label (Not started, Queued, Running,
     Done, Needs review, Waiting for you, Failed), elapsed time, and real progress where it exists. Clicking a stage opens
     its drawer: what and why, outputs (audio player, images, Studio frames), errors in plain words, and the actions that
     apply (Retry, Regenerate, Replace, Edit, Approve).
   - **Your video** (right): latest Studio-rendered frame or contact sheet while building; **Open in SYRA Studio**;
     at the preview gate: "Have a look in SYRA Studio, then come back" with **Looks good — render** / **Change
     something**; when finished: the player, Download, Show in folder, Continue editing in SYRA Studio.
   - **Waiting for you** banner pinned at the top whenever an approval is open, with the choice inline.
   - Header controls: Pause/Resume, Cancel (with confirm), and *Details* (progressive disclosure: task list, Director
     activity history, costs, technical log).
3. **Settings** (one page, rarely visited): keys (stored in Credential Manager), provider order, spend limit, default
   approvals, folders, Studio path, Skill Center list (enable/disable, version, description).

### 10.2 Design direction

- Light, airy, warm-neutral background; one accent (indigo-violet, as in the reference) used for "now" and primary
  actions; green only for done, amber for waiting, red for failure. No node graphs, no tables on the main screen.
- Typography: a humanist sans for Latin and a matching Arabic face (e.g. IBM Plex Sans Arabic + Inter); generous
  spacing; one clear headline per zone.
- Motion: the Director mark breathes softly while thinking; stage transitions fade/slide ≤ 200 ms; respects
  `prefers-reduced-motion`. No fake progress, no timers.
- Accessibility: every state has text, not colour alone; keyboard reachable drawers; live region for activity lines.
- Errors are sentences with a next step ("SYRA Studio isn't open. **Open it** and the production will continue.").

### 10.3 Frontend architecture

React + Vite + TypeScript. One store per production fed **only** by the event stream (snapshot + events → the same
reducer as the server's, from `shared/`). The Phase 2 prototype uses a **development-only mock event source** that
replays a recorded/realistic event script through that same reducer, so swapping to the real SSE needs no redesign.

## 11. Security & reliability

| Concern | Measure |
|---|---|
| API keys | Windows Credential Manager (`CreativeOS`-style `credman:` refs, code lifted from Creative OS `secrets.mjs`) or env; never in files, never sent to the UI; redacted from logs |
| Studio token | Read at runtime from Studio's file; never stored or logged |
| Local server | Binds `127.0.0.1`; Host/Origin checks; session cookie; no CORS |
| Tool execution | Director has no shell/file tools; every tool input validated (zod, strict schemas); Studio enforces its own path rules on writes |
| Files & uploads | Uploads: type/size allow-list, stored under the production folder with generated names; file serving by asset id only, resolved path must stay inside the production folder |
| Paths to Studio | Only absolute paths inside the production/project folders; no UNC |
| Cancellation | AbortController per task; cancel ends the Studio task (`end_task`) and stops provider calls. Studio jobs (render, transcription) **cannot be cancelled over MCP**: a cancelled production stops waiting for them and tells the person they can stop the render in Studio's Jobs panel |
| Studio restarts | Studio job ids live in memory only: after a Studio restart a `job_status` "unknown id" marks the task stale and it is re-run (transcription is cheap; a render restarts) |
| Concurrency | One running production at a time in v1 (Studio renders are serialized anyway); a second one queues |
| Failures | Studio down → pause with reason; provider down → next provider or failed task; MCP reconnect with backoff |
| Timeouts & retries | Per-call timeouts; provider retries ≤ 2; Studio edits never auto-retried; Director tasks ≤ 2 attempts, then `needs_review` |
| Spend | Per-production limit; approval before crossing it; costs shown in Details |
| Crash recovery | On start, tasks found `running` resume: director tasks continue from their transcript (an unanswered tool call is reported to the Director as "outcome unknown — re-check with get_project"); capability tasks re-run if no asset was registered |

## 12. Staged implementation plan

| Phase | Deliverable | Done when |
|---|---|---|
| **1 · Definition** (this doc) | Architecture, contracts, decisions | Owner approves §13 |
| **2 · UI prototype** | `product/web` + `product/shared`; Start, Production, Settings screens; mock event source replaying a realistic Egyptian Arabic explainer run (incl. an approval, a failure + retry, a user take-over, the preview gate, the final video) | Every state in §10 visible and usable; responsive; same reducer the server will use; owner signs off on the look |
| **3 · Backend foundation** | `product/server`: store + events + SSE, engine with plan validation, Studio client (live-tested against the running Studio: `get_app_info`, create a test project, import a file, write a 3-second composition, `render_frame`, `render`, `job_status`), skills catalog, capability registry with Fish voice (live-tested with a 1-sentence Arabic sample), Director loop running `analyze_script` and `creative_direction` for real | Integration tests pass against real Studio; UI switched from mock to SSE |
| **4 · First real production** | Egyptian Arabic explainer, 30–60 s: analysis → direction → plan → skills → voice → transcription → scenes built in Studio → person previews in Studio → QC → render → video in the UI | One real script produces a watchable video end-to-end without manual file work; restart mid-production resumes; a regenerate re-runs only its subgraph; measured cost and time recorded |
| **5 · Expand** | More video types and skills, image/video generation, music, better QA, asset library, templates, approval settings, production library | Driven by Phase 4 findings |

## 13. Decisions (approved 2026-11-27: the recommendation column is the decision)

| # | Decision | Recommendation | Alternatives |
|---|---|---|---|
| D1 | **How the Director runs and is paid for** | App-owned loop on the Anthropic Messages API with an **API key** (`claude-opus-5-5`); cost per production is measured in Phase 3/4 and shown per production | (a) Spawn the user's own `claude` CLI on their subscription (Creative OS ADR-015; terms for this use were never confirmed); (b) Claude Agent SDK (brings built-in shell/file tools we would have to lock down); (c) Anthropic Managed Agents (hosted loop; cannot reach Studio on localhost without tunnelling every tool back) |
| D2 | **Voice for Egyptian Arabic** | Fish Audio first (account and adapter exist), Gemini TTS second; **also accept the owner's own recorded voice-over** as an input (several existing skills insist on real narration) | Gemini first; own voice only |
| D3 | **Images in the first milestone** | None required: the explainer is designed as HyperFrames motion graphics in a library look; image generation added in Phase 5 (Gemini image API) | Gemini image API now; Google Flow through Chrome automation (fragile, uses Flow credits) |
| D4 | **App shell** | Local web app served by the Flow Server, opened in the browser; an Electron wrapper later only if needed | Electron from day one |
| D5 | **Studio change requests** (we change nothing without approval) | Ask the Studio owner for: `create_project` taking style ids and clearing the stale style tray; MCP progress notifications for jobs (optional). Install the ready 0.5.0-beta.4 update (headless projects) | Work around: warn when the tray has stale picks; poll `job_status` server-side |
| D6 | **Default approvals** | *Guided*: one direction check (look + voice sample) and the preview-before-render gate; everything else autonomous | Autopilot by default; more gates |
| D7 | **Where productions live** | `C:\SYRA\Productions\<id>` next to Studio's `C:\SYRA\Projects` | Inside the user's Documents; inside `product/` (no) |
| D8 | **Creative OS** | Freeze it as a reference; lift the five small modules listed in the audit; keep its `creative-os` MCP registration for the owner's Claude Code but our product talks to Studio directly | Continue it; delete it |
| D9 | **Stack** | TypeScript everywhere (Node 24, React 19, Vite), npm workspaces in `product/` | Python backend (no: Studio, MCP SDK and Creative OS are all Node) |

### Main risks (and the answer to each)

| Risk | Impact | Mitigation |
|---|---|---|
| Scene quality depends on the Director writing good HyperFrames code | The video looks generic or breaks lint | `hyperframes-motion-design` skill distilled from Studio's own contract and building blocks; per-scene `render_frame` review; lint after every group; style DESIGN.md as reference |
| Egyptian Arabic voice quality from TTS | Unnatural narration ruins the video | Voice sample approved in the direction check; own voice-over accepted as input; second provider |
| Studio contract `"0"` changes | Calls break after a Studio update | Tool-name check on connect; Studio module integration tests run against the installed Studio |
| Studio lock left on after a crash | Person locked out of their project | `end_task` in `finally`; on server start, any production left mid-Studio-task tells the person to press "Take over" if Studio still shows the lock |
| Cost of the Director per production | Unexpected spend | Measured in Phase 3/4, shown per production, spend limit |
| Arabic text and RTL in compositions | Broken shaping, wrong fonts | Arabic fonts via `add_font`; RTL rules in the motion-design skill; frame review |
| Studio renders are slow/serialized; 4K memory | Long waits, failures | 1080p presets; real progress from `job_status`; one production renders at a time |

## 14. Proposed folder structure

```
E:\Syra Creative Flow\
  docs\
    product-vision.md          the brief
    00-audit.md                Phase 0 audit
    01-architecture.md         this document
    decisions\                 short ADRs only when a decision is non-obvious (target: few)
  references\                  read-only copies of SYRA-Studio, SYRA-Styles, OpenMontage (never modified)
  product\
    package.json               npm workspaces: shared, server, web
    shared\src\                contracts: production.ts, task.ts, events.ts, api.ts, reducer.ts
    server\src\
      main.ts
      api\                     routes.ts, sse.ts, security.ts, files.ts
      store\                   productionStore.ts, eventLog.ts, atomic.ts
      engine\                  engine.ts, plan.ts (validation), taskKinds.ts, invalidate.ts
      director\                director.ts, loop.ts, tools.ts, prompts\charter.md, transcripts.ts
      skills\                  catalog.ts, frontmatter.ts
      capabilities\            registry.ts, voice\fish.ts, voice\gemini.ts, image\gemini.ts (later)
      studio\                  mcpClient.ts, connection.ts, session.ts (lock guard), tools.ts (curated), launcher.ts
      config\                  settings.ts, secrets.ts, paths.ts
    server\test\               unit + live integration tests (Studio, providers) behind flags
    web\src\
      app\  screens\Start  screens\Production  screens\Settings
      components\              DirectorPanel, StageList, StageDrawer, VideoPanel, ApprovalBanner, Composer…
      state\                   productionStore.ts (uses shared reducer), sse.ts
      mock\                    dev-only event scripts (never shipped as real progress)
    skills\                    the Skill Center content: <id>\SKILL.md (+ references\)
```
