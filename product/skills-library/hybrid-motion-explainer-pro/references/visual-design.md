# Visual design: from concept to an approved still (whiteboard mode)

A scene is designed as a still before it moves. The design file is the composition; the keyframe
is the proof. Gate C passes only when someone has looked at the keyframe and written down what
they saw (`produce.mjs approve <scene> --gate C --note "..."`).

## This video's style comes first

Every video is styled from scratch, from its script: never reuse an earlier video's style or a
shipped example.
- Write it to `src/styles/<name>.json` with `"origin": "this-video"` (format: `references/style-examples/`).
- Name it in the storyboard (`style`) and in every design (`theme`).
- Decide:
  - **the surface:** the paper colour, and a texture such as kraft, cream, chalk-dark, graph or newsprint;
  - **the ink:** its colour, line weight and wobble;
  - **the accents:** what each colour means;
  - **the fonts:** one display face for the words that hit, and one handwriting face for labels (`add-font.mjs`);
  - **recurring motifs.**
- Check that it is new with `style-check.mjs <project>`. It fails when the paper and ink, three accents, or the font pairing repeat an earlier video on a similar paper.
- Vary the dimensions together: a new paper with the same fonts and accents is not a new style.

## The design checklist (every scene)

1. **Composition sketch:** in `composition`, one or two sentences: the focal point, what leads the eye there, and what stays empty.
2. **Visual keyframe:** the `keyframe` time, chosen when the picture is complete; `produce.mjs keyframes` renders it.
3. **Layer plan:** `layers` in back-to-front order (the stacking). The pen order comes from the motion file, not from this order.
4. **Every layer is something the hand can put down:** `sketch`, `image`, `handwrite`, `kinetic`, `equation`, or a painted `rect` / `ellipse` / `path` / `shadow` / `glow` / `cone`. Everything is on the board (no depth planes).
5. **Assets:** every `image` layer and every stock sketch is registered in `assets.json` with its licence.
6. **Typography:** the style's fonts. Text is at least 44 px at 1080p.
7. **Motion-safe frame:** important layers stay 40 px inside the frame, with the camera's travel taken into account.
8. **Pen budget:** add up the pen time of the layers against the words they belong to (`motion-grammar.md`) before drawing anything big.

## Composition principles

- **One focal subject per moment:** the camera and the order of drawing point at it.
- **Reading direction:** for Arabic, a sequence reads right to left and the first item sits on the right. The hand comes from the right, so leave room for it.
- **Text is part of the picture:** labels sit next to what they name, and key words are written larger and in the harm or highlight colour.
- **Cards and panels** (painted `rect`s) organise a list on one board; the camera visits them.
- **Stock pictures keep their own colours and shapes:** the pen traces and paints them as they are. Choose ones whose flat style suits the paper.
- **Negative space is a choice.** A full board should still have one quiet area.
- **Consistency:** the same character looks the same everywhere, and the palette keeps its meanings.

## Texture recipes

| effect | how |
|---|---|
| paper fibre | `paper` effect under the board (multiply, 0.3 to 0.6) |
| film look | `grain` effect (0.03 to 0.06), light `vignette` (0.15 to 0.3) in the paper's dark tone |
| a pool of light or a shadow on the board | `glow`, `cone`, `shadow` layers, painted in by the pen |

## Gate C failure signs (redesign, do not excuse)

- the subject does not read at thumbnail size;
- text over a busy area;
- two scenes in a row with the same layout;
- a primitive stand-in (rectangles, circles) where an illustration was planned;
- characters that change style between scenes;
- a picture that looks redrawn when a stock picture was intended: use the stock picture itself, traced and painted.
