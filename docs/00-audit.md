# SYRA Creative Flow — Phase 0 Repository Audit

Date: 2026-11-27. Read-only: no source in any repository was modified. The three zip archives in the workspace root
were extracted to `references\` (`SYRA-Studio`, `OpenMontage`, `SYRA-Styles`) so they can be read; Creative OS was read
in place at `E:\CREATIVE-OS\creative-os`. The architecture that follows from this audit is `docs/01-architecture.md`.

What was verified, and how:

| Claim | How it was checked |
|---|---|
| SYRA Studio exposes **91** MCP tools | Counted in source (84 core in `TOOL_NAMES` + 4 style + 3 rough-cut), in the installed `app.asar`, **and live**: the running app's `get_app_info` lists exactly 91 (SYRA Studio 0.5.0-beta.3, HyperFrames 0.8.150, contract version `"0"`) |
| The repo snapshot matches what is installed | Installed `app.asar` (16 Nov) has the same tool names as the source zip (16 Nov); a 0.5.0-beta.4 update is downloaded and waiting (adds windowless projects) |
| Creative OS never completed a real production | Its own `IMPLEMENTATION_STATUS.md`, phase reports and live database (4 runs, 1 job, 3 assets; the one app-driven run is stuck before render) |
| Everything else | Read from code with file references (kept in the subagent notes; key ones cited below) |

---

## 1. Repository audit (concise)

| Repository | What it is | State | Role in the new product |
|---|---|---|---|
| **SYRA Studio** (`references\SYRA-Studio`) | Windows Electron video editor on vendored HyperFrames Studio; pnpm monorepo: `apps/desktop`, `packages/{gateway, jobs, mcp-server, rough-cut, runtime, theme}`, `python/syra_media`, `library/` (11 bundled styles) | Mature, installed, in daily use; contract version still `"0"` (may change) | **The production environment.** Reused as-is through its MCP server |
| **SYRA-Styles** (`references\SYRA-Styles`) | The style feed Studio syncs from GitHub: `index.json` (sha256 per file) + **68 styles**, each `DESIGN.md` (info card frontmatter: id, kind, family, tags, Arabic search words, look, suits) + `preview.mp4`, `sample.mp4`, `thumbnail.jpg`, `source/index.html` | Active; 7 styles held for licence checks | **Look references** for the Director via Studio's `list_styles`/`get_style` (never read directly) |
| **Creative OS** (`E:\CREATIVE-OS\creative-os`; `creative-os-studio` is a git worktree of the same commit) | Node 24, zero-dependency "agentic production platform" beside Studio: MCP gateway proxying Studio + 24 `cos_*` tools, 15-stage Director state machine, workflow engine, policy tiers, SQLite (36 tables), Control Center Electron app | ~15.8k lines src + 7.1k app + 81 docs + 17 ADRs; phases "accepted"; **no real production ever rendered** | **Knowledge and a few small modules** to lift; architecture not continued |
| **OpenMontage** (`references\OpenMontage`) | Open-source, agent-first video framework: Python tools + YAML pipelines + markdown skills, driven by an outside coding agent; renders with Remotion/HyperFrames/FFmpeg | Large (2.6k files, 13 pipelines, ~60 provider tools) | **Ideas only** (§4) |

### Duplicate functionality found

- Creative OS's gateway re-exposes all 91 Studio tools under a second MCP server (`creative-os`), both registered in the
  owner's Claude Code. Two doors into the same Studio; the new product uses Studio directly.
- Creative OS (workflow engine, QA ladder, policy, Director machine, Control Center) and OpenMontage (pipelines,
  checkpoints, Backlot board) each reimplement orchestration and observability; SYRA Studio already owns history,
  undo, snapshots, lint, jobs and preview.
- Style knowledge exists three times: Studio `library/styles` (11), SYRA-Styles (68), Creative OS reference index (68,
  from Studio's cache). The single source for the product is Studio's style tools.

### Technical limitations and integration risks (headline)

1. Studio must be running (MCP server lives in the Electron main process; it stops when the last window closes).
2. Studio's agent lock never auto-releases; a client that forgets `end_task` locks the person out until "Take over".
3. Studio jobs (render, transcription) are in-memory: no MCP cancel, no survival across a Studio restart, poll-only.
4. No generation tools in Studio by design (PLAN.md D9/D17: the app never calls AI APIs) — voice/image must come from us.
5. `create_project` cannot take a style or folder; it silently consumes any stale style "tray" picks.
6. Contract version `"0"`: tool shapes may change; we must check names at connect time.
7. Heavy projects: first open ≈40 s, first write ≈9–28 s; 4K renders can run out of memory on 16 GB machines.
8. Arabic: fonts must be added with `add_font` (no CDN fonts); transcription uses local faster-whisper (large-v2 by default).

---

## 2. Verified SYRA Studio MCP tool inventory

**Transport:** Streamable HTTP only, `http://127.0.0.1:3820/mcp` (moves to 3821–3830 if busy and records it in
settings), stateless server per request, `Authorization: Bearer <token>` from `%APPDATA%\SYRA Studio\mcp-token`,
Host must be `127.0.0.1`/`localhost`, any `Origin` header → 403, 4 MB body limit. No stdio, no MCP resources, no prompts,
no progress notifications; server `instructions` are sent on connect.

**Execution model:** tool → Electron main (`agent.ts`) → the project's Studio-server utility process → gateway
command → upstream Studio file/GSAP routes inside an "agent window" → journal entry in `.syra/history/journal.jsonl`
(per-file before/after hashes) → live reload in the window. Edits are serialized per project, reads run in parallel.
`begin_task` locks the person out of editing (they can still watch/play/select) and groups everything into one history
block; "Take over" makes later edits answer `{"status":"interrupted_by_user"}` (a normal result, not an error).

**Errors:** `isError: true` + text (refusals pass through; others prefixed "SYRA Studio could not do that:"); no error
codes. Machine-readable statuses only in successful results: `interrupted_by_user`, `refused_lint_errors`, `running`,
`ready`. No project open → "No project is open in SYRA Studio…".

Legend: **S** synchronous · **J** starts a job (poll `job_status`) · **U** one undoable step · `*` required.
Every project tool also takes optional `projectId` (folder name or path); without it, the last-focused window is used.

| Group | Tools | Notes |
|---|---|---|
| Session / project (7) | `get_app_info`, `list_open_projects`, `get_project`, `create_project`(title\*, format\* vertical/landscape/square, fps 24/25/30), `open_project`(path\*), `list_compositions`, `create_composition`(name\*) U | `create_project` always uses the Settings projects folder, refuses existing names, ignores `designSystemId`, root starts at 10 s |
| Timeline (25) | `apply_command`, `add_clip`(src\*, start\*), `move_clip`, `trim_clip`, `split`, `delete`, `add_marker`, `move_marker`, `delete_marker`, `ripple_trim`, `ripple_delete`, `roll_edit`, `slip_clip`, `slide_clip`, `rate_stretch`, `set_clip_speed`, `extend_edit`, `nudge`, `layer_order`, `set_track`, `insert_clip`, `overwrite_clip`, `lift`, `extract`, `edit_bin` — all S·U | Frame-snapped; clips carry their GSAP tweens |
| Files / code (5) | `write_file`(path\*, content\*, label\*), `delete_file`, `rename_file`, `add_font`, `set_control` — S·U | `write_file` adds ids, lints, checks control rules; refuses media, fonts, `project.json`, `.syra`, `renders/`, absolute or `..` paths |
| Task / history (6) | `begin_task`, `end_task`, `begin_group`, `end_group` (returns lint), `undo_group`, `snapshot` | Snapshot before risky edits; 10 newest automatic versions kept, named ones never pruned |
| Seeing / QA (5) | `get_selection`, `seek`, `render_frame`(time\*) → JPEG ≤1536 px, `contact_sheet`(1–10 times) → one image, `lint` (strict; `blocksRender`) | Stills only; motion check = draft `render` with `range` |
| Studio element tools, bridged (12) | `studio_look`, `studio_inspect`, `studio_select`, `studio_seek`, `studio_frame` (read); `studio_set_style`, `studio_set_text`, `studio_transform`, `studio_add_animation`, `studio_update_animation`, `studio_add_keyframe`, `studio_delete_animation` (S·U) | Run in the window via WebMCP; can't edit tweens written through helper functions |
| Media (2) | `import_media`(paths\* 1–50 absolute) U + background proxy/thumbnail/waveform jobs, `list_media` | The only way to bring generated audio/images in |
| Render / jobs (3) | `render`(preset\* draft/standard/high, exportAs project/vertical/landscape/landscape-4k/square/transparent-mov/audio-wav, range, clip) **J**, `export_premiere` **J**, `job_status`(id\*) | Render lints strictly first (`refused_lint_errors`); output in `<project>\renders\`; renders serialized across projects; job ids in memory |
| Speech / captions (6) | `transcribe`(mediaId\*) **J** (Arabic/English, local), `get_transcript` (word ids), `cut_words` U, `add_captions` U, `import_captions` U, `export_captions` | Word ids are the anchor for timing scenes to narration |
| Audio (7) | `get_mix` (LUFS/true-peak with `measure`), `set_clip_audio` U, `set_track_audio` U, `duck_music` U, `clean_audio` (J if >25 s) U, `list_sounds`, `add_sound` U | Loudness normalized on export |
| Effects (6) | `list_effects`, `apply_effect`, `set_effect`, `remove_effect` (11 types, keyframes), `apply_transition`, `remove_transition` (7 types) — U | |
| Styles (4, no project needed) | `list_styles`(query, kind, family), `get_style`(id\*) → DESIGN.md + local sample/source paths, `show_styles`(1–6 with why), `get_style_picks` | "A reference, not a template"; precedence: person > skill brand rules > style |
| Rough cut (3, setting, on by default) | `get_rough_cut_analysis` **J**, `propose_rough_cut`, `get_rough_cut_status` | The person applies proposals in the Rough cut panel |

**Total: 91** (88 with rough cut off). Docs drift found: `docs/commands.md` omits the 4 style tools;
`docs/agent-contract.md` covers only the 84 core tools; `studio_set_style`'s description contradicts itself on undo steps.

**Other ways in:** `SYRA Studio.exe "<folder>"` opens a project (single-instance hand-over to a running app); no
`syra://` protocol handler; external edits to project files are picked up as "external change" journal entries
(works, but not grouped as an agent task — avoid).

---

## 3. Studio production lifecycle (as it exists today)

```
create_project ──► import_media ──► write_file / create_composition ──► add_clip / timeline tools ──► (transcribe → captions / word-timed cuts)
   C:\SYRA\Projects\<title>   media\ + proxies   compositions\*.html (HTML+GSAP)     frame-snapped, undoable
        │
        ├─► see:   render_frame / contact_sheet (headless Chrome stills) · person previews live in the Studio window
        ├─► check: lint (worker thread, strict mode gates render) · get_mix loudness
        ├─► mix:   get_mix · set_*_audio · duck_music · clean_audio · add_sound
        └─► render(preset) ─► job queue (one render at a time, utility process, bundled Chrome + FFmpeg,
                              resumable segments, loudness normalization) ─► <project>\renders\<file>.mp4
```

Project on disk: `index.html` (root `#stage` with `data-width/height/fps/duration`, GSAP timeline), `project.json`
(schema, HyperFrames version, format, markers, bins), `compositions\`, `media\`, `derived\`, `renders\`, `vendor\gsap`,
and `.syra\` (open lock, history journal + object store, snapshots, activity feed, `look\` styles taken at creation,
ffprobe cache). Formats are 1080p vertical/landscape/square at 24/25/30 fps. All runtime binaries (FFmpeg, headless
Chrome, Python media worker with faster-whisper) are bundled.

---

## 4. OpenMontage — concepts worth adopting, concepts to avoid

| Adopt (in a light form) | How we use it |
|---|---|
| **Capability ≠ provider** in tool contracts (`tools/base_tool.py`: capability, provider, input/output schema, `ToolResult{success, data, artifacts, error, cost_usd, duration, seed, model}`) | Our Tool Center result shape (§6 of the architecture) |
| **Selectors** that rank providers per capability with a dry "rank/explain" mode | A short ordered preference list filtered by availability; the choice is recorded as a decision |
| **Cost discipline**: log real cost on every result, approval threshold per action, "first use of a paid tool asks" | Per-production spend limit + cost events |
| **Skills referenced by the stage/tool that needs them**, never loaded globally | Skill ids attached to plan tasks; Director sees only the index |
| **Craft knowledge split**: craft notes vs per-model prompting notes vs style tokens | Skill categories; styles stay in Studio |
| **Per-stage `review_focus` and `success_criteria`** | Acceptance checks on each task card; critic prompts |
| **Checkpoint status `awaiting_human` + append-only history** | Task status `waiting_for_approval`; `events.jsonl` |
| **Asset manifest** (id, type, path, source tool, scene, prompt, seed, model, provider, cost, licence) + **input-hash idempotency key** | Our Asset record; no needless regeneration |
| **Critique rule** (every finding accurate, complete, constructive, with a concrete fix; ≤ 2 revise rounds) and a **final-review checklist** (technical probe, visual spot-check, audio, promise kept, subtitles) | `quality-control` skill + review task using Studio's lint, frames, mix |
| **"Delivery promise"** guard (a motion-led promise can't quietly degrade to stills) | A direction field the review checks against |
| **`events.jsonl` written by a wrapper around every tool call, never blocking** | Our event log |
| **"Announce before a paid call; ask before a major change"** | `director.activity` + approvals |

Avoid: 13 fixed pipelines with ~10 director skills each and 700-line always-read guides; weighted 7-factor provider
scoring across ~60 providers; reserve/reconcile budget accounting; its own render-runtime selection and composition
stack (Studio renders); the Backlot observability app; ~20 artifact schemas and strict schema-gated checkpoints; the
three-layer skill indirection duplicated across `.agents/` and `.claude/`; 3D/Blender/ComfyUI families.

Provider landscape it documents (useful later): TTS — ElevenLabs, Google Cloud TTS (explicit Arabic), Gemini TTS, Azure
(multilingual), Fish Audio (80+ languages), OpenAI, Cartesia, Piper; images — Imagen/Gemini, Flux, Ideogram, Recraft,
OpenAI, stock (Pexels/Pixabay); video — Veo, Kling, Runway, Seedance, Wan, LTX…; music — Suno, Lyria.

---

## 5. Creative OS assessment

**What it is:** an MCP gateway in front of Studio plus orchestration machinery: policy tiers 0–4 with tickets and a
browser approval page, a workflow engine with YAML-subset DSL and graph editor, a deterministic 15-stage Director
(brief → narrative → audience → concepts → selection → look → metaphors → composition → storyboard → motion →
continuity → sync → handoff → review → revision) whose creative reasoning is done by an *outside* Claude Code session or
a spawned `claude -p`, a QA ladder, SQLite (36 tables), and a 16-page Control Center.

**Reality:** 167 tests pass against fake Studio/Flow/voice/claude. Three "e2e" renders used scripted creative steps
and Windows System.Speech voice. The one real app-driven production waits forever before render. Gemini TTS never
called for real; Google Flow paid generation never run; one skill ever registered.

**Reuse (lift nearly as-is, rewritten into TypeScript where small):**

| Asset | Path (in `E:\CREATIVE-OS\creative-os`) | Use |
|---|---|---|
| Dependency-free MCP HTTP client + Studio adapter (port scan 3820–3830, token, contract check, tool cache, no blind edit retries, reconnect epoch) | `src/lib/mcp-http-client.mjs`, `src/gateway/adapters/studio.mjs` | Reference for `server/studio` (we'll use the official MCP SDK client) |
| Effect classification of all 91 Studio tools | `src/data/studio-overlay.json` | Seeds the curated tool list (read/edit/job) |
| Studio answer-shape gotchas (`lint.errors` is a count → `findings`; loudness at `loudness.mix.{lufs,truePeak}`; partial render `range:{start,end}`; final file at `render.job.file.path`) | `HANDOFF.md` §5 | Studio module tests |
| Fish Audio + Gemini TTS adapters (tag validation, cost estimate, official/own-voices-only rule, WAV handling) | `src/voice/{fish,gemini,http,wav,service}.mjs` | Tool Center voice providers |
| Secrets via `env:` / `credman:` refs (Windows Credential Manager), redactor, allowed-roots check, atomic writes | `src/providers/secrets.mjs`, `src/lib/redact.mjs`, `src/policy/engine.mjs#insideRoots`, `src/lib/atomic.mjs` | `server/config`, `server/store` |
| Scene contract v2 (scenes anchored to word ids, keyframes, acceptance checks, build ticket) | `schemas/scene-contract.v2.json` | Output schema of `plan_scenes` (simplified) |
| Director stage questions, rubric, artifact shapes | `director/protocols/stages.v1.yaml`, `rubric.v1.yaml`, `director/schemas/artifacts.v1.json` | Distilled into the Director charter and skills — as prompt content, not a state machine |
| Temporal + audio QA checks (word-anchor overlaps, LUFS / true peak) | `src/qa/ladder.mjs`, `metrics.mjs` | `review` task checks |

**Do not carry forward:** the gateway middle layer and `cos_discover`/`cos_invoke` indirection (it existed to save
Claude Code context); policy tiers, tickets, budget grants and the browser approval page; the 15-stage machine with
gates/oracle/governor/modes/depths; the workflow DSL, graph compiler and visual editor; the skills lifecycle (V1–V8,
quarantine, pins); owner ops pages (backup wizard, doctor, PIN mode, 45-service management core); the 36-table schema;
ADR-per-choice process (17 ADRs and 81 docs before one real render).

**Assumptions that conflict with the new vision:** Claude Code is an external agent and Creative OS a tool server
(the new product owns its Director); a gateway sits between Claude and Studio; reuse of personal Claude subscriptions
(never confirmed — ADR-015 open); approvals and questions out-of-band in a browser page and chat (the new product keeps
them in its own UI); the final render guarded behind a QA ladder that adds friction; context-economy design tuned to
Claude Code limits.

**Secrets today:** Fish key in Windows Credential Manager (`CreativeOS/fish-audio`), Gemini same pattern; Studio token
read at runtime; Google Flow uses the logged-in browser; no Claude key (uses the person's `claude` login).

---

## 6. Capability map — what already exists

✔ exists and is reused · ◐ partial · ✗ gap (filled by the Tool Center or deferred)

| Category | Capability | Where it exists today | First milestone? |
|---|---|---|---|
| Audio | Voice generation | ✗ in Studio (by design). Creative OS adapters for **Fish Audio** + **Gemini TTS**; owner has a Fish account | **Yes** — Tool Center `voice.generate` |
| | Voice cloning | Fish Audio (account's own voices) | Later |
| | Speech recognition | ✔ Studio `transcribe` / `get_transcript` (local faster-whisper, Arabic) | **Yes** — word timing |
| | Sound effects | ✔ Studio sound library `list_sounds`/`add_sound`; generation ✗ | Library only |
| | Music | ✗ (Studio sound library may have beds) | Later |
| | Enhancement / mixing | ✔ `clean_audio`, `get_mix`, `set_*_audio`, `duck_music`, export loudness | **Yes** |
| Visual | Image generation / editing | ✗ in Studio; Google Flow MCP (Chrome automation, credits) on the owner's machine | Decision D3 (recommend: later) |
| | Reference analysis | Claude vision (the Director) | **Yes** |
| | Enhancement / background removal / asset search | ✗ | Later |
| | Look / style | ✔ Studio style library (68 looks) | **Yes** |
| Video | Generation / image-to-video | ✗ (Google Flow MCP exists outside) | Later |
| | Animation / motion graphics | ✔ HyperFrames compositions via `write_file` + `studio_*` animation tools | **Yes** — the core of the explainer |
| | Analysis / scene inspection | ✔ `get_project`, `studio_inspect`, `render_frame`, `contact_sheet` + Claude vision | **Yes** |
| | Editing | ✔ 25 timeline tools, effects, transitions | **Yes** (subset) |
| Studio | Project, scenes, timeline, assets, composition, preview, QA, render, export | ✔ all 91 tools | **Yes** |

Conclusion: for a short Egyptian Arabic explainer, **the only missing capability is voice generation** (plus optional
images). Everything else already exists in SYRA Studio and is reused, not rebuilt.
