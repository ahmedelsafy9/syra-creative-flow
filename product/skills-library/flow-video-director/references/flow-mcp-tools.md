# Flow MCP tools (google-flow-mcp-fvd 0.4.0-fvd.1)

The live tool schemas win over this page. If a field here is missing from the schema, do not send it.

## Session

| Tool | Use |
|---|---|
| `flow_status` | Connected? logged in? current project/scene, jobs in flight. Touches nothing. |
| `flow_connect` | Attach to (or start) the dedicated browser and open Flow. `open_url` for a project. |
| `flow_screenshot` | PNG of the Flow tab. |
| `flow_inspect` | Read or poke the UI when something is unclear. Never generates. |
| `flow_project_open` | Open a project, list its media tiles. |
| `flow_media_download` | Download by Flow media uuid (image tiles expose one). |

## flow_capabilities

Reads the live UI: listed video models (with Flow's notes such as "Leaving Dec 5"), current settings, the length control (`slider` with min/max, `buttons` with options, or `none`), resolutions, ratios, counts, the cost Flow quotes and the credit balance. `sweep_models: true` selects each model in turn to read its own controls and restores the original selection.

Call it first. Plan from what it returns.

## flow_generate_video

`mode: "direct"` (default) drives Flow's manual composer. Every setting is set and then read back.

| Argument | Notes |
|---|---|
| `prompt` | Sent verbatim. |
| `model` | `omni-1.2-flash` (alias `gemini-omni-1.2-flash`), `omni-1.1-flash`, `veo-3.1-lite`, `veo-3.1-fast`, `veo-3.1-quality`. Must be in Flow's menu or the call fails. |
| `duration` | Whole seconds, checked against the live control. Omit for models with no length control. |
| `resolution` | `360p` or `720p`, only for models that show the control. |
| `ratio` | `16:9` or `9:16`. |
| `count` | 1 to 4 outputs; each costs credits. |
| `start_frame`, `end_frame` | Image for the first / last frame. |
| `ingredients` | References for Flow's Ingredients video type. Not combinable with frames. |
| `auto_confirm` | `false`: prepare, verify, report, clear the composer. `true`: send; needs `approval_token`. |
| `approval_token` | From the dry run of this exact request. Single use, 30 minutes. |
| `keep_prepared` | Dry run only: leave the request in the composer for the user to look at. |
| `resume`, `job_id` | Wait for / download an in-flight generation after a failure. |

Reference forms:

- A local file path: uploaded to the project, then attached. Flow's upload dialog accepts `.png .jpg .jpeg .webp .gif .heif .heic .mp4 .m4v .mov .3gp .avi`. Audio files are refused before upload.
- `asset:<title>` or `image:<title>`: an image already in the project.
- `video:<title>`: a video already in the project.
- `voice:<name>`: one of Flow's built-in voices (the Voices tab of the picker).
- `character:<name>`, `avatar:<name>`: items the user created in Flow.

Dry-run result fields to use: `verified` (model, duration_s, duration_control, resolution, ratio, count, video_type), `credit_estimate`, `credit_text`, `credits_balance`, `references_attached`, `warnings`, `screenshot`, `approval_token`, `approval_expires_at`.

Behaviour observed live (2026-11-15):

- Attaching a **video** ingredient makes Flow fix the clip length and remove the Length control. Asking for a different length then fails with `SETTING_NOT_AVAILABLE` naming the length Flow fixed. Either request that length or omit `duration`.
- Ingredients cost more per second than frames. Always quote `credit_estimate`, never a rate.
- The dry run leaves the composer empty. The paid call prepares everything again and re-reads the cost; if the cost differs from the approved one it stops.

Errors and what to do:

| Code | Meaning | Do |
|---|---|---|
| `MODEL_NOT_AVAILABLE` | Flow does not list the model | Tell the user; offer what `available` lists |
| `SETTING_NOT_AVAILABLE` | Length/resolution/option not offered | Adjust the plan with the user |
| `SETTINGS_NOT_VERIFIED` | Flow shows something other than what was set | Stop; show the screenshot; do not retry blindly |
| `REFERENCE_NOT_ATTACHED` | A reference did not land | Check the title/path; nothing was sent |
| `APPROVAL_REQUIRED` | No token, used, expired, or request changed | New dry run, new approval |
| `SEND_FAILED` after a paid click | Flow gave no sign it accepted | Do not resend; check project and balance |

`mode: "agent"` is the upstream path through Flow's agent chat. Settings are not verified there and there is no token. Use it only if the user asks. The fork never changes the agent's "Confirm before generating" setting; the result reports it as `agent_confirmation`.

## Scene Builder

| Tool | Use | Status |
|---|---|---|
| `flow_scene_list` | List scenes; `open_title` / `open_index` opens one and returns its URL and clips | Tested successfully |
| `flow_scene_status` | Clips with lengths, total, `generating`, `composing` | Tested successfully |
| `flow_scene_add` | Create a scene from a video tile and open it | Partially tested (creation and opening tested separately) |
| `flow_scene_extend` dry run | Opens Extend, sets length, reads model and cost, closes Extend, returns token and `manual_steps` | Tested successfully |
| `flow_scene_extend` paid | Sends the extension | Not tested; disabled unless `FLOW_MCP_SCENE_EXTEND_AUTOMATION=1`. Returns `manual_required` otherwise |

Extend on this account: 3 to 10 seconds, model shown by Flow (Omni 1.2 Flash on 2026-11-15).

## flow_generate_image

Unchanged from upstream: agent composer, Nano Banana models. Not covered by approval tokens. Treat any image generation as a paid action needing its own approval, and prefer images the user already has.
