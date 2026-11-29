# Motion grammar (whiteboard mode)

The motion director works from the approved design and the narration. It decides when the hand puts
each element on the board, what happens to it afterwards, where the camera looks and how a scene
gives way to the next. It writes `src/motion/<scene>.motion.json`; `templates/motion-blueprint.json`
lists every field.

## The one rule

**Every element arrives through the stock hand's pen, in sight, on its word.** Each layer has exactly
one pen event. A layer that is already on the board from the previous scene is marked `carried: true`
in the design and gets no pen event. Nothing fades, slides, pops or grows into existence. `enter`,
`emit` and `reveal` do not exist here, and `produce.mjs check` fails a plan that uses them.

| pen action | layer types | what the viewer sees |
|---|---|---|
| `draw` | `sketch` | the pen draws the line art stroke by stroke in drawing order; washes soak in when their lines close |
| `write` | `handwrite`, `equation` | the hand writes the line (Arabic as whole words, never split letters) |
| `type` | `kinetic` | the hand writes the words one by one; `sync: [first, last]` puts each on its spoken word |
| `paint` | `image` | with `trace: true` (SVG) the pen first outlines every shape in ink (`traceDuration`), then paints the picture in under the tip (`duration`); the outline melts into the picture. Without `trace`, or for PNG/WebP/JPG, it paints it in directly |
| `paint` | `rect`, `ellipse`, `path`, `shadow`, `glow`, `cone` | the pen sweeps back and forth and the colour appears exactly where it has passed |

## Timing

- **Times are narration times:** a number is seconds on the narration; `{"word": i, "lead": 0.1, "offset": 0.3}` is a spoken word.
  - A pen event lands on the word that names it, or 0.1 to 0.2 s before it.
- **One pen.** Two things are never drawn at once. Plan the pen like a timeline: each piece needs its time, and the hand needs time to travel between pieces.
- **The hand's speed limit** is about 4,000 px of ink per second. Typical needs:
  - a Tabler-style icon at 300 px: 0.4 to 0.6 s;
  - an Open Peeps figure at 200 to 280 px: 0.9 to 1.5 s;
  - a traced emoji or illustration at 300 px: 0.8 to 1.2 s of outline, then 0.4 s of paint;
  - a painted card: 0.4 s;
  - a written word: 0.25 to 0.5 s.
- **The hand must leave:** keep at least 0.6 s between the last pen piece and the end of the scene.
- **Pen errors stop the render:** late, rushed, faster than a hand, still drawing at the end, no time to leave, declared out of order. Fix by moving the cue (`lead`, `offset`), giving the piece `duration`, drawing it smaller, simplifying the drawing, or moving the scene boundary into a pause of the voice. `render-video.mjs --check-only` measures all of this in seconds.
- **Kinetic text:** set `breaks` (word indexes) so a line break falls before a word with time in front of it: the hand travels back across the line there. Set `duration` (per word) when the default would make a short word look rushed.
- **Long spoken stretches need a meaningful change** every 2 to 4 s: a new piece drawn, a camera move, an emphasis.

## After the pen

| action | targets | use |
|---|---|---|
| `emphasize` (`style`: ring or `underline`, `word`) | kinetic words | the pen circles or underlines the key word |
| `erase` | any layer | the hand scrubs it out (erase and redraw) |
| `move` `{to: {x, y}}`, `scale`, `rotate`, `fade`, `blur`, `brightness` | pictures and painted areas | staging, dimming, focus |
| `pulse`, `shake`, `float` | pictures and painted areas | emphasis, impact, life |
| `exit` | any layer | fade it away when the board needs the space |

Line art and handwriting stay where the pen put them. To move something, make it a picture or a painted area.

**Easing names:** `linear`, `inQuad`, `outQuad`, `inOutQuad`, `inCubic`, `outCubic`, `inOutCubic`,
`outQuart`, `inOutQuart`, `outExpo`, `inOutSine`, `outSine`, `inBack`, `outBack`, `inOutBack`,
`anticipate`, `outElastic`, `step`.

## Camera

- **Camera keys** `{time, duration, x, y, zoom, easing}` look at a part of a big board.
  - Push in on the piece the hand is about to draw.
  - Travel from card to card along the argument (right to left for Arabic).
  - Pull back when the last piece is done, so the whole board reads as one picture.
- **Finish every move before the scene ends**, and do not travel fast under dense text.
- **Screen `shake`** is for impacts only, 0.3 to 0.6 s.

## Transitions: a new sheet

| `transition_in` | meaning |
|---|---|
| none | the first scene, or the same sheet continuing |
| `slide-left` / `slide-right` / `slide-up` | the next sheet slides in (use in reading direction) |
| `fade` | time passes, the mood changes |
| `zoom-in` / `zoom-out` with `area` | into or out of a detail |

Do not use the same transition three times in a row.

## Avoid

- an element with no pen event, or with two;
- drawing so fast the hand looks flung, or so slow the drawing lags behind the voice;
- a camera move that ends after the cut;
- the hand covering the word being spoken for long: place pieces so the hand moves away from what matters.
