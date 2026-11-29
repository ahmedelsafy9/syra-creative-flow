# Scene architecture: project, storyboard, scene API

## The project

```
<project>/
  package.json  vite.config.ts  tsconfig.json     Motion Canvas 3.17 + Vite 5
  render.html   tools/harness.ts                  the page the render scripts drive (do not edit)
  src/
    project.ts          the scenes, in playing order
    storyboard.json     the plan: scenes on the audio timeline and their beats
    fonts.ts            CSS imports of the fonts reveal-mode writing uses
    scenes/<id>.tsx     one file per scene
    sketches/*.svg      the drawings (imported with ?raw)
    wb/                 the drawing engine (copied from the skill; refresh with setup-project --update-lib)
  assets/hands/<name>/  hand pictures + hand.json
  audio/                narration.*, audio.json, words.json, transcript.txt, mix.wav
  output/               sense.json, stills/, <name>_vN.mp4, _sheet.png, _qa.json
```

`npm start` in the project opens the Motion Canvas editor (http://localhost:9000) for scrubbing
with sound. The scripts never need it.

## storyboard.json

```json
{
  "version": 1,
  "style": "editorial",
  "hand": "stock",
  "canvas": {"width": 1920, "height": 1080, "fps": 30},
  "audio": {"narration": "audio/narration.wav", "duration": 68.56, "tail": 1.8},
  "direction": {"message": "...", "metaphor": "...", "palette": "...", "recurring": "..."},
  "scenes": [
    {"id": "office", "start": 19.5, "end": 33.9,
     "title": "A complex illustration", "intent": "...", "composition": "...",
     "beats": [
       {"id": "desk", "word": 42, "note": "a desk"},
       {"id": "lamp", "at": 26.1},
       {"id": "person", "word": 55, "lead": 0.2}
     ]}
  ]
}
```

| field | meaning |
|---|---|
| `style` | theme name (`references/art-direction.md`) |
| `hand` | hand folder in `assets/hands`, or `false` |
| `canvas` | size and frame rate. 1920×1080 @ 30 is the default; any size works (`1080×1920` for vertical) |
| `audio.narration` | path inside the project; `duration` is informative; `tail` documents the hold after the voice |
| `scenes[].start/end` | seconds on the audio timeline. Scenes must be contiguous: each starts where the one before ends. The last one ends at narration length + tail |
| `beats[].word` | index into `audio/words.json`: the beat is that word's start |
| `beats[].at` | seconds on the audio timeline |
| `beats[].lead` | start this many seconds earlier |
| `direction`, `title`, `intent`, `composition`, `note` | your notes; not rendered, but they are the plan: keep them true |

Scenes read their start, length and beats from this file, and the scene clock follows the video's
own frame clock, so a scene always starts exactly where the storyboard says and timing errors never
add up from scene to scene. `render-video.mjs --check-only` fails loudly if a scene does not.

A project without narration can skip the storyboard: `new Whiteboard(view, {duration: 8})` and cues
in seconds from the scene start (the examples are written this way).

## The scene API (`src/wb`)

```ts
const wb = new Whiteboard(view, {scene: 'office'});   // options: scene, theme, hand, handScale, duration, seed
... declarations ...
yield* wb.play();                                       // or: yield* all(slideTransition(Direction.Right, 0.7), wb.play());
```

Coordinates are board pixels, origin top-left. Declare pen pieces in the order they are drawn.
Every call returns an `Item` (`.box`, `.start`, `.end`) usable as the target of later calls.

### Cues

`at` (and the values in `cues`) accept: a beat id `'desk'`; seconds on the scene clock `2.5`;
`wb.after(item, 0.2)` (after that piece ends); `wb.with(item, 0.5)` (after that piece starts);
`wb.cue('desk') + 0.4` (arithmetic on a beat); or nothing: the piece follows the one before it.

### What goes on the board

| call | what |
|---|---|
| `wb.sketch(svg, {x, y, width, cues?, at?, speed?, duration?, ink?, weight?, wobble?, drawn?, only?})` | a drawing from a sketch file. `cues: {part: cue}` per `data-part`. `drawn: true`: already on the board. `only: ['part', ...]`: place just those parts, so one drawing can be split into calls with different options (one part `parallel`, another later) at the same position |
| `wb.draw(d \| d[], {color?, lineWidth?, dash?, fill?, wobble?, ...})` | strokes from SVG path data in board coordinates, one per subpath |
| `wb.write(text, {x, y, size, mode?, font?, family?, weight?, color?, align?, dir?, maxWidth?, lineHeight?, lineWidth?, cues?, slant?})` | words. `y` is the first baseline. `font`: stroke font; `family`: CSS family (forces reveal mode) |
| `wb.underline(target, {double?, rtl?, gap?})` `wb.frame(target, {pad?, radius?})` `wb.ring(target, {pad?, round?})` `wb.strike(target)` | hand-drawn marks around an earlier piece (or a `{x,y,w,h}` box) |
| `wb.highlight(target, {color?, lineWidth?, rtl?})` | a highlighter swipe under a piece |
| `wb.equation('6CO_2 + 6H_2O -> C_6H_{12}O_6 + 6O_2', {x, y, size, align?, font?, color?})` | a formula written by the pen in a stroke font: `_x` `_{xy}` subscript, `^x` `^{xy}` superscript, `->` a drawn arrow |
| `wb.arrow([x1,y1], [x2,y2], {bend?, head?})` | a curved arrow |
| `wb.erase(item \| items, {at, duration?, rows?})` | the hand scrubs across the pieces and they fade under the strokes; declare the replacement after it (erase and redraw) |
| `wb.fade(items \| 'all', {at, duration?, to?})` | fade pieces out (or to an opacity) |
| `wb.morph(from, to, {at, duration?})` | the lines of one piece flow into another (declare both first; `to` with `parallel: true`) |
| `wb.look({at, duration?, x?, y?, zoom?})` | camera: centre the frame on a board point and/or zoom |
| `wb.at(cue, () => generator)` | run any Motion Canvas animation at a cue |

Board options: `new Whiteboard(view, {scene, theme?, hand?, handScale?, handDebug?, duration?, seed?})`.
`handDebug: true` draws the calibration overlay (picture bounds, pen-tip anchor = rotation origin,
the tip's recent path); see `examples/hand-calibration`.

Common options on every piece: `at`, `duration` (total seconds), `speed` (factor), `hand: false`
(ink without the hand), `parallel: true` (no pen at all; plays alongside), `layer: 'under'`, `id`.

Path helpers for `wb.draw`: `arrowPath`, `underlinePath`, `framePath`, `ringPath`, `tickPath`,
`crossPath` (`src/wb/shapes.ts`).

### Playing

`wb.play()` runs to the end of the scene (storyboard length, or the last stroke plus a hold when
there is no length). `wb.play(4)` / `wb.play('beat')` stops there, so you can interleave your own
Motion Canvas code:

```ts
yield* wb.play('reveal');
yield* someNode().scale(1.2, 0.4);     // any Motion Canvas animation
yield* wb.play();
```

Anything you add yourself goes into `wb.world` (it then moves with the camera) or straight on `view`.

### Transitions between scenes

Start every scene after the first with a transition so nothing cuts:
`slideTransition(Direction.Left | Right | Top | Bottom, 0.7)`, `fadeTransition(0.6)`,
`zoomInTransition(area, 0.6)`; run it together with the clock: `yield* all(transition, wb.play())`.
The outgoing scene is frozen on its last frame during the transition, so let its hand leave first:
end the last stroke about 0.8 s before the scene ends. Do not start a beat inside the transition.

## One pen: how time is shared

Pieces are scheduled once, before the first frame. A piece with a cue starts on it; one without
follows the piece before it after a short flight. If the pen is still busy when a cue arrives, the
earlier piece is compressed (never beyond a hand's top speed, `maxSpeed`) and, if that is not
enough, the new piece waits. `output/sense.json` records the outcome for every piece (cue, start,
end, delay, rushed, strokes, length, speed) and each stroke's times. Tune with: beat times and
`lead`, `speed`, `duration`, `data-speed`, simpler drawings, or a longer scene.

Pen constants live in `src/wb/schedule.ts → defaultPen` (fly speed, top speed, idle time before the
hand leaves, enter/exit time) and hand speeds in the theme (`drawSpeed`, `writeSpeed`).
