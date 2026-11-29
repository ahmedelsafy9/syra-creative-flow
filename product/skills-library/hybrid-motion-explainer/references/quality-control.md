# Quality control

A render that finishes is not a video that works. Quality is judged on frames you have looked at.

## The loop

| step | command | time | what it tells you |
|---|---|---|---|
| look at drawings | `preview-svg.mjs <project> src/sketches/*.svg` | seconds | shape, proportion, stray lines |
| measure | `render-video.mjs <project> --check-only` | ~10–15 s | timings, pen behaviour, layout warnings → `output/sense.json` |
| stills | `stills.mjs <project> --auto` / `--at 3,8.5` / `--scene id --count 6` / `--every 2` | seconds | real frames + `output/stills/sheet.png` |
| draft | `render-video.mjs <project> --preview [--from a --to b]` | about real time | motion, pacing, sound |
| final | `render-video.mjs <project>` | several × real time | the deliverable + QA + contact sheet |
| any video | `validate-video.mjs <mp4> --project <project> [--audio f]`, `generate-contact-sheet.mjs <mp4>`, `extract-frames.mjs <mp4> --at ...` | seconds | re-check, sheets and frames on demand |

Iterate on stills and previews; render the final once the sheet is clean.

## Automated checks

**From the scenes (`--check-only`, repeated in the QA of every render)**

| check | meaning | usual fix |
|---|---|---|
| starts N s late | the pen was still busy when the cue came | move the beat, shorten the piece before, raise speed |
| rushed ×N | finished faster than planned because the next cue came early | same; ×1.5–2 on a list of quick objects is fine, ×3 looks flung |
| pen speed faster than a hand | too much line for the time | simplify the drawing or give it time |
| still drawing when the scene ends | the scene is too short for its content | extend the scene (and move the next one), or cut |
| declared after a later piece | pen pieces are out of time order in the file | reorder the declarations |
| reaches outside the frame | a piece's box crosses the 20 px margin (skipped when the camera moves) | move or shrink it |
| text on text | two texts overlap while both are visible | move one |
| lines run through this text | another drawing's strokes cross a text box | move the label off the drawing |
| font not loaded | reveal-mode font missing: a fallback would be used | add its import to `src/fonts.ts` |
| scene not used / scene starts at … | storyboard and scene files disagree | fix ids, order in `project.ts`, scene lengths |
| video shorter than the audio | speech would be cut | extend the last scene |
| a scene logged an error | missing asset, bad sketch SVG, unknown beat, unknown hand | read the message; these stop the render |

**From the video (`validate-video.mjs`)**

| hard failure | soft note |
|---|---|
| wrong size, aspect ratio or frame rate | codec is not H.264 / yuv420p |
| length ≠ what the scenes add up to (± 1.5 frames) | empty board for 2.5 s or more |
| a scene starts off its storyboard time | picture frozen for 6 s or more |
| audio expected but missing; audio and picture end apart | ink touching the top or left edge when a scene ends |
| audio more than 1.5 frames off the source | |
| black frames; nothing drawn from start to end | |

The edge check is a heuristic (the hand enters from the bottom and right, so those edges are not
tested), and the overlap checks work on boxes: both miss things and both raise false alarms.
They point your eyes; they do not replace them.

**From the plan (`check-storyboard.mjs`)**: direction filled in, key scenes with 3–5 scored
concepts and one chosen with a reason, scenes contiguous, beats on real words inside their scene,
stock assets recorded with their licence, style known. Run it before animating.

**From the skill itself (`node tests/run.mjs --project <dir> [--render]`)**: SKILL.md and file
references, no HyperFrames or paid-service dependency, scripts parse, no reusable style shipped, style examples complete, registry
complete and licensed, search ranking, storyboard rules, SVG geometry, hatching, the pen schedule
(one pen, cues honoured, lifts, the tip at the head of the ink), the stock hand's tip on the nib's
pixel; with `--render`: every scene runs, one-pen rules on the real timeline, real frames with ink.

## What only looking finds

Open the contact sheet at full size and go scene by scene:

- **Reads at a glance?** Could a stranger name each drawing, half drawn and finished?
- **On its word?** Is anything drawn long before or after the words it belongs to (compare the
  sheet's times with `analyze-audio.mjs --at`)?
- **Composition.** Margins, balance, empty space; does the hero land last?
- **Clipping and overlap.** Text off the frame, a label on a line, an exponent touching its base,
  a wash outside its outline.
- **The hand.** Is the tip on the ink? Does it cover the thing being explained for long? Does it
  leave before a transition? Is its size right?
- **Style.** Same line weight, same colours with the same meaning, same character from scene to scene.
- **Arabic.** Letters joined, first word on the right, nothing cut above or below, the right font.
- **Stroke order.** On mid-scene stills: does the drawing grow the way a person would draw it?
- **Sound.** Play the preview: voice clear, pen sound below it, music ducked, no click at the ends.

When a scene is weak, redesign it (a different picture, a simpler drawing, a clearer composition)
and render again. Do not explain a weak scene in the report instead of fixing it.

## Reporting

Say what you checked and what you did not. "QA passed" means the script's checks passed. "Looked at
the sheet" means you opened the image. List every warning you left in, with the reason, and every
feature used that this skill marks as not fully verified (`references/architecture.md → Status`).
