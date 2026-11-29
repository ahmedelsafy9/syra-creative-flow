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

## This video's style (`src/styles/<name>.json`): made from scratch, never repeated

Every video gets its own style, designed from its script. A style file is data: it `extends` a theme
(usually `editorial`, as a base for the values it does not set), overrides engine values under `theme`
(paper, palette, line width, wobble, speeds, fonts) and carries the art-direction rules under
`direction` (surface, line, colour meanings, typography, texture, which stock fits). It is marked
`"origin": "this-video"` and named in the storyboard's `"style"` and in every design's `"theme"`.

- **No reuse.** The skill ships no presets for projects. `references/style-examples/` shows the format with six
  example values (scientific illustration, technical sketch, coloured pencil, ink and watercolour, minimalist
  diagram, editorial night); they count as already used.
- **Check it:** `style-check.mjs <project>` fails a style that is not marked as made for this video, a built-in
  theme, or a style too close to any earlier video's: the same paper and ink, three or more accents within
  ΔE 12 on a similar paper, or the same font pairing on a similar paper. The history lives outside the skill in
  `~/.claude/motion-whiteboard-styles.json`; `produce.mjs` records the style once the master passes validation.
- **Vary all of it:** the surface (kraft, cream, chalk-dark, graph, newsprint, blueprint), the ink colour and
  weight, the accent meanings, the type pairing (`add-font.mjs`, free @fontsource families such as Lalezar, Aref
  Ruqaa, Reem Kufi, El Messiri, Tajawal, Amiri, Changa, Lemonada, Marhey, Rakkas), the texture and the motif.

The **identity** of a video (its style, the stock hand with its pen, the palette meaning, the transition
language) stays fixed; a scene may change its **treatment** (diagram, cards, character scene, metaphor) within
it. Write both in the storyboard (`direction.identity`, per-scene `treatment`).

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
