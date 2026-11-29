# google-flow-mcp-fvd

A local fork of [`@park-sang-gwon/google-flow-mcp`](https://github.com/ParkSangGwon/google-flow-mcp) 0.3.1 (MIT) made for Flow Video Director 2.0. It is not published anywhere and is marked `private` so it cannot be published by accident. Like upstream it is unofficial: it drives the Google Flow website through your own browser session.

Version: `0.4.0-fvd.1`. Changes against 0.3.1 are in `CHANGELOG.md` and, as one diff, in `fvd/upstream-0.3.1-to-fvd.patch`.

## Why a fork

Tested against Flow on 2026-11-15, upstream 0.3.1 could not start a browser on a machine without Chrome, only worked in Flow's Agent mode, switched the user's "Confirm before generating" setting to Never on every call, knew no model called "Omni 1.2 Flash", and none of its Scene Builder tools matched the page any more.

## What is different

| Area                       | Upstream 0.3.1                       | Fork                                                                                                                         |
| -------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Composer                   | Flow agent chat only                 | `mode: "direct"` (default): Flow's manual composer, every setting set and read back. `mode: "agent"` keeps the upstream path |
| Models                     | `omni-flash`, three Veo ids          | `omni-1.2-flash` (alias `gemini-omni-1.2-flash`), `omni-1.1-flash`, three Veo ids; matched exactly, never substituted        |
| Length                     | 4/6/8/10 passed to the agent as text | Whatever control Flow shows: slider (Omni 1.2, 3–15 s), buttons (Omni 1.1), none (Veo); out-of-range is an error             |
| Resolution                 | not handled                          | 360p / 720p where Flow shows the control                                                                                     |
| References                 | one upload path                      | Start/End frames, ingredients (image, video, voice, character, avatar) by file or by title in the project                    |
| Cost                       | approval card text, after sending    | Flow's "Generating will use N credits" before sending; account balance before and after                                      |
| Paid calls                 | `auto_confirm: true` sends           | needs the single-use `approval_token` of an identical dry run                                                                |
| Agent confirmation setting | set to Never on every call           | read and reported, never changed                                                                                             |
| After a dry run            | prompt left in the composer          | composer cleared (unless `keep_prepared`)                                                                                    |
| Scene tools                | selectors no longer matched          | rewritten for the current page; `flow_scene_list` added                                                                      |
| Scene Extend               | fixed "7 s, Veo 3.1 - Lite"          | length slider, model and cost read live; paid path off by default (`MANUAL_SCENE_EXTENSION`)                                 |
| Browser on Windows         | fixed Chrome path                    | Chrome if present, otherwise Edge                                                                                            |
| New tools                  |                                      | `flow_capabilities`, `flow_scene_list`                                                                                       |

## Settings

Same as upstream (`FLOW_MCP_*` variables or `~/.config/google-flow-mcp/config.json`), plus:

| Variable                           | Default | Meaning                                                                                                                        |
| ---------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `FLOW_MCP_SCENE_EXTEND_AUTOMATION` | off     | `1` lets `flow_scene_extend` send a paid extension itself (still needs a token). Leave off until you have watched it work once |

State (logs, screenshots, jobs, approval tokens) stays in `~/.google-flow-mcp`; the browser profile stays in `~/.google-flow-chrome`.

## Install, check, roll back

```powershell
powershell -ExecutionPolicy Bypass -File fvd\install-flow-mcp-fvd.ps1
node "$env:USERPROFILE\.flow-video-director\mcp\google-flow-mcp-fvd\dist\cli.js" doctor
powershell -ExecutionPolicy Bypass -File fvd\rollback-flow-mcp.ps1 -BackupDir "<folder the installer printed>"
```

The installer replaces only the `google-flow` entry in Claude Desktop's config and in Claude Code's user config, after backing both up.

## Build and test from source

```powershell
npm ci
npm run build
npm test                 # unit tests, no browser
npm run test:contract    # the built server over stdio, no browser
```

`test/e2e` is upstream's live test and can spend credits; it was not run for this fork.

Live checks made on 2026-11-15 without spending credits are listed in the skill's `docs/supported-models.md`. One paid generation was run with the user's approval (3 s, 360p, prompt only: sent, downloaded, 3 credits as quoted). Paid generation with references and the paid extension path have not been run.

## Keeping up with upstream

The fork's own code is in `src/flow/direct.ts`, `src/flow/approval.ts`, `src/tools/capabilities.ts`, `src/tools/scene-list.ts` and `test/unit/fvd.test.ts`; `src/flow/scene.ts`, `src/tools/scene-extend.ts` and `src/tools/generate-video.ts` were rewritten; the remaining edits are small and marked "fvd fork" in comments. To move to a newer upstream, apply `fvd/upstream-0.3.1-to-fvd.patch` to it and resolve conflicts in those files.

Nothing here has been sent upstream.
