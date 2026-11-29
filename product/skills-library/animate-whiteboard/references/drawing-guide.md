# Drawing guide: making sketches a marker can draw

You write the drawings yourself, as SVG. They are fresh for each video by default, and that is where a video gets its character. This guide covers the craft that makes them read well, not rules about what to draw.

## Start from the idea

Before drawing, answer two questions:

1. **What should the viewer understand in the half second after this is finished?** Draw that, and leave out the rest.
2. **Is a picture of the thing the best picture?** "Saving money over time" could be a piggy bank, but a small plant growing out of a stack of coins says more. Literal is right for factual diagrams (parts of a plant). Metaphor is usually better for ideas.

Vary across a video: a diagram, then a small character, then one huge object, then a scene. A little humour is welcome where the voice allows it. A video whose drawings are all the same size, centred, with a label underneath, feels like a template.

## How a marker draws

The marker reveals each stroke along its path, in file order. So:

- **Draw the centre line of each stroke, never an outline around it.** A line from A to B is one path. Tracing around a shape's edge is how a stencil looks; a hand just draws the line.
- **Write the strokes in the order a person would.** Big shape first, then details. Top to bottom, the way you'd sketch it. A long continuous line is more satisfying to watch than many short ones.
- **Path direction is pen direction.** A circle starts near the top and goes round, slightly overlapping its start, like a real hand.
- **Fewer, longer strokes.** Most good drawings take 5–25 strokes. Past about 60, the marker has to rush or the drawing takes too long.

## Looking hand-drawn

The builder adds a slight wobble and rough ink edge, so you don't need to fake noise, but the shapes themselves must feel drawn:

- Prefer curves (`C`, `S`, `Q`) with slightly uneven control points over perfect geometry. A straight line can bow a little.
- Let lines overshoot or not quite meet. An imperfect join looks human.
- Skip `<rect>` and exact `<circle>` when the shape is the subject. Use `path` so it has character. Exact shapes are fine for quick diagram parts.
- Round caps and joins are the default.

## The file

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500" fill="none"
     stroke="var(--text, #222)" stroke-width="8" stroke-linecap="round" stroke-linejoin="round">
  <g data-part="stem" stroke="var(--accent-1, #2a9d8f)">
    <path d="M200 344 C196 280 210 220 198 150"/>
  </g>
  <g data-part="roots" stroke="var(--accent-0, #e4572e)">
    <path d="M200 346 C198 384 204 416 196 460"/>
  </g>
</svg>
```

- `viewBox` is your own drawing space. Any size works; 400–600 units across is comfortable, with a stroke width of about 6–10 in that space. The stroke scales with the drawing, so a drawing placed at half size has lines half as thick.
- Colours are design variables with a fallback for viewing on its own: `var(--accent-0, #e4572e)`. Line style set on the `<svg>` applies to the whole drawing, a `<g>` or a stroke can override it, and the same attributes on the board's `<g data-sketch>` override the file, so one drawing can appear in another colour.
- `data-part` groups are pieces that can each start on their own word. Use them whenever the voice names parts one by one.
- Paths, lines, circles, ellipses, polylines and rects can all be drawn. `<text>`, `<image>`, `<style>`, `<use>` and scripts can't. Words go in HTML on the board with `pen-write`.
- Colour fills belong in a separate shape with `data-anim="wash"`, placed under the lines. A stroke that has its own `fill` still works (the fill fades in as the stroke finishes), but it reads less like a marker, so use it sparingly. How strong a wash should be depends on the board: a thin colour on a dark board goes muddy, so try 0.6–0.9 there and 0.25–0.4 on a light one, and look.

## Placing it on a board

Inside `<svg class="board">`, whose coordinates are the canvas (1080×1920 in 9:16):

```html
<g id="c02-plant" data-sketch="plant" data-at="240 430 560" data-anim="pen-draw"
   data-cues='{"stem": 41, "roots": 47}'></g>
```

- `data-at="x y width"` puts the drawing's top-left at x, y, scaled to that width.
- `data-cues` starts parts on word indices. A part with no cue follows the marker's previous piece. The group's own `data-anim-word` starts the first part, and `data-anim-lead` applies to every part with a cue.
- `data-anim-duration` on the group is the time for the whole drawing, shared out among its parts by length.
- A drawing that needs arrows or labels tied to the composition can be written straight in the board's `<svg>` in canvas coordinates, with no file. That's normal.

## Timing

Without `data-anim-duration`, the marker draws at a steady hand speed, based on the real length of the lines. A part that follows another takes at least 0.12 s, and a piece starting on its own word at least 0.25 s, so a drawing cut into many tiny parts takes longer than its lines suggest. Give a big drawing room: if its next word comes too soon, it gets rushed to finish, and `sense` tells you. The cure is usually to cue parts to several words, simplify the drawing, start it earlier with `data-anim-lead`, or move the next cue. `board.draw_speed` changes the speed for the whole video.

There is one marker. Two things can't be drawn at once. When cues collide, the earlier drawing finishes faster, leaving the pen time to cross the board, and the later one waits up to half a second if the first would otherwise look flung.

## Look, then fix

`python <SKILL>/scripts/sketch.py preview <workdir> <name> …` shows each drawing at 1/3, 2/3 and finished. Look at it honestly:

- Can a stranger name it in a second, at phone size?
- At 1/3, is the viewer already curious, or is it just scattered bits?
- Are the proportions right, and do the lines connect where they should? SVG written blind often has a stray line, an eye outside a face or a leaf floating off a stem.
- Do facts hold up? A heart's chambers, the order of planets and which way a river flows matter. If you can't verify something, tell the user.

Redraw rather than patch when the overall shape is wrong. Two or three passes per important drawing is normal.

## The library

`<SKILL>/library/sketches/` holds a few style pieces and any drawings the user chose to keep. `sketch.py library` lists them. Read a couple to get the hand: line weight, level of detail, how parts are split. Then draw your own for this video, even when the library has something close, unless it truly fits or the user asked for it. The build report counts fresh and library drawings, and warns when a video leans on the library.

After a render, if a drawing turned out well and could serve again, offer it to the user. `sketch.py keep <file.svg>` adds it to the library, and only with their yes.
