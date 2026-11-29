# Gemini Omni 1.2 Flash in Flow

Three sources, kept apart on purpose. Do not move a claim from one column to another.

| | What Google says about the model | What Flow showed on this account (2026-11-15) | What the MCP server does |
|---|---|---|---|
| Identifier | `gemini-omni-1.2-flash` | Listed as "Omni 1.2 Flash" | `omni-1.2-flash`, alias `gemini-omni-1.2-flash`; either word order of the label matches |
| Length | 3 to 15 s, one-second steps | "Length" slider, 3 to 15 s | Sets the slider, reads it back |
| Resolution | 360p or 720p drafts; upscale to 1080p or 4K | 360p / 720p toggle. No upscale control seen in the composer | Sets and verifies 360p / 720p. Upscale: Not supported |
| Aspect ratio | Can be switched in edits | 16:9, 9:16 | Sets and verifies |
| Image references | Characters, products, styles | Start/End frames; image ingredients; Characters and Avatars tabs (empty on this account) | Tested with frames and image ingredients |
| Video references | Motion clips up to 3 s | Video ingredients from the project or an upload. Flow then fixes the clip length | Tested (attach only). The 3 s limit was not tested |
| Audio / voice references | "Audio cues and voice references" | Built-in Voices only. Upload accepts images and video, not audio | `voice:<name>` tested (attach only). Own audio: Not supported |
| Speech and lip sync | Clearer lip sync, multi-speaker | Not observable without generating | Not tested (needs credits) |
| Conversational editing | Turn-by-turn edits up to 15 s | Scene view has an edit prompt ("Describe how to edit this video…") and Extend | Extend dry run tested. Edit prompt: Not supported by the server |
| Speech editing | "Changing people's speech" is restricted for now | Not looked for | Not supported |

Sources for the first column: Google's announcement post and the DeepMind model card, read on 2026-11-15. The model card gives no numbers for length, resolution or reference counts.

## Costs Flow quoted (observations, not a price list)

Omni 1.2 Flash, one output, 2026-11-15:

| Setup | Length | Flow quoted |
|---|---|---|
| Frames, 720p | 3 s / 5 s / 9 s | 9 / 15 / 27 credits |
| Frames, 360p | 15 s | 20 credits |
| Image ingredient, 720p | 12 s | 42 credits |
| Image + voice ingredients, 720p | 15 s | 60 credits |
| Video + voice ingredients, 720p | 9 s (fixed by Flow) | 27 credits |
| Scene Extend | 4 s / 6 s | 12 / 18 credits |

Other models at their defaults: Omni 1.1 Flash 4 s 7 credits; Veo 3.1 Lite / Fast / Quality (8 s fixed) 10 / 20 / 100 credits.

Always use the `credit_estimate` of the actual dry run. These rows only help to compare plans before any dry run exists.

## Planning a production

1. Get limits from `flow_capabilities` (length range, resolutions, balance).
2. Cut the audio only at pauses (`scripts/analyze_audio.py`).
3. Let `scripts/plan_clips.py` compare breakdowns. Each generated clip is the next whole second at or above its audio segment; the surplus is trimmed in assembly.
4. Prefer the fewest clips that keep every cut in a real pause. Fewer clips mean fewer seams where identity, light or pose can jump.
5. Use the maximum length only when a segment needs it. A 15 s clip costs the same per second as a 6 s clip but is a bigger loss if it has to be redone.
6. Check the total against the balance and tell the user before the first dry run.

### A 56-second recording

With 3 to 15 s clips the minimum is 4 clips. Whether 4 is right depends on where the pauses are:

- If pauses allow four segments of at most 15 s (for example 14 + 15 + 13 + 14), take 4 clips: 3 seams.
- If one segment would exceed 15 s, take 5 (for example 12 + 11 + 12 + 10 + 11): 4 seams, and each clip is cheaper to redo.
- Six clips of 10 s is never the default. It adds seams and usually puts cuts mid-sentence.

Run the planner on the real pause list; do not pick by arithmetic alone.

## Draft cheaply, then commit

360p costs far less than 720p. When the user agrees, test a prompt and its references at 360p and a short length first, and generate the 720p take only after the draft passes QA. Each of those is its own dry run and approval.

## Edit instead of regenerate

When a clip is right except for one thing, an edit in Flow's scene view can be cheaper than a full regeneration. The server does not drive the edit prompt, so this is manual: describe the exact edit prompt to the user and let them run it, then download the result with `flow_scene_extend` (`already_exists`) or from the project.
