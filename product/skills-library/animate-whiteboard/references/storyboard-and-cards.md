# Storyboard and cards: the contract `build_composition.py` compiles

One **card** is one board on screen. Canvas: **1080×1920** at 30 fps by default. Times are in seconds on the voice's timeline.

## storyboard.json

```json
{
  "version": 1,
  "canvas": { "format": "9:16" },
  "board": { "texture": "grain", "ink": "rough" },
  "cards": [
    { "id": "c01", "start": 0.0, "end": 7.5, "intent": "the hook: a tiny person facing a huge wall of papers" },
    { "id": "c02", "start": 7.5, "end": 18.4, "intent": "three steps as a staircase, one step per sentence" },
    { "id": "c03", "start": 18.4, "end": 26.5, "exit": "none", "intent": "the payoff: the same person, the wall now a door" }
  ]
}
```

| field | values | notes |
|---|---|---|
| `id` | letters/digits/-/_ | file is `cards/<id>.html`; prefix every element id with it |
| `start`, `end` | seconds | when the board is up. Get times from `find_words.py`. The length of the video comes from the voice, and the last board may run to the end |
| `zone` | `full` (default), `safe`, `custom` (+`bounds:{x,y,w,h}`) | the box the card's HTML fills. Leave it `full` so the board's coordinates are the canvas |
| `enter` | `none` (default) `fade` `slide-up` `slide-left` `slide-right` `scale` `mask` | how the board itself arrives. A whiteboard usually starts empty |
| `exit` | `erase` (default) `fade` `none` | `erase` wipes the board in reading direction in the last 0.4 s. Use `none` on the last board, or when the next one should cut in |
| `intent` | text | your note: the idea and the picture. It is not rendered |
| `canvas.format` | `9:16` (default) `16:9` `1:1` `4:5` | or `width` + `height`; `canvas.fps` too |
| `board.texture` | `grain` (default) `grid` `lines` `none` | the surface, in design colours |
| `board.ink` | `rough` (default) `clean` | `rough` gives the slight wobble and marker edge |
| `board.wobble` | number, default 7 | how much lines bend |
| `board.safe_area` | `reels` (9:16 default), `plain`, `none`, or `{top,bottom,left,right}` | what the `.safe` box and `--safe-*` variables use, and what `sense` measures |
| `board.tail` | seconds, default 0.6 | how long the last board holds after the voice ends |
| `board.draw_speed`, `board.write_speed` | px/s, default 900, 700 | the marker's calm speed |
| `board.pen_scale` | number, default 1 | size of the marker |

## Card fragment (`cards/<id>.html`)

```html
<style>
  /* auto-scoped to this card — write plain selectors */
  .title { position:absolute; left:var(--safe-left); right:var(--safe-right); top:320px; margin:0;
           text-align:center; font-family:var(--font-ar-heading); font-size:92px; font-weight:600; color:var(--text); }
  .label { position:absolute; font-family:var(--font-ar-body); font-size:48px; font-weight:500; color:var(--accent-1); margin:0; }
</style>
<svg class="board">
  <!-- a drawing from sketches/, each part starting on its own word -->
  <g id="c02-plant" data-sketch="plant" data-at="240 480 560" data-anim="pen-draw" data-cues='{"stem": 41, "roots": 47}'></g>
  <!-- strokes written right here, in canvas coordinates -->
  <path id="c02-arrow" data-anim="pen-draw" data-anim-word="48" stroke="var(--accent-0)" d="M640 980 C600 1000 560 1010 520 1040"/>
  <!-- soft colour under the lines -->
  <path id="c02-soil" data-anim="wash" data-anim-word="44" fill="var(--accent-3)" fill-opacity="0.7" stroke="none" d="M170 900 L920 900 L920 1240 L170 1240 Z"/>
</svg>
<h1 class="title ar" id="c02-title" data-anim="pen-write" data-anim-word="38">أجزاء النبات</h1>
<p class="label ar" id="c02-root-label" data-anim="pen-write" data-anim-word="47" style="left:660px; top:1000px;">الجذور</p>
```

`<svg class="board">` fills the card; it gets a `viewBox` the size of the card by itself, so its coordinates are canvas pixels when the zone is `full`. It sets round caps, 7 px lines in `--text` and no fill, and each stroke can override those. Stack several boards' worth of ideas with several cards, not with more z-index.

Rules the builder enforces (errors) or flags (warnings):

- No `<script>`, no `on…=` handlers, no `http(s)://` in src/href/url(). Assets go in `public/` (logos via `fetch_logo.py`) and are referenced with relative paths.
- Every element with `data-anim` has a unique `id`, prefixed with the card id.
- Colours and fonts come from design variables. A hex value outside the palette is flagged.
- Arabic text inside an element with `class="ar"` (or `dir="rtl"`/`lang="ar"`). See the Arabic reference.
- Don't put `@keyframes` or CSS transitions in cards. They don't seek, so renders would be wrong. Use `data-anim` instead.
- Don't put `@font-face` in cards. Fonts belong to the design system.
- SVG `<text>` inside a `pen-draw` has no strokes to follow. Words go in HTML with `pen-write`.

Sizes at 1080×1920: headings 72–120 px, body 44–56 px, labels ≥ 36 px. Phones are small: when in doubt, make it bigger and say less. The usable area in 9:16 is x 70–940, y 270–1440. Fill it: a drawing with lots of unused board around it looks timid.

### Timing

- `data-anim-word="<i>"` starts it as word *i* is spoken. **Prefer this.** It's the whole point. Get *i* from `find_words.py` or `transcript.txt`. Drawings start exactly on the word (`data-anim-lead` starts earlier, in seconds); other animations fire 0.12 s early.
- `data-anim-at="0.4"` gives seconds after the card's `start`.
- `data-anim-follow` starts a marker piece right after the marker's previous piece (washes don't count).
- `data-anim-duration` sets the time. Without it, `pen-draw` and `pen-write` use a steady hand speed from the real length. On a `<g data-sketch>` with parts, it is the time for the whole drawing, shared by length. `data-anim-lead` works on sketches too.

### The marker's kinds

| kind | for | extra attributes |
|---|---|---|
| `pen-draw` | a `<path>`, any SVG shape, or a `<g>` / `<svg>` of them, drawn in file order | `data-sketch` + `data-at` + `data-cues` for a drawing from a file |
| `pen-write` | words in HTML, in any language, one line or several | `data-anim-from="rtl"\|"ltr"` overrides the writing direction; by default it follows the text |
| `wash` | soft colour blooming out from the middle of a shape, with no marker | put it under the lines, and give it `stroke="none"` |

### Other kinds (from animate, no marker)

Use these for accents, such as a number counting up or a logo landing. They need the same id rules, and the extra attributes are `data-anim-duration`, `data-anim-ease`, `data-anim-stagger`.

| kind | for | extra attributes |
|---|---|---|
| `fade-in` / `fade-out` | anything | — |
| `slide-in` | blocks, list items | `data-anim-from` = `auto`, left/right/top/bottom; `data-anim-distance` |
| `scale-pop` | logos, chips, icons, numbers | — |
| `blur-in` | titles (Arabic-safe) | — |
| `mask-reveal` | titles, lines, images (Arabic-safe) | `data-anim-from` auto/left/right/top/bottom |
| `words` | titles word by word (Arabic-safe) | each word as `<span class="w">`. Add `data-word="<i>"` **and an id** on each span to sync every word to speech |
| `chars` / `typewriter` | **Latin only** | each letter as `<span class="char">`. Forbidden on Arabic |
| `count-up` | numbers | `data-anim-to-value` (required), `data-anim-from-value`, `data-anim-format` (`.0f` `.1f` `,d`), `data-anim-prefix`, `data-anim-suffix`, `data-anim-digits="arabic"` for ٠١٢ |
| `draw-path` | SVG lines with no marker following | on a `<path>`/`<line>` or an `<svg>`/`<g>` |
| `grow-x` / `grow-y` | bars, underlines, progress | `data-anim-from="right"` grows from the right (use it in RTL) |
| `highlight` | marker sweep behind a key word | element needs `class="hl"`. Colour: `style="--hl-color: var(--accent-3)"` |
| `morph-to` | anything else | `data-anim-props='{"scale":1.1,"color":"var(--accent-2)"}'` |
| `float` | gentle idle bob | `data-anim-duration` = period |

Elements without `data-anim` are on the board as soon as it appears, which is rarely what a whiteboard wants.

## Editable controls

The video opens in an editor (HyperFrames Studio, SYRA Studio) where a person can change parts of a board without code: its words, a colour, a size. You declare which parts with `data-control`; `build_composition.py` (`scripts/controls.py`) turns them into the composition's variables and enforces the limits.

Give every board the controls a person would reach for: the words of each title or label, the colour of its key text, and the size of its main group. Decorative parts need none.

| attribute | meaning |
|---|---|
| `data-control="text color size"` | which controls this element has (any of the three) |
| `data-control-label="Title"` | the name a person sees (default: from the id) |
| `data-control-color="--accent-0"` | colour: the design-system token it starts as (required). The person picks from the design system's colours only |
| `data-control-prop="color"` | colour: which property — `color` (default), `background-color`, `fill`, `stroke`, `border-color` |
| `data-control-size="0.8 1.25"` | size: smallest and largest scale (default 0.8–1.25; allowed 0.5–2) |
| `data-control-maxlength="40"` | text: longest text a person may type (default 1.5× the current text) |

The build refuses what can't work, so plan the markup for it:

- **text** goes on an element that holds plain text only: no child elements, and no `words`, `chars`, `typewriter` or `count-up` on it. `pen-write` is fine.
- **color** must not be on a property that an animation on the same element tweens.
- **size** must not be on an element with its own `data-anim`. Wrap the animated element and put the size control on the wrapper, and give the wrapper the group's box (`position` / `left` / `top` / `width`), since it scales around its own centre. For drawings, don't resize the `svg.board` or its groups: skip the size control, or wrap the whole board in a full-size `<div style="position:absolute;inset:0">` and put it there, so the whole board scales together. Colour controls work on a drawing's `<g>` with `data-control-prop="stroke"`.

Check the limits before the final render, then build normally:

```
python <SKILL>/scripts/build_composition.py <workdir> --controls max
python <SKILL>/scripts/render.py <workdir> --check-only
python <SKILL>/scripts/build_composition.py <workdir>
```

`render.py` refuses to render a `--controls` build.
