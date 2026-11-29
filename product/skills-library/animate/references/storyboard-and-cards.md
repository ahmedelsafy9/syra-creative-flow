# Storyboard and cards: the contract `build_composition.py` compiles

Canvas: **1920×1080**, 30 fps (or 24/60 if the cut is). Times are in seconds on the cut's timeline.

## storyboard.json

```json
{
  "version": 1,
  "video": {
    "punch_in": true,
    "punch_scale": 1.12,
    "object_position": "auto",
    "zooms": [{ "start": 41.2, "end": 44.0, "scale": 1.15 }]
  },
  "cards": [
    { "id": "c01", "start": 0.6, "end": 4.2, "layout": "full", "zone": "lower-third-right",
      "enter": "slide-up", "intent": "topic title: the AI workflow" },
    { "id": "c02", "start": 6.8, "end": 18.4, "layout": "panel", "enter": "fade",
      "intent": "3 tools named + 40% time saved" },
    { "id": "c03", "start": 22.0, "end": 26.5, "layout": "full", "zone": "side",
      "intent": "dashboard -> export, 2 steps" }
  ]
}
```

| field | values | notes |
|---|---|---|
| `id` | letters/digits/-/_ | file is `cards/<id>.html`; prefix every element id with it |
| `start`, `end` | seconds | the card's on-screen window. Get times from `find_words.py`. Start ~0.2 s before the first cue word |
| `layout` | `full` \| `panel` | `panel` = talent in a framed panel on the right (x 1008–1872), graphic area on the left (48,48, 912×984). `full` = talent full-bleed, card in a zone |
| `zone` (full only) | `side`, `side-left`, `side-right`, `lower-third`, `lower-third-left`, `lower-third-right`, `top-left`, `top-right`, `center`, `full-overlay`, `custom` (+`bounds:{x,y,w,h}`) | `side` = the side away from the face (from face.json). The builder warns when a zone overlaps the face/shoulders |
| `enter` | `fade` `slide-up` `slide-left` `slide-right` `scale` `mask` `none` | how the whole card arrives. Exit is always a 0.3 s fade ending at `end` |
| `video_box` (panel only, optional) | `{x,y,w,h,radius}` | re-hang the talent tile: a different panel geometry for this card. Must stay on the right half. Consecutive panel cards with different boxes make the tile glide between them (0.8 s) — use it for chapter changes (portrait tile, square "box", full panel) |
| `bounds` (panel, optional) | `{x,y,w,h}` | card box for a panel card (default: the area left of the tile). Use `{0,0,1920,1080}` when graphics must interact with the tile edge |
| `exit` | `fade` (default) \| `none` | `none` = no host fade at `end` (fade elements yourself with `fade-out`). Required for cards using `mix-blend-mode`: an animating host opacity isolates the blend |
| `intent` | text | your note: what the card says and why. It is not rendered |
| `video.punch_in` | bool | alternates 1.0 / `punch_scale` zoom at each jump cut (in full layout only), centred on the face |
| `video.zooms` | list | slow push-ins for emphasis moments (in full layout only) |

The builder handles track indices, the video moving between full and panel (0.6 s, merged when panel cards are < 1.6 s apart), card enter and exit, and the composition length (always equal to the cut).

Zone pixel boxes (1920×1080): side-left 64,120 780×840 · side-right 1076,120 780×840 · lower-third 96,772 1728×236 · lower-third-left 96,772 900×236 · lower-third-right 924,772 900×236 · top-left 64,56 640×240 · top-right 1216,56 640×240 · center 360,200 1200×680. The card's HTML fills its box. Position things inside it with CSS.

### Choosing layouts (montage feel)

- **Hook / personal statement / joke** → `full`, a small title in the lower third or no card at all.
- **Explaining, listing, comparing, numbers, multi-step** → `panel` with a rich card: a list that builds item by item, a diagram, a stat with count-up, logos in a row.
- **A tool or brand named in passing** → `full` with a logo chip in `top-left`/`top-right` or `side`, for 1.5–3 s.
- **Key phrase** → `full` with a big kinetic title on the far side from the face, or `lower-third`.
- Alternate between them. Two `panel` stretches back to back should be merged into one longer panel whose content changes, which means two cards with no gap. Don't let the layout bounce.
- Leave some sentences with no card at all. Rhythm matters more than coverage.

## Card fragment (`cards/<id>.html`)

```html
<style>
  /* auto-scoped to this card — write plain selectors */
  .wrap { width:100%; height:100%; display:flex; flex-direction:column; justify-content:center; gap:36px; padding:56px; }
  .kicker { font-family:var(--font-body); font-size:30px; color:var(--accent-1); }
  .title { font-family:var(--font-heading); font-size:96px; font-weight:800; line-height:1.05; color:var(--text); margin:0; }
  .row { display:flex; gap:28px; align-items:center; }
  .chip { background:var(--surface); border-radius:var(--radius-card); box-shadow:var(--shadow); padding:22px; }
  .chip img { width:96px; height:96px; object-fit:contain; display:block; }
  .stat { font-family:var(--font-heading); font-size:180px; font-weight:800; color:var(--accent-2); line-height:1; }
</style>
<div class="wrap">
  <div class="kicker ar" id="c02-kicker" data-anim="fade-in" data-anim-at="0.1">الأدوات اللي بنستخدمها</div>
  <div class="row">
    <div class="chip" id="c02-claude" data-anim="scale-pop" data-anim-word="212"><img src="logos/claude.svg" alt=""></div>
    <div class="chip" id="c02-gpt" data-anim="scale-pop" data-anim-word="219"><img src="logos/chatgpt.svg" alt=""></div>
  </div>
  <div class="stat" id="c02-num" data-anim="count-up" data-anim-to-value="40" data-anim-suffix="%" data-anim-word="231">0%</div>
  <div class="title ar" id="c02-line" data-anim="words" data-anim-word="233">
    <span class="w">من</span> <span class="w hl" id="c02-hl" data-anim="highlight" data-anim-word="234">الوقت</span>
  </div>
</div>
```

Rules the builder enforces (errors) or flags (warnings):

- No `<script>`, no `on…=` handlers, no `http(s)://` in src/href/url(). Assets go in `public/` (logos via `fetch_logo.py`) and are referenced with relative paths.
- Every element with `data-anim` has a unique `id`, prefixed with the card id.
- Colours and fonts come from design variables. A hex value outside the palette is flagged.
- Arabic text inside an element with `class="ar"` (or `dir="rtl"`/`lang="ar"`). See the Arabic reference.
- Don't put `@keyframes` or CSS transitions in cards. They don't seek, so renders would be wrong. Use `data-anim` instead.
- Don't put `@font-face` in cards. Fonts belong to the design system.

### Timing an animation

- `data-anim-word="<i>"` starts it as word *i* is spoken (it fires 0.12 s early; change that with `data-anim-lead`). **Prefer this.** It is what makes graphics "appear as I say the words". Get *i* from `find_words.py` or `transcript.txt`.
- `data-anim-at="0.4"` gives seconds after the card's `start`.
- `data-anim-duration` (default from the design's motion), `data-anim-ease` (GSAP ease), `data-anim-stagger`.

### data-anim kinds

| kind | for | extra attributes |
|---|---|---|
| `fade-in` / `fade-out` | anything | — |
| `slide-in` | blocks, list items | `data-anim-from` = `auto` (Latin→from left, Arabic→from right), left/right/top/bottom; `data-anim-distance` |
| `scale-pop` | logos, chips, icons, numbers | — |
| `blur-in` | titles (Arabic-safe) | — |
| `mask-reveal` | titles, lines, images (Arabic-safe) | `data-anim-from` auto/left/right/top/bottom |
| `words` | titles word by word (Arabic-safe) | each word as `<span class="w">`. Add `data-word="<i>"` **and an id** on each span to sync every word to speech |
| `chars` / `typewriter` | **Latin only** | each letter as `<span class="char">`. Forbidden on Arabic |
| `count-up` | numbers | `data-anim-to-value` (required), `data-anim-from-value`, `data-anim-format` (`.0f` `.1f` `,d`), `data-anim-prefix`, `data-anim-suffix`, `data-anim-digits="arabic"` for ٠١٢ |
| `draw-path` | SVG lines, arrows, underlines, diagram edges | on a `<path>`/`<line>` or an `<svg>`/`<g>` (draws all children, staggered) |
| `grow-x` / `grow-y` | bars, underlines, progress | `data-anim-from="right"` grows from the right (use it in RTL) |
| `highlight` | marker sweep behind a key word | element needs `class="hl"`. Colour: `style="--hl-color: var(--accent-3)"` |
| `morph-to` | anything else | `data-anim-props='{"scale":1.1,"color":"var(--accent-2)"}'` |
| `float` | gentle idle bob for a hero element | `data-anim-duration` = period |

Elements without `data-anim` are visible as soon as the card enters. Make sure something shows at once, or start the card later; the builder warns about empty cards.

## Editable controls

The video opens in an editor (HyperFrames Studio, SYRA Studio) where a person can change parts of a card without code: its words, a colour, a size. You declare which parts with `data-control`; `build_composition.py` (`scripts/controls.py`) turns them into the composition's variables and enforces the limits.

Give every card the controls a person would reach for: the words of each title or label, the colour of its key text or accent shape, and the size of the card's main group. Decorative parts need none. Every element with its own text, and every `img` / `svg` / `video`, is selectable anyway: the build gives it a stable id (`<card id>-t1`, …) when it has none, and makes it clickable.

| attribute | meaning |
|---|---|
| `data-control="text color size"` | which controls this element has (any of the three) |
| `data-control-label="Title"` | the name a person sees (default: from the id) |
| `data-control-color="--accent-0"` | colour: the design-system token it starts as (required). The person picks from the design system's colours only |
| `data-control-prop="color"` | colour: which property — `color` (default), `background-color`, `fill`, `stroke`, `border-color` |
| `data-control-size="0.8 1.25"` | size: smallest and largest scale (default 0.8–1.25; allowed 0.5–2) |
| `data-control-maxlength="40"` | text: longest text a person may type (default 1.5× the current text) |

The build refuses what can't work, so plan the markup for it:

- **text** goes on an element that holds plain text only: no child elements, and no `words`, `chars`, `typewriter` or `count-up` on it (they rewrite or split the text).
- **color** must not be on a property that an animation on the same element tweens (a `morph-to` of `color`, say). Animate something else, or put the control on a wrapper.
- **size** must not be on an element GSAP animates (any `data-anim`, a word or letter span, or a descendant of a `data-anim-targets`): GSAP resets the CSS scale of every element it animates. Wrap the animated element and put the size control on the wrapper. It scales around its own centre, so give the wrapper the group's box: move the group's `position` / `left` / `top` / `width` onto the wrapper (a wrapper around an absolutely positioned child has no size of its own and would scale around the wrong point).

Check the limits before the final render: build with every control at its maximum, run the check, and look at the snapshots for text that overflows its card or covers the face. Then build normally:

```
python <SKILL>/scripts/build_composition.py <workdir> --controls max
python <SKILL>/scripts/render.py <workdir> --check-only
python <SKILL>/scripts/build_composition.py <workdir>
```

`render.py` refuses to render a `--controls` build.

## Card ideas that read as "edited", not "slides"

- **Kinetic title**: 2–5 words, `words` synced to speech, plus a `grow-x` underline in an accent colour.
- **Logo chip row**: real logos in surface chips with `scale-pop`, each synced to its name.
- **Stat hit**: a huge number with `count-up` on the spoken number, plus a one-line caption.
- **Build-up list**: 3–4 items, each `slide-in` on its cue word, with numbered bullets in accent circles.
- **Mini diagram**: boxes plus `draw-path` arrows (A → B → C), each box on its cue.
- **Before/after or vs.**: two columns, a `mask-reveal` on each, and a divider that `grow-y`s.
- **Quote / key sentence**: big text with one `highlight` word.
- **Lower-third name tag**: the talent's name and title on first appearance (ask the user for them once).

Hold a card no longer than the idea lasts. Past ~8 s, reveal something new inside it (the next list item, the next arrow) so it stays alive.
