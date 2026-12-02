# Storyboard and cards: the contract `build_composition.py` compiles

Canvas: **1920×1080**, 30 fps. Times are in seconds on the **master timeline** (`prepare.py`): the voiceover shifted
by the style's intro, the same seconds as `transcript.json`, the user's notes and SYRA Studio. `chrome.json` says
where the intro, the body and the outro sit; scenes belong in the body.

## storyboard.json

```json
{
  "version": 1,
  "chrome": { "fields": { "course_title": "Delivering with Voice and Body Language", "lesson_label": "Lesson 2 of 12",
                          "lesson_title": "Projection Without Shouting", "next_label": "Next lesson",
                          "next_title": "Pace and Pauses That Help People Follow" } },
  "cards": [
    { "id": "s01", "start": 4.1, "end": 11.6, "enter": "fade", "intent": "the question the lesson answers" },
    { "id": "s02", "start": 11.6, "end": 24.0, "enter": "mask", "intent": "voice level vs room size: three rooms, a meter that rises" },
    { "id": "s03", "start": 24.0, "end": 29.5, "zone": "lower-third", "enter": "fade", "intent": "a term defined" }
  ]
}
```

| field | values | notes |
|---|---|---|
| `chrome.fields` | object | the words the style's frame shows (`{{name}}` in its intro/outro/overlay; `style.json → fields` lists them). The build refuses a frame whose field is missing |
| `id` | letters/digits/-/_ | file is `cards/<id>.html`; prefix every element id with it. `background`, `intro`, `outro` and `overlay` are the style's own |
| `start`, `end` | seconds | the scene's on-screen window. Get times from `find_words.py`. Start ~0.2 s before the first cue word |
| `zone` | `full` (default), `left`, `right`, `lower-third`, `top-left`, `top-right`, `center`, `custom` (+`bounds:{x,y,w,h}`) | where the card's box sits. Most scenes are `full` and lay themselves out inside; a smaller zone is for something that sits over another scene |
| `enter` | `fade` `scale` `mask` `none`, and `slide-up` `slide-left` `slide-right` for boxes with room to move | how the whole card arrives. A slide on a full-frame card moves it off the canvas: the build refuses it. Exit is always a 0.3 s fade ending at `end` |
| `exit` | `fade` (default) \| `none` | `none` = no host fade at `end` (fade elements yourself with `fade-out`, or let the next scene cover it). Required for cards using `mix-blend-mode`: an animating host opacity isolates the blend |
| `intent` | text | your note: what the scene shows and why. It is not rendered |

Zone pixel boxes (1920×1080): left 64,120 780×840 · right 1076,120 780×840 · lower-third 96,772 1728×236 · top-left
64,56 640×240 · top-right 1216,56 640×240 · center 360,200 1200×680. The card's HTML fills its box. Position things
inside it with CSS.

The builder places the style's background under every scene and its overlay (the logo) over them, plays the intro
and the outro, handles track indices and z-order, and keeps the composition exactly as long as the master timeline.
Two cards can overlap in time (a `lower-third` over a `full` scene): the later one is in front.

### Scenes, one after another

- Every moment of the body has a designed scene; the build warns at more than 3 s of bare background. Scenes usually
  meet edge to edge (one's `end` is the next one's `start`).
- A scene is one idea. When the narration moves to the next idea, the scene changes. When it stays on one idea for a
  long time, reveal something new inside the scene every few seconds.
- How a scene arrives and leaves is part of the style (`style.md` → Motion). A cut on a strong beat, a mask wipe, a
  zoom into a detail of the last scene… pick what the style allows and what the moment wants.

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
- Don't put `@font-face` in cards. Fonts belong to the style.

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
| `data-control-color="--accent-0"` | colour: the style's token it starts as (required). The person picks from the style's colours only |
| `data-control-prop="color"` | colour: which property — `color` (default), `background-color`, `fill`, `stroke`, `border-color` |
| `data-control-size="0.8 1.25"` | size: smallest and largest scale (default 0.8–1.25; allowed 0.5–2) |
| `data-control-maxlength="40"` | text: longest text a person may type (default 1.5× the current text) |

The build refuses what can't work, so plan the markup for it:

- **text** goes on an element that holds plain text only: no child elements, and no `words`, `chars`, `typewriter` or `count-up` on it (they rewrite or split the text).
- **color** must not be on a property that an animation on the same element tweens (a `morph-to` of `color`, say). Animate something else, or put the control on a wrapper.
- **size** must not be on an element GSAP animates (any `data-anim`, a word or letter span, or a descendant of a `data-anim-targets`): GSAP resets the CSS scale of every element it animates. Wrap the animated element and put the size control on the wrapper. It scales around its own centre, so give the wrapper the group's box: move the group's `position` / `left` / `top` / `width` onto the wrapper (a wrapper around an absolutely positioned child has no size of its own and would scale around the wrong point).

Check the limits before the final render: build with every control at its maximum, run the check, and look at the snapshots for text that overflows its card or runs into the logo. Then build normally:

```
python <SKILL>/scripts/build_composition.py <workdir> --controls max
python <SKILL>/scripts/render.py <workdir> --check-only
python <SKILL>/scripts/build_composition.py <workdir>
```

`render.py` refuses to render a `--controls` build.

## Ways to show an idea (not templates)

The forms educational motion graphics reach for. Use them as a vocabulary, in the style's language, and combine them;
never as a layout to copy from video to video.

- **A figure that matters**: one huge number with `count-up` on the spoken number, its unit and year, and what it
  means in one line. Compare it to something people know.
- **Change over time**: a line or bars that grow (`draw-path`, `grow-y`) along a timeline, the years landing as they
  are said.
- **Place**: a map or outline in SVG that draws itself, a region that fills, a pin that lands, distances that measure.
- **Process**: steps that build one by one, with `draw-path` arrows between them, each on its cue word.
- **Comparison**: two sides that split the frame (before/after, wrong/right, cost/benefit), revealed in turn.
- **Parts of a whole**: a shape divided into its shares, each share named as it is said.
- **A key term**: the term, big, with one short definition, and a `highlight` on the word that carries it.
- **A quote or a source**: the words, who said it, when, set apart from the narration's own scenes.
- **Organisations and projects**: their real logos (`fetch_logo.py`), never redrawn.
- **A do and a don't**: the same moment shown twice, wrong then right (or side by side), the difference marked.
- **A person in a room**: a simple figure or a seen-from-above room plan (where to stand, where the eyes go, how far
  the voice carries), drawn in SVG in the course's language. Same figure, same room across the course.
- **A checklist**: items that tick as they are said; the course's checklist can grow from lesson to lesson.
- **A worked example**: a script, a slide or a plan on screen, marked up as the narrator walks through it.

Hold a scene no longer than its idea lasts. Past ~8 s, reveal something new inside it so it stays alive.
