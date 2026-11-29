# Techniques: building freestyle scenes in the animate-whiteboard engine

Everything here was learned by building and rendering real videos. Read it before the first card.

## Contents
1. The three ways things appear
2. Depth and lighting on a flat board
3. Camera: wrappers, pans, tilts, parallax
4. GSAP pitfalls that silently break a scene
5. The pen's pace
6. Text: chapter titles, chips, hero words
7. Object motion: falling, tipping, flying away, rising walls
8. Card hygiene

## 1. The three ways things appear

| kind | use for | note |
|---|---|---|
| `pen-draw` | line art the hand draws: outlines, characters, props | a stroke's own `fill` fades in **to full opacity** as it finishes; `fill-opacity` is ignored |
| `wash` | soft colour areas, floor shadows, solid silhouettes | blooms out as a growing **circle**; with blur or big areas the circle edge shows while it grows |
| `fade-in` / `fade-out` | light changes, smoke, dimming, glows, anything translucent or blurred | plain opacity tween, keeps `fill-opacity`; best for lighting |
| `scale-pop` | chips, numbered cards, snapshots | no pen; a lively pop |
| `blur-in` | chapter titles | elegant, no pen |
| `grow-y` / `grow-x` | walls rising, bars, a pop-up card unfolding | scales from the bottom/side |

Translucent things (smoke, shadows cast on a wall, light beams, a dimmed room) are `fade-in` shapes with
`fill-opacity` and often `style="filter:blur(…px)"`. Never rely on a pen-drawn fill being translucent.

An element **without** `data-anim` is visible from the first frame of the card, including during the pan that
brings the card in. Use that on purpose for the set (walls, sky, floor, vignette), so the scene arrives already lit.
But a prop's shadow, dots on a domino or a passenger in an elevator left static will show *before* their drawing:
give them `fade-in` on the same word as the drawing.

## 2. Depth and lighting on a flat board

- **Gradients**: `<defs>` with `linearGradient`/`radialGradient`, `stop-color="var(--accent-N)"`. Give each gradient
  an id prefixed with the card id **and different from any element id** (`c08-burstg` for a gradient used by
  `#c08-burst`); a clash fails the build.
- **Ground contact**: a blurred dark ellipse under every standing figure and object (ambient occlusion).
- **Vignette**: a full-frame rect with a radial gradient, transparent centre to ink at the edges (~0.5 opacity).
- **Light**: a blurred, low-opacity polygon (a window shaft, a lamp cone, a beam through a door) with `fade-in`;
  turn it off with a `fade-out` wrapper `<g>` around it.
- **Night / mood change**: a full-frame rect in the ink colour at 0.15-0.3 `fade-in` over a few seconds.
- **Layers**: background (sky, wall), midground (props, people), foreground (closest objects), each its own
  full-frame div holding its own `<svg class="board">`; later in the DOM is in front.

## 3. Camera: wrappers, pans, tilts, parallax

A camera move is a `data-anim="morph-to"` on a full-frame wrapper div; the pen follows because it reads every
stroke's real screen position each frame.

```html
<div class="layer" id="c01-cam" data-anim="morph-to" data-anim-word="12" data-anim-duration="6"
     data-anim-props='{"scale":1.1}'> … <svg class="board">…</svg> … </div>
```
with `.layer { position:absolute; left:0; top:0; width:1920px; height:1080px; transform-origin:1200px 320px; }`
(the origin is the point the camera pushes toward).

- **Parallax**: several layers, same origin, different end scales (bg 1.08, mid 1.15, fg 1.3).
- **Pull-back reveal / starting zoomed**: put the starting zoom on a **static outer wrapper** and animate the
  inner one back down: outer `style="transform:scale(1.4)"`, inner `{"scale":0.7143}` (1/1.4). Both get the same
  `transform-origin`. (`scripts/wrapcam.py` does this rewrite for you.)
- **In-scene pan across a wide set** (two or three "stations" side by side): a world div twice or three times the
  frame width, placed with **`left:-1920px`** (not a CSS transform), and animated with a **positive** `x`
  (`{"x":1920}`). For a third station, nest a second wrapper inside with its own `x`.
- **Tilt down a tall set**: a world div `height:2160px` holding an svg with `viewBox="0 0 1920 2160"` and
  `style="height:2160px"`, animated with `{"y":-1080}`.
- **Two moves on one thing** (pull back, then push in): nest two wrappers, one move each.
- Moves read best at 1.2-2.5 s for transitions and 5-20 s for slow drifts; the default ease is the design's.

Between scenes, `pan-right` / `pan-up` exits and entries work as before (next card starts 0.9 s before the last ends,
its first cue after that end).

## 4. GSAP pitfalls that silently break a scene

- **Never set a CSS `transform` on an element that a tween also transforms.** GSAP does not reliably pick up the
  starting value, so a move "to x:0" or "to scale:1" does nothing, and `hyperframes check` fails with
  `gsap_css_transform_conflict`. Starting offsets go in `left`/`top`; starting zooms go on a static outer wrapper.
  The same goes for a rotation on an animated element: rotate an **inner** child instead.
- **Class names**: don't use `.card` (the builder uses it); prefer `.case`, `.tile`, `.panel`.
- Moves on an SVG `<g>`: give `svgOrigin` in the props (`{"rotation":-28,"svgOrigin":"1460 820"}`).
- JSON in `data-anim-props` goes in **single quotes** around the attribute value.

## 5. The pen's pace

- One hand: two drawings can't happen at once. A piece cued on a word makes the previous piece finish faster;
  past ~2400 px/s it can't, and the next piece waits up to 0.5 s. `sense` reports both.
- A full-size character outline is long: give it ~0.8-1.2 s and its own word, and space characters a few words
  apart. Small figures (≈60-120 px wide) take 0.4-0.6 s.
- A big frame or panel border: 0.5-0.7 s. Long outlines (a building shell): draw only the outer walls with the
  pen and `fade-in` the inner divisions.
- Things that don't need the hand (chips, fills, light, smoke, numbers) don't use it, so the pen stays free for
  the drawings that matter.
- Warnings around 3000-5000 px/s read as a quick, confident hand; fix anything above ~6000 or starting > 0.7 s late.
- `scripts/retime.py` changes many cues at once by element id after a `sense` pass.

## 6. Text: chapter titles, chips, hero words

```css
.chap { position:absolute; right:100px; top:36px; margin:0; text-align:right; font-family:var(--font-ar-heading);
        font-size:50px; font-weight:700; color:var(--text); }
.chap b { color:var(--accent-0); font-family:var(--font-heading); margin-left:18px; }
.chip { position:absolute; margin:0; padding:8px 26px; border-radius:999px; font-family:var(--font-ar-body);
        font-size:38px; font-weight:600; white-space:nowrap; background:var(--text); color:var(--surface);
        box-shadow:0 12px 26px -14px rgba(0,0,0,0.6); }
.chip.a { background:var(--accent-0); color:var(--text); }   /* key idea */
.chip.r { background:var(--accent-1); color:var(--surface); } /* conflict */
```
```html
<p class="chap ar" id="c01-chap" data-anim="blur-in" data-anim-word="0"><b>01</b>شبح في الشركة</p>
<p class="chip r" id="c01-c-stop" data-anim="scale-pop" data-anim-word="14" style="left:960px; top:548px;">يوقف كل المشاريع</p>
```
- A chip can be tilted like a stamp, but `scale-pop` animates its transform, so put the rotation on an inner
  `<span style="display:inline-block; transform:rotate(-4deg)">` rather than on the chip itself.
- Hero words: `pen-write`, big, with an underline stroke drawn just after (`data-anim-lead="-0.6"`).
- Text inside a moving camera wrapper moves with the scene; text outside it stays fixed (titles, captions).

## 7. Object motion

- **Falling / tipping** (dominoes, a tilting rocket, scales): wrap the drawing in a `<g>` with
  `morph-to {"rotation":-28,"svgOrigin":"<pivot x> <pivot y>"}` on the word that knocks it.
- **Collapsing** (house of cards): one `<g>` per level, each with its own rotation, `y` drop and opacity.
- **Thrown out / flying away**: `{"x":760,"y":-260,"rotation":50,"opacity":0}`.
- **Hidden away**: move it behind someone with `x` and drop its opacity.
- **Turning away** (body language): `{"scaleX":-1,"svgOrigin":"<feet x> <floor y>"}` on a character's group.
- **Rising walls / unfolding pop-ups**: `grow-y`.
- **A presence receding**: `morph-to {"opacity":0.15,"scale":1.4}` on the smoke group as the light grows.

## 8. Card hygiene

- Every animated element: a unique id prefixed with the card id. Inline drawings beat sketch files when they
  depend on the composition; recurring characters and props are sketch files (`data-sketch`, `data-at="x y width"`;
  height = width × viewBox ratio, so compute where the feet land).
- `scripts/build.py` splits multi-part pen paths into stroke groups; after it runs, the card files contain `<g>`
  groups instead of those paths, so match the new markup when you edit.
- To check a few scenes alone, temporarily keep only their cards in `storyboard.json` (last one `"exit":"none"`),
  build, and look at stills; restore the full storyboard after.
- Stills: `python scripts/sheet.py <workdir> 11.6,18.6,27.6 --out qa/sheet.png` (pick times when each scene is
  finished, and mid-scene for moves). The render's contact sheets often land on transitions; the stills are the
  truer check.
