# hyper-pro architecture

Logical modules (one agent plays them in turn; a subagent only for wide independent work such as asset searches
for many scenes in parallel):

| Module | Owns | Writes |
|---|---|---|
| Orchestrator | inputs, state, order, resume, failures | `project.json` (the production manifest), its `log` |
| Story Intelligence | objective, concepts, relations, what to show | `plan/visual_narrative.json` |
| Creative Director | identity, scene concepts, metaphors, continuity | `project.json.direction`, `hf/shared/style.css`, concepts in `plan/scenes/sNN.json` |
| Art Director / Visual Designer | composition, layers, colour, type, static keyframes | `plan/scenes/sNN.json`, scene markup, `keyframes/` |
| Asset Pipeline | search, licences, preparation | `assets/manifest.json`, `hf/assets/`, `CREDITS.md` |
| Motion Director | choreography (engine-free), then hp.js implementation | `plan/scenes/sNN.json.motion`, scene scripts |
| Scene Production (Hyperframes) | sub-composition files, check, render | `hf/`, `renders/` |
| Assembly | transitions, the original voice | `master/` |
| Critics + QA | static, motion, audio checks; gates | `qa/`, `project.json.gates`, `project.json.qa` |

## Work directory

```
<voice>_hyperpro/
  project.json              production manifest: inputs, sha256, canvas, direction, scenes (status, timing,
                            transition, keyframes, diversity), renders (hash), gates, QA, outputs, log
  audio/voice.*  audio/analysis.json      the untouched voice; pauses, emphasis, envelope
  transcript.json  transcript.txt  segments.json
  plan/visual_narrative.json  plan/timeline.json  plan/scenes/sNN.json  (plan/script.txt)
  assets/manifest.json  assets/raw/
  hf/                       the Hyperframes project
    index.html              generated (hp.py sync): hosts every scene + the voice for preview
    compositions/sNN.html   one scene each (authored)
    shared/                 gsap, hp.js, hp.css, style.css (identity), fonts/, hand.png + hand.js, grain.png, scenes.js
    assets/                 prepared images and SVGs
  keyframes/sNN/            static design frames
  renders/sNN.mp4           one clip per scene (no audio), cached by content hash
  master/<name>_vN.mp4      assembled video with the voice
  qa/                       reports and sheets
```

## Timing contract

Scenes tile the voice exactly (`end` of one = `start` of the next; the last ends at voice + tail). A transition of
`d` seconds between scenes k and k+1 is centred on the boundary: each clip carries a handle of `d/2`
(`scene_clips()` in hp.py), so the master stays frame-aligned with the voice. Inside a scene every time is local
to the clip start; `S.w(i)` converts word cues.

## Recovery and incremental work

- `hp.py status` reads the manifest and says what is next; every command reads state from files, not from chat.
- `hp.py render` runs the scene's check first and refuses it on any error (pen audit, late pen, layout, runtime), hashes each scene's file, its timing, the shared runtime/style and every asset it references;
  unchanged scenes are skipped, changed ones re-render. `assemble` refuses stale clips.
- A crashed render leaves the previous clip and hash: re-run the same command.
- Snapshots/checks can be run per scene; nothing requires rendering the whole video to see one change.
