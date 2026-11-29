# Architecture of the Hybrid Motion Explainer studio

Logical modules, not separate agents. Each module leaves a file behind, so production state never
lives only in the conversation.

```
inputs (script, voice-over)
   │
   ▼  Audio module ........ scripts/analyze-audio.mjs -> audio/narration.*, audio.json, words.json
   ▼  Story intelligence .. src/visual_narrative.json (every word -> segment -> scene)        gate A
   ▼  Creative direction .. src/storyboard.json (scenes, treatments, scored concepts)          gate B
   ▼  Art direction ....... src/design/<scene>.design.json (layers, depth, light, type)
   │                        produce.mjs keyframes -> production/keyframes (looked at)          gate C
   ▼  Assets .............. assets.json (source, licence, size, transparency, intended motion)
   ▼  Motion direction .... src/motion/<scene>.motion.json (events on words, camera, effects, transition)
   ▼  Adapter ............. src/studio/runtime.ts (+ src/wb for the hand) in Motion Canvas
   ▼  Rendering ........... produce.mjs render (per-scene frame cache) -> assemble -> master MP4
   ▼  Critics ............. validate-video.mjs + critic.mjs (+ looking at filmstrips)          gates D, E
   ▼  Orchestrator ........ produce.mjs keeps production/manifest.json: inputs, gates, cache keys, outputs, log
```

## Modules and contracts

| module | responsibility | writes | read by |
|---|---|---|---|
| Orchestrator (`produce.mjs`) | stage order, gate enforcement, incremental render, assembly, recovery | `production/manifest.json`, `production/gates.json` | everyone |
| Audio | copy the voice untouched, measure, segment, word timings | `audio/*` | story, motion |
| Story intelligence | concepts, relations (cause, comparison, sequence…), what is shown vs only spoken | `src/visual_narrative.json` | creative, gate A |
| Creative direction | concepts per key scene (3–5, scored), treatment per scene, metaphors, continuity | `src/storyboard.json` | art, motion, gate B |
| Art direction | static composition, layers, depth, palette, light, typography, motion-safe bounds | `src/design/*.design.json`, keyframes | adapter, gate C |
| Illustration and assets | find, verify, create, register layered assets | `assets/*`, `assets.json`, `src/sketches/*` | design |
| Motion direction | choreography: what moves when, how, with which easing; camera; transitions | `src/motion/*.motion.json` | adapter |
| Diversity manager | compares scenes' family, camera, transition, hand use | `validate-project.mjs` output | gate B |
| Adapter | interprets design + motion in Motion Canvas; hand-drawn layers via `src/wb` | frames | render |
| Critics | format, sync, motion (inactive, jumps, flicker, energy), audio levels, filmstrips | `<master>_qa.json`, `production/critic.json`, `production/filmstrips/*` | gates D, E |

## Rendering

- **One project, many scenes.** Each scene renders as its own frame range into `output/frames_<scene>/`, with absolute frame numbers.
- **Cache key per scene.** The key is a hash of the scene file, its design and motion, its storyboard entry, the word timings, every asset and sketch it uses, the engine, the fonts and the styles. It also includes the previous scene's key when the transition reaches back into it.
- **Only stale scenes render.** `assemble` hard-links the frames into one sequence, encodes with x264 and adds the untouched narration.
- **Interrupted renders resume:** completed scenes stay cached.
- **Settings:** resolution and frame rate come from `storyboard.json → canvas`. `--scale` renders smaller drafts.

## Failure handling

- **Every stage reports and exits non-zero on failure;** the manifest log says what happened.
- **A gate that is not passed blocks the next stage.** Overriding it takes `--force`, and the override is visible in the log.
- **Correction loop:** find the scene, change the smallest file (design, motion, asset), re-render that scene only, then look again. Cap it at three passes per defect, and report what remains.
