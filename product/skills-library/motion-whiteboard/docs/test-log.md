# Test log

What was actually run while building this skill, on 2026-11-16, on one machine: Windows 11,
Node 24.15, FFmpeg 9.0.2, Microsoft Edge (headless) driven by puppeteer-core 24, Motion Canvas
3.17.2, Vite 5.4, Python 3.14 with faster-whisper 1.2.1 (CPU). "Looked at" means the image was
opened and inspected, not only produced.

## 1. Proof-of-concept video (narrated, six scenes)

Project: created during development; sources mirrored in `examples/proof-of-concept`.
Narration: a 68.6 s sample synthesised with the Windows speech engine (Microsoft Zira).

| step | result |
|---|---|
| `analyze-audio.mjs --words --model large-v2` | 68.557 s, 28 speech segments, 105 words; the GPU libraries were missing, the script fell back to the CPU by itself; 20 word starts moved to the measured speech onset (largest correction 0.87 s) |
| storyboard | 6 scenes, 33 beats, 29 of them tied to spoken words |
| `render-video.mjs --check-only` | 6 scenes, 70.40 s, 2112 frames; 77 pieces, 318 strokes, about 69,000 px of line; every scene starts on its storyboard time; 3 soft warnings left in on purpose (below) |
| `mix-audio.mjs --pen` | pen sound for 231 strokes mixed under the untouched narration |
| `render-video.mjs` (final) | see the numbers below |
| `validate-video.mjs` | 0 hard failures; audio offset 0 ms at all three check points |
| contact sheets, transition frames | looked at: all six scenes, the slide and fade transitions, the morph mid-way |

Final render (second pass, after fixes found on the first pass's frames):

| measure | value |
|---|---|
| output | 1920×1080, 30 fps, H.264 yuv420p + AAC, 70.40 s, 2112 frames, about 18 MB |
| measure pass | 12–16 s |
| frame export (PNG sequence, headless Edge) | 307 s, 6.9 frames/s (first pass: 318 s, 6.6 frames/s) |
| x264 encode (CRF 16, preset slow) + audio | 80 s (first pass: 92 s) |
| whole command including QA | 425 s (first pass: 453 s), about 6× the video's length |
| preview path (half size, Motion Canvas FFmpeg exporter) | a 16.8 s test: 504 frames in 24.6 s (20.5 frames/s), 39 s for the whole command |
| video against the storyboard | every scene starts on its planned frame |
| audio against the source | offset 0 ms / 0 ms / 0 ms at 10 %, 50 %, 85 % |

Problems found by looking at frames, and fixed before the second pass: a part's cue was being
taken by its colour wash instead of its first pen stroke; hatching was as slow as outlining; the
numeral rings were narrow ovals; the last line of the last scene crossed the bottom margin (caught
by the layout check); the hand was still on the board when two transitions began (this became an
automatic check); the illustrated hand's dark sleeve dominated the frame (now a pale sleeve).

Soft warnings left in: the window in the office scene is drawn 2.3× faster than the calm speed
(the voice lists six objects in nine seconds); in the writing scene the strike-through is 1.8× fast
and the title starts 0.32 s after its word. Judged acceptable on the frames; listed here so nobody
has to rediscover them.

Known weakness in that video: the stock-photo hand's forearm is short, so its faded end is visible
inside the frame when the hand works in the upper left. (An illustrated hand with a long sleeve was built and tested at this point; it was removed
afterwards at the user's request, see section 6.)

What each scene demonstrates: (1) one object from many SVG paths, hatching, washes; (2) the pen tip
on a curve, a loop, zigzags and a spiral over a dashed guide; (3) a seven-part workplace
illustration with per-part cues on spoken words and faster details; (4) traced script, tech and
print lettering, a formula, a display title and Arabic revealed right to left; (5) the bulb from
scene 1 morphing into a rocket with a camera push-in, entered by a fade; (6) numerals landing on
the words "One", "Two", "Three", a generated waveform, a highlighted final word.

## 2. Fresh install

| step | result |
|---|---|
| `setup-project.mjs wb-fresh --example all` | project created, `npm install` succeeded, five example scenes registered |
| `render-video.mjs --check-only` | five scenes measured; the examples were then retimed and measured again: all five are clean (no warnings) |
| `stills.mjs --auto` | looked at: every example, with the bundled illustrated hand |
| `setup-project.mjs --update-lib` | engine refreshed in place; scenes untouched |
| `render-video.mjs --preview --from 46.3 --to 56.3` | 300 frames, 10.03 s clip of the path example with the illustrated hand; QA 0 failures; looked at |

## 3. Feature checks on stills (looked at)

- Themes `minimal`, `ink`, `sketchbook`, `technical`, `blueprint`: title, sketch, formula with
  Greek letters (α + β = π), an Arabic line
- `wb.fade` (a text and its frame fade out), `wb.at` (a plain Motion Canvas circle animated at a
  cue), `wb.play(3.4)` followed by a Motion Canvas tween and a second `wb.play()`, `hand: false`
  on one piece, `wb.highlight`
- The scene report's layout checks fired on real mistakes during development: content outside the
  frame (a caption 6 px past the margin), lines through text, pieces still being drawn at the end
  of a scene, the hand with no time to leave

## 4. Audio extras

- `mix-audio.mjs --music` with a synthetic 20 s bed (three sine tones), `--music-gain -20 --duck 10`:
  the bed was isolated by subtracting the narration from the mix. Its level was -47 dB in pauses and
  -58 to -60 dB under speech, so it is ducked by about 12 dB. The subtraction also showed the
  narration inside the mix is identical to the source (it cancels completely).
- That test exposed a bug: the mixer ended with a limiter whose automatic levelling changed the
  loudness of the whole mix, narration included. The limiter was removed; the mixer now only adds
  the layers and reports the peak (-5.3 dB on the proof-of-concept). The proof-of-concept video was
  given the corrected mix with `replace-audio.mjs` (picture untouched) and validated again.
- The pen layer on its own sits at -51 dB mean, -34 dB peak in the proof-of-concept.
- No audio was auditioned by ear: these are measurements. Listen before publishing.

## 4b. Other checks

- The proof-of-concept was rebuilt from `examples/proof-of-concept` in the fresh project with the
  bundled hand (`"hand": "marker"`): same timings and warnings; stills looked at.
- The standard Motion Canvas editor was opened headlessly on the proof-of-concept project: it
  loaded without errors and showed the six scenes on its timeline (2112 frames, 1:10:12). It was not
  operated by hand.

## 5. Not run

- macOS and Linux
- canvases other than 1920×1080 at 30 fps
- a hand with a second (`lift`) pose
- `mix-audio.mjs --sfx` with real sound files
- transitions other than `slideTransition` and `fadeTransition`
- a real (human) narration, an Arabic narration, a video longer than 70 s
- playing or scrubbing in the Motion Canvas editor by hand (it was only opened headlessly)
- listening to any audio

## 6. After delivery: the stock hand as the only hand

The user asked for their own stock photo hand (with its fountain pen) to be used always. The
illustrated hand was removed from the skill; `assets/hands/stock` is now the template's only hand and
the default of every theme (`theme.hand`), and the storyboard template and examples name it.
Sections 2, 3 and 4b above describe runs made with the illustrated hand before this change; the
proof-of-concept video (section 1) was rendered with the stock hand from the start.

Checked after the change:

- a brand-new project (`setup-project.mjs --example basic-drawing,hand-following-path,animated-handwriting`)
  contains only `assets/hands/stock`; its scenes, which name no hand, report `hand: stock`; stills of
  all three examples were looked at: the photo hand with its fountain pen draws and writes in each
- the proof-of-concept project measures unchanged with the hand folder renamed from `photo` to `stock`
  (6 scenes, 70.40 s); its rendered video already used this hand, so it was not rendered again

## 7. Second round (2026-11-17): the full specification

Run on the same machine. Every item below was executed; "looked at" means the image was opened.

| what | result |
|---|---|
| licences | Open Peeps: read in `@dicebear/styles` LICENSE.md and the definition's `meta` (CC0 1.0, Pablo Stanley); Tabler: LICENSE (MIT) and README; Open Doodles: CC0 on its site but no versioned package, not acquired |
| `assets.mjs add` × 33 | 8 Open Peeps (contour-trace), 25 Tabler icons (centre-line); `check --project`: 33 assets, 0 problems; 6 previewed and looked at (`preview-svg`) |
| first `check` | found a real bug: adapted files used bare `data-wash` (invalid XML in a plain parser); fixed. Also fixed: content hidden by a clip path reaching outside the viewBox (now fitted) |
| style presets | six JSON presets load as themes in a project (`scientific-illustration` used by the 720p video); `preview-svg --theme scientific-illustration` reads them |
| `check-storyboard.mjs` | the 720p plan: 4 scenes, 2 key scenes with 4 and 3 scored concepts, 0 failures, 0 warnings |
| engine additions | cross-hatch, scribble, guides, `only`, `erase` (single and several targets), `equation`, `handDebug`; all appear in the 720p video or the calibration stills |
| bugs found while building | `ink: 'var(--accent-2)'` on a sketch crashed (palette variable not resolved), fixed; `render-video --out` resolved against the shell folder, now the project; a final render with `--scale` failed its own size check, QA now receives the scale; the erase scrub tripped the hand-speed check, now exempt |
| tests | `node tests/run.mjs --project poc-720 --render`: 14 tests, 14 pass (after fixing two wrong expectations in the tests themselves: the paid-API scan matched its own pattern, and the ink threshold was too high for a line drawing) |

720p proof of concept (`examples/leaf-poc`, project `poc-720`):

| measure | value |
|---|---|
| narration | 27.165 s, synthetic (Windows speech engine, Zira), 72 words transcribed by faster-whisper on the CPU, 8 starts moved to the speech onset |
| plan | 4 scenes, 25 beats; scenes A+B (leaf, cross-section), C (process diagram), D (equation and Arabic), E (erase and redraw, stock character) |
| measure pass | 177 pen strokes; three iterations to clear pen-speed, late and exit warnings; 2 soft warnings left |
| output | 1280×720, 30 fps, H.264 yuv420p + AAC, 28.30 s, 849 frames, 6.3 MB |
| frame export | 42.9 s (19.8 frames/s) at 2/3 scale |
| encode + QA | 15.1 s encode, whole command 74 s |
| QA | 0 failures; audio offset 0 ms / 0 ms / 0 ms |
| looked at | both contact sheets (15 frames), plus frames pulled from the MP4 at the slide (8.45, 8.95), the fade (17.3, 17.9) and the erase (22.9, 23.2) |
| fixed after looking | crowded subscripts in C6H12O6 (equation spacing), the H2O label on the roots, the hand drawing during the slide and writing during the fade (cues moved after the transitions), the hand with no time to leave two scenes |
| left in | the stoma (two 30 px cells) is "rushed ×2.8", about 1,300 px/s, a normal hand speed; the sun icon "rushed ×1.8" because the light arrow follows it on the next word |
| not done | listening to the sound |

Hand calibration: a fresh project (`setup-project.mjs calib --example hand-calibration,basic-drawing`,
npm install included) measured both scenes; six stills of the calibration scene were looked at. The
anchor cross sits on the nib at the head of the ink on the line, the circle, the zigzag and the
dashes; the bounds box turns about it; the trail shows the lifted travel between strokes. The unit
test confirms in the picture itself that the tip pixel (0, 202) is opaque, is the leftmost opaque
pixel, and has clear board around it.
