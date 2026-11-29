# Cards: the motion-graphics contract

Read `motion-craft.md` first: it sets the bar every beat has to clear. This file is only the contract.

A motion-graphics beat is `cards/<beat id>.html`: an optional `<style>` plus markup, drawn on the full
**1080×1920** frame from the beat's start to its end. `build_reel.py` scopes the CSS to the card,
compiles every `data-anim-*` into one seekable timeline, and checks the rules below. How a card looks
and moves is yours to design for its line. This file only defines the contract.

## The frame

- **Safe area** (`config.json → safe`): x 60–960, y 220–1500. The platform's buttons, caption and
  username cover everything else. Text must stay inside. Imagery may bleed to the edges.
  `qa_reel.py` checks every visible line of card text, every 0.25 s.
- The stage behind a card is the brand black. A card may cover it with anything in the palette. The host
  is visible exactly for the beat (plus `overlap`), with a hard cut at both ends unless the card designs
  its own transition.
- Readable on a phone: no text smaller than about 28 px. There is no upper limit.

## Brand variables (the only colours and fonts)

- Colours: `var(--bg) --surface --text --silver --muted --glow --line`, plus `var(--accent)` (the
  reel's secondary colour if the user asked for one, else silver). A hex value outside the palette
  is flagged.
- Fonts: `var(--font-display)` (Latin + Arabic fallback), `var(--font-mono)`, `var(--font-arabic)`. Any
  other `font-family` is flagged.
- `var(--light)` is the reel's light value (0–1), for designs that should respond to it.
- The logo belongs to the ending only. Inside beats, a card never shows the brand's name or mark when
  `show_brand` is false (the build blocks it). Your own images or SVG go in `public/` with relative paths.

## Rules the build enforces

- No `<script>`, no inline handlers, no remote URLs. Assets go in `public/` with relative paths.
- Every element with `data-anim` has an id starting with the beat id (`b04-title`), unique in the reel.
- No CSS `@keyframes` or transitions: they don't seek. Motion is `data-anim` only.
- **Never put a CSS transform (`transform`, `translate`, `scale`, `rotate`) on an element that a
  `data-anim` moves.** GSAP replaces it and the result is wrong. Give the start state with
  `data-anim-from-props` instead.
- Arabic text sits in an element with `class="ar"` (RTL). Never split Arabic into letters
  (`chars` / `typewriter`), and never letter-space it.

## Timing a motion

- `data-anim-word="<i>"` starts it as word *i* is spoken (on the re-timed transcript; 0.12 s early,
  change it with `data-anim-lead`).
- `data-anim-at="<s>"` starts it s seconds after the card appears.
- `data-anim-duration`, `data-anim-ease` (any GSAP ease), `data-anim-stagger`.

## Motion kinds

These are primitives, not looks. Combine them, nest wrappers, and design with them.

| kind | does | extra attributes |
|---|---|---|
| `fade-in` / `fade-out` | opacity | |
| `slide-in` | moves in from a side | `data-anim-from` (auto/left/right/top/bottom), `data-anim-distance` |
| `scale-pop` | grows in from 0.6 | |
| `blur-in` | sharpens in | |
| `mask-reveal` | uncovers from a side | `data-anim-from` |
| `words` | word by word | each word `<span class="w">`, optionally `data-word="<i>"` + an id per word to sync each |
| `chars` / `typewriter` | letter by letter (Latin only) | each letter `<span class="char">` |
| `count-up` | a number counts | `data-anim-to-value`, `-from-value`, `-format` (`.0f` `.1f` `,d`), `-prefix`, `-suffix`, `-digits="arabic"` |
| `draw-path` | strokes an SVG path or all paths in a group | |
| `grow-x` / `grow-y` | scales a bar from one edge | `data-anim-from="right"` |
| `highlight` | sweeps a marker behind text (`class="hl"`) | `style="--hl-color: var(--accent)"` |
| `morph-to` | **the general instrument**: tweens any property GSAP can (transforms incl. 3D, `clipPath`, `filter`, colours, SVG attributes) | `data-anim-props='{...}'`; `data-anim-from-props='{...}'` (a start state held from the card's first frame); `data-anim-keys='[{...},{...}]'` (stages, each with its own props and optional `duration`); `data-anim-targets=".sel"` (animate these descendants instead) with `data-anim-stagger` = seconds or a GSAP stagger object (`{"each":0.04,"from":"center"}`, `"random"`, `"edges"`, `"grid":[r,c]`); `data-anim-repeat="n"` + `data-anim-yoyo="true"` |
| `float` | a slow idle drift | `data-anim-duration` = period |

One element carries one `data-anim`. For two motions on one thing, wrap it and animate the wrapper.

## Editable controls

The reel opens in an editor (HyperFrames Studio, SYRA Studio) where a person can change parts of a card
without code: its words, a colour, a size. You declare which parts with `data-control`; `build_reel.py`
(`scripts/controls.py`) turns them into the composition's variables and enforces the limits.

Give every card the controls a person would reach for: the words of each headline or label, the colour of
its key text or accent shape, and the size of the card's main group. Decorative parts need none. Every
element with its own text, and every `img` / `svg` / `video`, is selectable anyway: the build gives it a
stable id (`<beat id>-t1`, …) when it has none, and makes it clickable.

| attribute | meaning |
|---|---|
| `data-control="text color size"` | which controls this element has (any of the three) |
| `data-control-label="Title"` | the name a person sees (default: from the id) |
| `data-control-color="--silver"` | colour: the palette token it starts as (required). The person picks from the brand palette only |
| `data-control-prop="color"` | colour: which property — `color` (default), `background-color`, `fill`, `stroke`, `border-color` |
| `data-control-size="0.8 1.25"` | size: smallest and largest scale (default 0.8–1.25; allowed 0.5–2) |
| `data-control-maxlength="40"` | text: longest text a person may type (default 1.5× the current text) |

The build refuses what can't work, so plan the markup for it:

- **text** goes on an element that holds plain text only: no child elements, and no `words`, `chars`,
  `typewriter` or `count-up` on it (they rewrite or split the text).
- **color** must not be on a property that an animation on the same element tweens (a `morph-to` of
  `color`, say). Animate something else, or put the control on a wrapper.
- **size** must not be on an element GSAP animates (any `data-anim`, a word or letter span, or a
  descendant of a `data-anim-targets`): GSAP resets the CSS scale of every element it animates. Wrap the
  animated element and put the size control on the wrapper. It scales around its own centre, so give the wrapper the group's box: move the group's `position` / `left` / `top` / `width` onto the wrapper (a wrapper around an absolutely positioned child has no size of its own and would scale around the wrong point).

Check the limits: after the draft passes, build once with every control at its maximum and run the
safe-zone check, then fix any line it reports (a smaller `max`, a lower `maxlength`, or more room):

```
python <SKILL>/scripts/build_reel.py <reel> --draft --controls max
python <SKILL>/scripts/qa_reel.py <reel>
```

The next normal build (any `autopilot.py` step) puts the defaults back. `render.py` refuses a `--controls`
build.

## Overlays on AI beats

`cards/<ai beat id>.html` is drawn over that beat's footage, transparent except for what it draws. Text
over footage needs separation from the picture (a shadow, a scrim, a position on calm ground), and the
same safe area applies.
