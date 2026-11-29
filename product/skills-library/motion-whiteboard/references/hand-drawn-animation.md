# Hand-drawn animation: drawings, the hand, handwriting

## Drawings a pen can draw

You write the illustrations yourself as SVG, fresh for each video. The engine reveals each stroke
along its own length, in file order, with the pen tip on the end of the line.

### How a pen draws

- **Centre lines, never outlines of lines.** A line from A to B is one path. Tracing around the
  edge of a thick shape looks like a stencil.
- **The order a person would use.** Big shape first, then what sits on it, then details. Top to
  bottom, in reading direction. One long continuous line is better to watch than ten short ones.
- **Path direction is pen direction.** `<circle>` and `<ellipse>` start at the top and go round;
  `<rect>` starts at the top-left and goes clockwise. For a `<path>`, you decide.
- **Fewer, longer strokes.** A good object is 5–25 strokes; a full scene 60–120. Past that the pen
  has to rush or the scene needs more voice.
- **Let it look drawn.** Prefer curves with slightly uneven control points over perfect geometry;
  let lines overshoot a corner or not quite close. The theme adds the wobble; do not fake noise.

### The sketch file

`templates/illustration-template/sketch.svg` is an annotated example. In short:

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 480" fill="none"
     stroke="var(--text)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">
  <g data-part="mug">
    <path data-wash fill="var(--accent-4)" fill-opacity="0.8" stroke="none" d="..."/>
    <path d="M150 170 C154 290 176 370 214 404 L326 404"/>
  </g>
  <g data-part="steam" stroke="var(--accent-0)" data-speed="1.4"> ... </g>
</svg>
```

| in the file | effect |
|---|---|
| `viewBox` | your own drawing space; the scene scales it (`width`) and stroke widths scale with it |
| `var(--text)` `--muted` `--surface` `--bg` `--stroke` `--accent-0..4` | theme colours; `var(--x, #fallback)` also works |
| `data-part="name"` | a piece that can start on its own cue. Parts are drawn in file order |
| `data-wash` | colour with no pen. Put it earlier in the file than the lines it sits under. It soaks in when the lines of its own part are finished; a part made only of washes soaks in on the part's cue |
| `fill` on a stroked shape | fades in as the outline closes. `fill="var(--surface)"` hides what is behind (later shapes cover earlier ones, as in any SVG) |
| `data-hatch="45 10"` | fill by quick pen hatching (angle in degrees, gap in sketch units) instead of flat colour |
| `data-hatch="45 10 cross"` | cross-hatching: a second, lighter pass at right angles (or name the second angle: `"45 10 -20"`). For the deepest shadow or a cut section |
| `data-scribble="30 14 18"` | scribble / marker colouring: the fill colour laid in by one back-and-forth pen line (angle, gap, line width; width defaults to 1.3 × gap so the strokes overlap). With `fill-opacity` below 1 the strokes layer like pencil or marker. Use it as progressive colouring on its own beat (`only: ['colour']`) |
| `data-guide` | a light pencil construction line (muted colour, thin, drawn twice as fast) that fades out once the whole drawing is finished: sketch-to-final. Put guides first in the file |
| `data-speed="1.6"` | this shape or group is drawn faster (details) or slower (<1) |
| `data-pause="0.3"` | wait before this shape |
| `data-nohand` | drawn stroke by stroke with the hand out of the way |
| `transform`, `opacity`, `stroke-dasharray`, inline `style` | supported |

Drawable: `path` (all commands), `line`, `polyline`, `polygon`, `rect`, `circle`, `ellipse`.
A path with several subpaths (`M … M …`) is one stroke per subpath, in order.
Not drawable, and skipped: `text`, `image`, `use`, `style`, gradients, filters (`assets.mjs adapt`
inlines `use` and drops the rest for stock files). Words are written in
the scene with `wb.write`. Class-based CSS is not read: put attributes on the elements or groups.

### Techniques and when to use them

| technique | how | when |
|---|---|---|
| progressive line drawing | any stroked shape, in file order | always: outlines, then inner detail |
| layered build | `data-part` + `cues`, or several `wb.sketch(svg, {only: ['part']})` calls with their own options | a complex illustration explained part by part |
| sketch-to-final | `data-guide` shapes | technical and scientific drawings: the layout appears in pencil, the ink follows |
| hatching / cross-hatching | `data-hatch` | form and shadow in a line style; cross-hatch for cut sections |
| scribble fill, progressive colouring | `data-scribble` with a translucent fill | colouring-in as its own moment, children's and pencil styles |
| washes | `data-wash` | watercolour-like colour soaking in after the line |
| detail reveal | the detail part with `parallel: true` | many tiny repeated marks (cells, dots, stars) that a pen would take too long to draw |
| self-building layer | a whole sketch with `parallel: true` | a subject the narration does not talk about yet, while the hand annotates (the plant in a process diagram) |
| erase and redraw | `wb.erase(item \| items, {at})`, then declare the new drawing | a transition inside one board, or correcting an idea ("not this, this") |
| morph | `wb.morph(a, b, {at})` | one thing turning into another |
| stock asset | `assets.mjs use <id> <project> --as name`, then `wb.sketch` | a character or object the library already has in a compatible style |

A filled shape has no centre line. Stock line art made of thin filled shapes (Open Peeps) is
**traced along its contours** after `assets.mjs adapt`: the pen runs round each filled shape, the
fill soaks in, colour areas become washes. It looks drawn, but the pen travels both edges of every
line; say so if asked. Truly flat silhouettes and raster images cannot be drawn by a pen: reveal them
(`parallel`) or redraw them as a sketch.

### Look, then fix

`node <SKILL>/scripts/preview-svg.mjs <project> src/sketches/x.svg` shows the finished drawing on the
theme's paper. Look honestly: can a stranger name it in a second? Are the proportions right? Is
there a stray line, an eye outside the face, a leaf off its stem? Do the facts hold (a heart's
chambers, a circuit's direction)? Redraw when the overall shape is wrong; two or three passes per
important drawing is normal. Stroke order and speed are then checked on stills of the scene.

### Timing a drawing

Without a duration the pen moves at the theme's calm speed over the real length of the lines
(`drawSpeed`, px/s), with a short lift between strokes. `speed: 1.5` on the scene call scales a
whole sketch; `duration` fixes its total time; `data-speed` scales single shapes. When a later cue
arrives early the piece before it finishes faster (up to a limit a hand could manage) and the
report says "rushed"; when even that is not enough the new piece waits and the report says "late".
The cures: cue parts to several words, simplify, start earlier (`lead` on the beat), or move the
next beat.

## The hand

Motion Canvas has no hand. This skill pins a picture of one to the pen tip:

- **Position.** The pen tip is exactly on the end of the stroke being revealed (the same polyline
  is used for the ink and for the tip, so they cannot drift apart).
- **Rotation.** Two parts. *Swing*: the hand turns as it crosses the board, the way a forearm
  pivots at an elbow below and to the right of the frame. *Lean*: a few degrees into fast sideways
  movement, averaged over a moment so it never twitches. A hand does not spin to follow every curve,
  and neither does this one.
- **Lifts.** Between strokes the pen rises (the picture shifts up, grows slightly, its shadow
  separates) and travels to the next start. With a second `lift` pose the picture cross-fades to it.
- **Entering and leaving.** The hand slides in from below-right just before the first stroke, leaves
  when nothing is drawn for a while (`idleOut`, 1.5 s), and comes back for the next piece.
- **Right to left.** Arabic is written from the right; the hand simply follows the ink.

What it is not: a 3D or articulated hand. Fingers do not move, and the wrist does not flex. With
one pose this reads as a steady drawing hand; with a `lift` pose it reads a little more alive.
Both poses and full photographic hands come from the asset pipeline in
`templates/hand-animation-template/README.md` (`scripts/prepare-hand.mjs`).

Options: `"hand": "name"` in the storyboard for the video, `{hand: 'name' | false, handScale: 0.9}`
on a scene, `hand: false` on a piece (ink without the hand), `parallel: true` on a piece (no pen at
all: it plays alongside), `drawn: true` on a sketch (already there).

## Handwriting

Two honest mechanisms, chosen per piece of text (`mode: 'auto'` picks for you):

### Stroke mode: the pen really writes

The text is set in a **single-line font**: every letter is a centre line, so the pen traces it the
way a hand would, letter by letter, with lifts between strokes. Fonts in `src/wb/fonts/`:
`hand` (casual), `print` (clean), `script` (cursive), `tech` (drafting) — the EMS single-line fonts
(SIL OFL) — and `greek` (Hershey, for α β π Σ …). Add others with `scripts/convert-stroke-font.mjs`.

Covers Latin letters incl. Western European accents, digits, punctuation and simple maths:
`x^2`, `x^{10}`, `a_i`, `a_{ij}`, `× ÷ ± °`, Greek letters typed as themselves. Fractions, roots
and large operators are not typeset: draw them as paths, or build them from several `write` calls.
`cues: {2: 'beat'}` starts the third word on its own beat.

Text with any letter the font lacks (Arabic, CJK, emoji) is refused in stroke mode with a clear
error; in `auto` mode it goes to reveal mode.

### Reveal mode: any font, any script

The browser sets the text in a real font (loaded in `src/fonts.ts`), which is what makes complex
scripts correct. The rendered ink is scanned column by column; the text is then uncovered in writing
direction while the pen tip rides the actual ink, up and down over the letters, lifting over gaps.
Lines wrap between words only.

It is a reveal, not a stroke-by-stroke trace: a letter appears as the pen passes over it, not in
the order a calligrapher would form it. At writing speed, with the pen on the ink, it reads as
writing; frame by frame it is a wipe.

### Arabic

Arabic is written in reveal mode, always. That is deliberate:

- Shaping, joining, ligatures and right-to-left order are done by the browser's text engine, so
  letters are never isolated, split or reversed. The text is never cut into letters.
- The reveal runs right to left, the pen rides the ink, underlines can run `rtl: true`.
- Mixed Arabic and English in one line is laid out by the same engine (bidi); the reveal follows
  the base direction of the line. For a long English phrase inside Arabic, write it as its own piece.
- Use the speaker's own words and dialect on screen; do not translate their English terms.
- Fonts: `Playpen Sans Arabic` (handwritten feel, the default) and `Cairo` are installed; add more
  in `src/fonts.ts`. If a font fails to load the scene reports it; never accept a fallback silently.
- Give Arabic more room: about +10–15% size and line height 1.5 (the default for RTL text).

True stroke-order Arabic handwriting would need a single-line Arabic font with contextual forms and
a shaping engine feeding it. That does not exist in this skill; it is listed under limitations.
Check every Arabic frame on the contact sheet: joined letters, first word on the right, nothing
clipped above or below the line.
