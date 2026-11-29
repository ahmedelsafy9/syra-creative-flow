# Art direction

One look for the whole video: paper, ink, accents, line weight, how loose the hand is, how it
writes. Choose it once (`"style"` in `src/storyboard.json`), then hold it in every scene.

## Themes (`src/wb/theme.ts`)

| name | look | use for |
|---|---|---|
| `editorial` (default) | warm off-white paper, confident near-black line, terracotta / teal / mustard / indigo accents, slight wobble | premium explainers, product and brand stories |
| `minimal` | pure white, one thick marker, a single red accent, print lettering | classic whiteboard, fast lessons |
| `ink` | white paper, thinner black line, saturated accents | detailed illustration with colour pops |
| `sketchbook` | cream ruled paper, soft brown line, looser hand | personal, reflective, notebook feel |
| `technical` | grid paper, navy line, steady hand, print lettering | educational diagrams, processes, science |
| `blueprint` | white line on deep blue, grid, drafting capitals, almost ruler-straight | architecture, engineering, systems |

`editorial` is the look of the rendered proof-of-concept. The other five were checked on stills
(a title, a sketch, a formula and an Arabic line each): they share the engine and differ in values
only. Look at stills of your own content before committing a whole video to one, especially
`blueprint`, where sketch washes written for light paper can go muddy on the dark ground.

Override single values without inventing a new theme:

```ts
new Whiteboard(view, {scene: 'intro', theme: {name: 'editorial', lineWidth: 6, palette: {'accent-0': '#B5121B'}}});
```

To make a brand look, add an entry to `themes` in the project's `src/wb/theme.ts` and name it in
the storyboard. Keep ink-on-paper contrast high and never use a pale accent for text.

## Style presets (`src/styles/*.json`): the hybrid system

A preset is data: it `extends` a theme (or another preset), overrides engine values under `theme`
(palette, line width, wobble, speeds, paper, fonts) and carries the art-direction rules under
`direction` (what it suits, line, shading, texture, complexity, typography, handwriting, animation,
composition, compatible asset kinds and styles). The engine reads `theme`; you read `direction` when
planning and drawing. Name a preset in the storyboard's `"style"` exactly like a theme.

| preset | extends | for |
|---|---|---|
| `scientific-illustration` | editorial | biology, botany, anatomy, earth science: fine steady line, hatching for form, washes under the line, print labels with leaders |
| `technical-sketch` | technical | physics, engineering, mechanisms, geometry: pencil guides then ink, cross-hatched sections, tech lettering |
| `colored-pencil` | sketchbook | children, stories, everyday life: soft graphite line, colour scribbled in |
| `ink-watercolor` | ink | geography, history, culture: loose ink, washes at 0.25–0.45 opacity |
| `minimalist-diagram` | minimal | processes, comparisons, frameworks, maths |
| `editorial-night` | editorial | serious and emotional subjects: ivory line on navy, amber light, red danger |

The **identity** of a video (the preset's line and lettering, the stock hand with its pen, the
palette meaning, the transition language) stays fixed; a scene may change its **treatment**
(diagram, cutaway, character scene, equation) within it. Write both in the storyboard
(`direction.identity`, per-scene `treatment`). To add a preset, copy one of the JSON files, change
`name` (= file name) and the values; `setup-project.mjs --update-lib` adds new skill presets to old
projects without touching the project's own.

## Colour with meaning

Decide what each accent means and write it in the storyboard (`direction.palette`). Typical:
`accent-0` the subject or the problem (warm), `accent-1` the answer or growth (cool/green),
`accent-2` light, highlight, attention (yellow), `accent-3` structure, secondary information (blue),
`accent-4` soft fills. `muted` is pencil: guides, "not this", quiet labels. `surface` is the paper
colour, used to fill shapes that hide what is behind them.

In sketches write colours as variables with nothing hard-coded: `stroke="var(--accent-1)"`. The
same drawing then works in every theme.

## Line

- One weight for the main line (`theme.lineWidth`, 5 px on a 1920 board in `editorial`), a lighter
  one for details inside shapes, a heavier one only for emphasis. Sketch stroke widths scale with
  the drawing: a sketch drawn 600 units wide with 6-unit lines, placed 900 px wide, has 9 px lines.
  Keep the result between about 3 and 9 px; use `weight` on `wb.sketch` to correct a small or large
  placement.
- Wobble is set by the theme (`wobble`, px). It bends lines the way a hand does and keeps joins
  joined. Do not add jitter of your own on top.
- Colour arrives after line: washes sit under the strokes and soak in as a part is finished. A wash
  at 0.25–0.45 opacity reads as marker tint on light paper; 0.7–0.9 as solid colour.
- Shade with hatching (`data-hatch`) rather than grey fills when you want the drawn feel.

## Lettering

| voice | how | where |
|---|---|---|
| `hand` | single-line font, traced | body labels, captions (the default) |
| `print` | single-line font, traced | technical labels, formulas |
| `script` | single-line cursive, traced | a hero word, a signature flourish |
| `tech` | single-line drafting hand, traced | blueprint / technical themes |
| display (`family: 'Caveat'`) | real font, revealed along the ink | titles that need weight |
| Arabic (`Playpen Sans Arabic`, `Cairo`) | real font, revealed right to left | all Arabic text |

Use two voices per video, three at most: one for titles, one for labels. Sizes on a 1920×1080
board: titles 110–160, labels 60–90, nothing under 48. Single-line fonts look lighter than their
size suggests: go up a step.

## The hand

The hand is always `stock`: the user's own photographed hand holding its fountain pen. It is the
default in every project and every theme, and it is the user's standing choice: do not replace it
with a drawn hand, another photo or a generated one unless the user asks for that in so many words.
Keep it for the whole video. Its size is set in `assets/hands/stock/hand.json` (`scale`); use
`handScale` on a scene only when a composition really needs it, and keep the hand between roughly
a quarter and a third of the frame height.

Its forearm is short: when the hand works in the upper left of the board the faded end of the arm
is inside the frame. Compose with that in mind (hero drawings centre or right, or let the hand
enter low), or hide the hand for a piece that sits in the far upper left (`hand: false`).

## Consistency checklist

- The same character has the same proportions, hair and clothes colour in every scene: reuse the
  sketch file, or copy its head and body paths.
- The same object is the same sketch at a different size, not a redraw.
- Accents mean the same thing everywhere.
- Margins, title position and label size repeat from board to board.
