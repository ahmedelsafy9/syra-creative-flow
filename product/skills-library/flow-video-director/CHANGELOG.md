# Changelog

## 2.0.0 (2026-11-15)

Built against Flow as it was on 2026-11-15 and the `google-flow-mcp-fvd` 0.4.0-fvd.1 server.

### Skill

**Structure**
- Split into three modules: Director (plan), Operator (Flow), Post-production (check and assemble).
- `SKILL.md` rewritten. It now starts every production with `flow_capabilities` and plans from what Flow reports instead of from fixed assumptions.
- Supervised mode now relies on the server's approval tokens: one dry run, one approval, one generation.
- Added MANUAL_SCENE_EXTENSION: the user makes the clicks, Claude prepares the prompt and verifies the result.
- Added fixed status words (Implemented, Tested successfully, Partially tested, Not supported, Requires manual action) and QA verdicts (PASS, NEEDS REVIEW, FAIL).

**References** (replacing `flow-mcp-workflow.md`, `prompt-templates.md`, `continuity-and-qa.md`)
- `flow-mcp-tools.md`: the tools as they are now, argument by argument, with error handling.
- `omni-1.2-workflow.md`: what Google states, what Flow showed, what the server does, kept apart; observed costs; how to break down a recording.
- `audio-and-lipsync.md`: Flow has no input for the user's audio file; the three routes and what each really delivers.
- `character-consistency.md`, `scene-continuity.md`, `prompt-engineering.md`, `quality-assurance.md`.

**Scripts**
- `analyze_audio.py`: now also finds pauses and proposes cut points (was metadata only).
- `plan_clips.py` (new): compares clip breakdowns for any model's length limits and recommends one; cuts only in pauses.
- `inspect_video.py` (new): container, picture, frame rate, duration, audio.
- `extract_frames.py`: any number of sample frames; more reliable last frame.
- `compare_frames.py`: adds structure correlation, brightness shift, region crop and a plain-language reading.
- `qa_report.py` (new): per-clip report with measured checks filled in and visual checks left for review.
- `assemble_video.ps1` (new): trims, joins, lays the original audio over the picture, verifies durations.

**Templates**: `omni-1.2-presenter-clip.txt`, `extension-continuation.txt`, `approval-message.md`, `storyboard.md`. `office-presenter.txt` kept unchanged.

**Docs**: `installation.md`, `troubleshooting.md`, `supported-models.md`.

**Tests**: `tests/run_local_tests.ps1` (22 checks on synthetic audio and video) and `tests/test_plan_clips.py` (11 unit tests).

### Server (see the fork's own CHANGELOG)

- Omni 1.2 Flash and Omni 1.1 Flash; exact model matching, no substitution.
- Direct composer mode with verified model, length, resolution, ratio and count.
- Flow's credit cost and the account balance returned before anything is sent.
- Start/End frames and ingredients (image, video, voice, character, avatar).
- Approval tokens required for paid calls.
- Flow's "Confirm before generating" setting is no longer changed.
- Scene tools rewritten; `flow_scene_list` and `flow_capabilities` added; paid extension off by default.
- Edge is found automatically when Chrome is not installed.

### Not tested

Sending a scene extension and downloading it. Paid generation with references, at 720p or above 3 s (one prompt-only 3 s 360p generation was run with the user's approval and worked). Uploading local reference files. Non-English Flow interface.

## 1.0.0

Initial skill: single `SKILL.md`, three reference notes, three scripts, one template.
