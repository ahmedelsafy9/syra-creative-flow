# Quality gates, critics and the correction loop

A gate passes on evidence, never because files exist. Record each with `hp.py gate <work> X pass|fail "evidence"`.

| Gate | Passes when | Evidence |
|---|---|---|
| A Story | concepts understood, nothing spoken left without picture, narrative coherent | visual_narrative.json covers every segment; `hp.py sync` accepted the scene tiling |
| B Creative | each scene has a chosen concept with a reason; metaphors serve the idea; repetition justified | scene design files; `hp.py diversity` |
| C Design | every scene's keyframes look professional; text readable; the style is new | `hp.py keyframes` PNGs, looked at and critiqued; `hp.py style check` passes |
| D Motion | the pen draws every element (pen audit clean), on its word (no late/rushed pen), motion intentional, transitions coherent | rendered scene clips watched frame-by-frame at the beats; QA motion critic clean or explained |
| E Final | audio intact, valid media, size/fps/duration right, transitions right, output inspected | `hp.py qa` with no hard failures; sheets looked at |

## Pen critic (every scene, before rendering)
`hp.py check <work> sNN` shows the pen audit and the scheduler report from `S.done()`: `[hp-audit]` = an element appears
without the pen (error), `[hp-pen] ... starts Xs after its cue` (error beyond 1 s), `[hp-pen] ... rushed` (error beyond
6000 px/s). In the rendered frames, check that the pen tip sits ON the line being drawn and the hand never covers the
word the voice is saying for long.

## Static critic (keyframes)
Illustration quality, composition, hierarchy, typography, colour, contrast, light, texture, layering, clarity,
consistency with the identity. Ask: would a motion studio ship this frame?

## Motion critic (`hp.py qa`)
- Measures the change between EVERY consecutive frame of the master (192x108 grey): position jumps (isolated spikes),
  flicker (A-B-A), picture frozen for 2.5 s+ while the voice talks, blank frames; activity per scene.
- Transitions are excluded from jump detection; their 5-frame strips are in `qa/<name>_transitions.png`.
- Still frames do not prove smoothness. Claim "motion reviewed" only for what was measured or watched; say so in the report.
- Also check by eye: easing, timing against the words, camera motivation, clipping at frame edges, layer edges showing (bleed).

## Audio critic
Bit-identical stream (when the voice was AAC), lag at three points (< 45 ms), per-second RMS (no missing speech),
master audio not shorter than the voice, no clipping introduced (the voice is never processed).

## Correction loop
For each defect: scene, exact issue, root cause, the smallest fix (one element, one cue), re-render only that scene
(`hp.py render <work> sNN` re-renders changed scenes only), `hp.py assemble`, `hp.py qa`, look again.
Default limit: 3 correction rounds per scene; after that, report what remains instead of looping.
