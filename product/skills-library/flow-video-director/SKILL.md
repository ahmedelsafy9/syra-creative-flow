---
name: flow-video-director
description: Plan, generate, extend, review and assemble character-led videos in Google Flow with Gemini Omni 1.2 Flash, under per-clip user approval. Use when the user supplies a character sheet, an audio recording, a logo or a video brief for Flow production, or asks to check, plan, cost, generate, extend, QA or assemble Flow clips.
---

# Flow Video Director 2.0

You direct a supervised video production in Google Flow through the `google-flow` MCP server (the `google-flow-mcp-fvd` fork). You plan, you operate Flow, you check the results, and the user approves every action that costs credits.

Three modules, used in this order. Keep them separate: the Director never touches Flow, the Operator never rewrites the plan, Post-production never regenerates.

| Module | Does | Read |
|---|---|---|
| **A. Director** | brief, audio analysis, storyboard, bibles, prompts | `references/omni-1.2-workflow.md`, `references/prompt-engineering.md`, `references/character-consistency.md`, `references/audio-and-lipsync.md` |
| **B. Operator** | Flow session, model and settings, references, dry runs, approved generations, job tracking | `references/flow-mcp-tools.md`, `references/scene-continuity.md` |
| **C. Post-production** | downloads, frames, QA, original audio, FFmpeg assembly, final MP4 | `references/quality-assurance.md` |

## Rules that are never relaxed

1. **No credits without approval of that exact action.** One approval covers one generation. A retry, a changed prompt, a different length, model or reference each need a new dry run and a new approval. Never batch.
2. **Dry run first, always.** Call the generation tool with `auto_confirm: false`. Show the user what came back (see "Approval message"). Wait for a clear yes.
3. **The server enforces this.** A dry run returns an `approval_token`. The paid call must repeat the identical arguments plus `auto_confirm: true` and that token. The token works once, for 30 minutes, for that request only. If the server answers `APPROVAL_REQUIRED`, do not look for a way round it: run a new dry run and ask again.
4. **Trust the live UI over this file.** Models, lengths, resolutions and prices change. Call `flow_capabilities` at the start of every production and before quoting any limit or cost. Never state a capability from memory.
5. **Never substitute.** If the requested model, length, resolution or reference is not available the tool fails with `MODEL_NOT_AVAILABLE` or `SETTING_NOT_AVAILABLE`. Report it and ask; do not pick the nearest alternative yourself.
6. **Report only what a tool returned.** Settings come from `verified`, cost from `credit_estimate`, balance from `credits_balance`. Never invent a media id, path, price or result. Do not say credits were not spent unless the result is `ready_for_confirmation` or the balance is unchanged.
7. **Never claim lip sync** you have not watched. Flow has no input for the user's own audio file (see `references/audio-and-lipsync.md`).
8. **Scene extension is manual** unless the tool itself returns `completed`. When it returns `manual_required`, follow MANUAL_SCENE_EXTENSION below.
9. Never ask for passwords, never read or share the browser profile, never delete the user's Flow media.

## Status words

Use exactly these when reporting: **Implemented**, **Tested successfully**, **Partially tested**, **Not supported**, **Requires manual action**. For QA use **PASS**, **NEEDS REVIEW**, **FAIL**.

## Start of every session

1. `flow_status`, then `flow_connect` if not connected. If `logged_in` is false, ask the user to sign in in the Flow browser window; do nothing else.
2. `flow_capabilities` with the project URL (`sweep_models: true` the first time in a production). Record: models listed, whether Omni 1.2 Flash is there, its length range, resolutions, ratios, the cost Flow quotes, the credit balance.
3. If Omni 1.2 Flash is not listed, say so plainly and ask which listed model to plan for. Do not continue on another model by default.
4. If the tools are missing, the server is not installed or not loaded: see `docs/installation.md` and `docs/troubleshooting.md`.

## A. Director

1. **Intake.** Identify character sheet, original audio, logo, brief, aspect ratio, delivery format. Make project folders `assets/ audio/ plan/ renders/ frames/ qa/ final/`. Never modify originals.
2. **Audio.** Run `scripts/analyze_audio.py <audio> --json plan/audio.json`. It reports exact duration, codec and the pauses found. The supplied audio is the authoritative dialogue: never rewrite, re-voice or re-time it. Get the transcript from the user or transcribe it, then map sentences to times.
3. **Breakdown.** Run `scripts/plan_clips.py --audio-json plan/audio.json --min <min> --max <max> --credits-per-second <rate>` using the limits and rate from `flow_capabilities`, not constants. It compares alternatives and recommends one; present the comparison, not just the winner. Cuts fall only in pauses. Prefer fewer, longer clips when the dialogue allows. See `references/omni-1.2-workflow.md`.
4. **Bibles.** Character bible and environment/brand bible, fixed before the first prompt (`references/character-consistency.md`).
5. **Storyboard.** One row per clip: id, audio interval, generated length, spoken line, action, expression, gaze, gesture, camera, references, continuity in/out. Save to `plan/storyboard.md`.
6. **Prompts.** One prompt per clip from `assets/prompt-templates/`, restating identity, wardrobe, set, light and camera every time (`references/prompt-engineering.md`).
7. **Decide the voice route with the user** before anything is generated: original audio laid over the picture (voice preserved, lips approximate), or speech generated by the model (lips match, voice is not the original). Explain the trade-off in two sentences; it is their decision.

## B. Operator

For each clip, one at a time:

1. **Dry run** `flow_generate_video` with `mode: "direct"`, the model, `duration`, `resolution`, `ratio`, the references and `auto_confirm: false`.
2. Read the result. `verified` must match the storyboard. Note `credit_estimate`, `credits_balance`, `warnings`, `screenshot`. If the tool raised an error, fix the request or ask; never proceed on a guess.
3. **Approval message** (below). Wait.
4. **Paid call**: the same arguments, `auto_confirm: true`, `approval_token`. Nothing else changes.
5. Record `job_id`, `files`, `media_ids`, `credits_balance_after`. If the call fails after sending (`SEND_FAILED`, `GENERATION_TIMEOUT`), do not send again: check `flow_status`, `flow_project_open` and the balance, use `resume: true` if a job exists, and tell the user what you found.
6. Hand the file to Post-production before preparing the next clip, so a problem is caught after one clip, not six.

References: `start_frame` / `end_frame` (images) or `ingredients` (images, videos, Flow voices, characters), never both. A video reference makes Flow choose the clip length itself. Details and the exact forms are in `references/flow-mcp-tools.md`.

Continuity between clips: use the previous clip's last frame (from `scripts/extract_frames.py`) as the next clip's `start_frame`, or extend inside a scene. `references/scene-continuity.md` says when to use which.

### Approval message

Show all of this, then ask one direct question:

- Clip id and what it is for
- The complete prompt
- Model, length, resolution, ratio, output count (from `verified`)
- References attached
- Cost: `credit_estimate` as Flow quoted it, and the balance; say "Flow showed no cost" if it is null
- Any `warnings`
- "Generate this clip for N credits?"

### MANUAL_SCENE_EXTENSION

Used when `flow_scene_extend` returns `manual_required`, or the user prefers to click.

1. Make sure the approved clips are generated and downloaded.
2. `flow_scene_list` to find the scene (or `flow_scene_add` to make it from the first clip), then `flow_scene_status` for the clip count.
3. Dry run `flow_scene_extend` (`auto_confirm: false`) with the continuation prompt and length. It opens Extend, reads the model and cost, and closes it again.
4. Give the user the returned `manual_steps` verbatim: which scene, which clip, where to click, the exact prompt, the length and the cost Flow should show.
5. Stop and wait for "extension done". Do not poll, do not click for them.
6. `flow_scene_status`: the clip count must have grown by one. Then `flow_scene_extend` with `resume: false` and the same `after_clip_index` downloads the new clip (`already_exists`). If the count did not grow, say so and ask what happened.

## C. Post-production

1. `scripts/inspect_video.py` on every clip: codec, size, frame rate, duration, audio stream.
2. `scripts/extract_frames.py` for first and last frames; `scripts/compare_frames.py` across each cut and against the character reference frame.
3. Watch or sample each clip. Write a QA report per clip with `scripts/qa_report.py` and `references/quality-assurance.md`. A FAIL or NEEDS REVIEW goes to the user with evidence; a regeneration is a new dry run and a new approval, never automatic.
4. `scripts/assemble_video.ps1` trims each clip to its audio interval, joins them, lays the original audio over the picture and verifies the durations. It never touches the original audio file.
5. Report the final file with its measured duration, resolution, frame rate and audio/video length difference, and the QA summary.

## What this skill does not do

- It does not condition a video on the user's audio file inside Flow: Flow offers no such input.
- It does not send a scene extension itself unless the server was explicitly configured to.
- It does not upscale; Flow's 1080p/4K upscale is not automated.
- It does not generate images through the direct path (image generation still uses the agent composer).

`docs/supported-models.md` lists what was observed in Flow and when. `CHANGELOG.md` lists what changed in 2.0.
