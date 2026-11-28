# SYRA Creative Production Platform — Product Vision

Source: the owner's directive of 2026-11-27 (kept here so every session starts from the same brief).
The audit and architecture that answer it are in `docs/00-audit.md` and `docs/01-architecture.md`.

## What we are building

A NEW product, inspired by the engineering ideas of OpenMontage, built on our own principles and the existing SYRA
ecosystem. It is **not** an OpenMontage fork, **not** a rebrand, **not** a rewrite of SYRA Studio, and **not** another
complicated AI agent framework.

> A user submits a script, and an intelligent AI Director handles the creative planning and production using our
> Skills and unified tool ecosystem. The user experiences a beautiful, extremely simple interface. The complex
> orchestration happens in the backend. The video is actually composed and previewed in SYRA Studio. The final result
> is a high-quality video.

## Existing projects (inspect before building)

- **SYRA Studio** — our Electron, HyperFrames-based editor with its own MCP server (~91 tools). It is the production
  environment: scenes, timeline, composition, preview, render, undo, snapshots, task locking, render queue, QA/lint,
  frame capture, styles. Never rebuild its editor, composition engine, timeline, preview or rendering. Integrate through
  its MCP interface or a thin integration layer. Scenes are created **in Studio**, where the user previews before render.
- **SYRA Studio MCP server** — treat as a valuable production capability; verify the real implementation, do not trust docs.
- **OpenMontage** — study for ideas (tool registries, contracts, skills, pipelines, checkpointing, state, QA, artifacts,
  providers, cost, observability, review, approval gates). Do not migrate or copy its complexity.
- **Creative OS** — our previous attempt. Decide what is reusable, what is too complicated, what to keep as knowledge,
  and what not to carry forward. Do not continue its architecture by default.

## Non-negotiable principles

1. **Simplicity for the user.** The user never needs to understand MCP, registries, providers, orchestration,
   pipelines, skills, API keys, queues. The UI answers: what is happening, what is done, what is next, is something
   waiting for me, can I preview, can I change something, is the video ready. Progressive disclosure for details.
2. **One AI Director** (Claude). It understands the script, chooses direction and style, plans scenes, picks skills and
   tools, sets dependencies, executes, reviews, retries or revises, and prepares assembly and final review. No
   multi-agent system without a proven need.
3. **Unified tool access.** Reuse the Studio MCP server; add a thin layer or a few new tools only where real gaps exist.
   Capability categories (audio, visual, video, studio) are mapped to existing tools first.
4. **Skill Center.** Modular expertise packages (Creative Director, Cinematography, Storyboarding, Script Analysis,
   Documentary, Explainer, Advertising, Motion Graphics, Animation, Editing, Sound Design, Music, Voice Direction, Visual
   and Character Consistency, QC, Storytelling, Egyptian Arabic Content, Whiteboard Animation…). Discovery, metadata,
   versioning, enable/disable, validation, tool associations. Load only relevant skills. Adding a skill never changes the
   core app. No marketplace yet.
5. **Tool Center.** Separate capability, tool, provider, model, configuration, availability, cost, status, result. The
   Director asks for a capability ("calm Egyptian Arabic documentary narration"); the backend picks the provider.
6. **Dynamic planning.** No universal hardcoded pipeline. The Director builds a task graph per production; parallel where
   safe; invalid execution prevented.
7. **Persistent production Job.** ID, input, script, assets, preferences, direction, plan, tasks, dependencies, states,
   logs, assets, decisions, approvals, errors, retries, cost, output, Studio project reference. Survives restarts; no
   needless regeneration; failures re-plan only the affected subgraph. No big orchestration framework.
8. **Real events, live progress.** A consistent event contract (production.created, director.started, plan.created,
   skill.loaded, task.*, asset.created, studio.*, approval.required, quality_check.*, render.*, production.completed).
   SSE or WebSocket, whichever is simpler; reconnect and recover state; no fake timers, no heavy polling.
9. **Interface.** Script Input → AI Director → Production Workflow → Final Video. Clean script input with smart defaults;
   a Director panel with status, activity, direction, plan, decisions; real stages with clear states (not started,
   queued, running, completed, failed, needs review, waiting for approval) and drill-down details; final output with
   preview, download, export, Open in SYRA Studio, continue editing.
10. **Studio integration is critical.** No second editor, timeline or composition engine; do not replace HyperFrames.
    Easy path to open the production in Studio, inspect, preview, adjust, return, render. Preserve the project format.
11. **User control.** Autonomous by default; meaningful, configurable approval gates only. Always: pause, resume, cancel,
    review, replace an asset, regenerate a scene, change instructions, open in Studio, edit manually.
12. **Design.** Premium creative product. Avoid admin dashboards, tables, card clutter, dense logs, node graphs, jargon,
    fake progress, excess animation. Prefer hierarchy, calm layouts, typography, spacing, progressive disclosure, good
    empty and error states, responsive and accessible.
13. **Backend complexity is fine; frontend stays simple** behind a stable application API. Every module solves a real
    requirement.
14. **Security & reliability.** Secrets never in the frontend; no unrestricted shell from user-facing tools; path
    validation; cancellation; concurrency; MCP/provider/Studio failure states; timeouts; retry limits; argument
    validation; respect Studio task locking.

## Development phases

- **Phase 0 — Repository audit** (no source changes).
- **Phase 1 — Product and architecture definition** (modules, contracts, job/task/event model, API, persistence).
- **Phase 2 — UI prototype** with realistic mock data that is later replaced by real data without redesign.
- **Phase 3 — Backend foundation** (API, jobs, persistence, events, Director, skills, tools, MCP, Studio).
- **Phase 4 — First real end-to-end production:** a short **Egyptian Arabic explainer**: script → analysis → direction
  → plan → skills → voice → visuals → scene plan → scenes built in SYRA Studio → user previews in Studio → QC → final
  render → final video shown in the product.
- **Phase 5 — Expand** (styles, skills, providers, QA, assets, templates, approvals, library, settings).

## Implementation rules

Inspect before coding. Reuse. No needless rewrites. No duplicated SYRA functionality. Independent from legacy Creative OS
decisions. Never modify the original OpenMontage repo. Never break SYRA Studio. No unrequested changes to production
tools. Minimal architecture, clear types and contracts, incremental, every integration tested, UI always functional.
Never simulate production success; never claim an integration works until tested. Document configuration, startup,
decisions and limitations. Explain destructive changes first and preserve the original source.
