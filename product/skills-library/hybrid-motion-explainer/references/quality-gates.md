# Quality gates and the correction loop

A gate passes on evidence, not because files exist. `produce.mjs` records each gate's status and
the note that justifies it in `production/manifest.json`.

| gate | checked by | passes when |
|---|---|---|
| **A: story** | `validate-project.mjs` | every spoken word belongs to exactly one narrative segment; segments are in order and map to scenes; scenes cover the whole narration (nothing omitted, nothing cut) |
| **B: creative** | `check-storyboard.mjs`, diversity manager, `style-check.mjs` | key scenes compared 3–5 scored concepts with a reason; each scene has a treatment; repetition is either justified or removed; **the style is this video's own and not too close to any earlier video's** |
| **C: design** | `validate-project.mjs` (structure, **the whiteboard rule**) and **eyes on the keyframes** | every layer is a type the hand can put down and has exactly one pen action (or is carried); no `enter` / `emit` / `reveal`; assets exist and are licensed; events are inside their scenes; Arabic is right to left; then each keyframe looked at and approved with a note |
| **D: motion** | measure pass (**pen errors stop the render**), `critic.mjs`, **eyes on the filmstrips** | no pen error at all (late, rushed, faster than a hand, still drawing, no time to leave, out of order); no unplanned jumps or flicker; no still picture under speech; transitions continuous; filmstrips looked at |
| **E: final** | `validate-video.mjs`, `critic.mjs` audio section | size, frame rate, duration exact; audio present, complete, in sync (offset measured); no clipping; the master looked at |

## What counts as looking

- **Stills, contact sheets and filmstrips** show composition, readability, continuity and the spacing of motion.
- **Numbers from `critic.mjs`** (frame differences) show smoothness, stillness, pops and flicker. They do not show taste.
- **Listening** can only be done by a person. Claude measures the audio (levels, length, sync) and says that it did not listen.

Report exactly which of these were done. Never call motion "reviewed" on stills alone.

## Correction loop

For every defect:
1. Name the scene and the time.
2. Name the defect.
3. Find the root cause: creative, asset, design, motion or render.
4. Change the smallest file that fixes it.
5. Run `produce.mjs render --scene <id>`, which renders that scene only, then `assemble`.
6. Look again at the same moment.

Stop after three passes on the same defect, and report it as unresolved with what was tried.
