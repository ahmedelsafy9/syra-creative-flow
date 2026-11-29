# Supported models

What Flow listed for this account on **2026-11-15** (English UI, PRO plan), read with `flow_capabilities`. This is a snapshot. Run `flow_capabilities` again before relying on any row.

| Flow lists | Server id | Length control | Length | Resolution | Ratios | Outputs | Flow's note | Cost at defaults |
|---|---|---|---|---|---|---|---|---|
| Omni 1.2 Flash | `omni-1.2-flash`, `gemini-omni-1.2-flash` | slider | 3–15 s, whole seconds | 360p, 720p | 16:9, 9:16 | 1–4 | | 15 credits (5 s, 720p) |
| Omni 1.1 Flash | `omni-1.1-flash` | buttons | 4, 6, 8, 10 s | 360p, 720p | 16:9, 9:16 | 1–4 | Leaving Dec 5 | 7 credits (4 s, 720p) |
| Veo 3.1 - Lite | `veo-3.1-lite` | none | 8 s fixed | not selectable (shows 720p) | 16:9, 9:16 | 1–4 | | 10 credits |
| Veo 3.1 - Fast | `veo-3.1-fast` | none | 8 s fixed | not selectable | 16:9, 9:16 | 1–4 | Leaving Dec 5 | 20 credits |
| Veo 3.1 - Quality | `veo-3.1-quality` | none | 8 s fixed | not selectable | 16:9, 9:16 | 1–4 | Leaving Dec 5 | 100 credits |

All five offer both video types (Frames, Ingredients).

`omni-flash` (the upstream id for a bare "Omni Flash") is kept only so old calls fail with `MODEL_NOT_AVAILABLE`. It never resolves to a versioned Omni model.

## Status by capability (Omni 1.2 Flash, direct mode)

| Capability | Status | Evidence |
|---|---|---|
| Detect the model in Flow's menu | Tested successfully | Listed and selected; distinguished from Omni 1.1 and Veo |
| Set and verify length 3–15 s | Tested successfully | 3, 5, 8, 9, 12, 15 s set and read back; 16 s refused |
| Set and verify 360p / 720p | Tested successfully | Both |
| Aspect ratio, output count | Tested successfully | 16:9, 9:16; x1 |
| Flow's credit cost before sending | Tested successfully | Read for every dry run |
| Credit balance | Tested successfully | 406 before and after all tests |
| Start frame from an image in the project | Tested successfully | Attached, counted, cleared |
| End frame | Implemented | Same code path as start frame; not run |
| Image / video / voice ingredients from the project | Tested successfully | Attached, counted, cleared |
| Character / avatar ingredients | Implemented | The account has none to attach |
| Uploading a local file as a reference | Implemented | Not run: it would add files to the project. File types are checked against Flow's dialog |
| Dry run with approval token | Tested successfully | Token issued; missing and mismatched tokens refused |
| Paid generation and download | Tested successfully (once) | 2026-11-15, one run: 3 s, 360p, prompt only. Sent with a single click, clip downloaded 49 s later (640x360, 24 fps, 3.0 s, with audio); balance 406 → 403, matching the 3 credits Flow quoted. Not yet run with references, at 720p or at longer lengths |
| Upscale to 1080p / 4K | Not supported | No control found in the composer |
| Conditioning on the user's audio file | Not supported | Flow's upload accepts images and video only |

## Other paths

| Path | Status |
|---|---|
| Scene list / open / status | Tested successfully |
| Scene Extend dry run (opens, sets length, reads cost, closes) | Tested successfully; 3–10 s, Omni 1.2 Flash |
| Scene Extend paid | Implemented, disabled by default, not tested. Requires manual action |
| `flow_scene_add` | Partially tested: creating a scene worked with 0.3.1; the new opening path was tested on the existing scene |
| Agent-mode video (`mode: "agent"`) | Implemented (upstream path); the fork's changes to it were not run |
| Image generation | Unchanged from upstream; not tested |
| Non-English Flow UI | New selectors verified in English only |
