# The pen's grammar (hp.js v2)

The video is a whiteboard animation: one stock hand with one pen puts every element on the surface, on the word
that says it. Camera moves and motion of already-drawn things come on top. Plan the choreography first, engine-free
(`plan/scenes/sNN.json` -> `motion`: element, word cue, method, why), then write it in the scene script.

## How each kind of element is drawn

| Element | Method | What the viewer sees |
|---|---|---|
| line art (own or stock SVG pasted inline) | `S.draw(sel, t, dur, {outline, fill, ink, width})` | every stroke drawn by the pen in DOM order; a shape with colour only gets a pen outline first (`outline: 'keep'` default, `'fade'` to remove it after colouring); then its colour floods in |
| text block, any number of lines | `S.write(sel, t, dur)` | written line by line under the pen (RTL right to left) |
| a sentence synced to the voice | `S.say(sel, [S.w(i), S.w(i+1), ...])` | each word written on its own spoken cue |
| stock photo / PNG / WebP / an `<svg>` file as `<img>` / a stock video clip / a coloured panel | `S.sketch(sel, t, dur, {rows, dir})` | the pen hatches across it row by row (zigzag) and the picture appears under the pen; a video then keeps playing |
| a complex SVG group (gradients, hundreds of tiny fills) | `S.sketch('#group', ...)` (SVG mask) or `S.draw` with `outline:'fade'` | hatched in, or outlined then coloured |

Light and colour washes (a spotlight cone, a shadow tint) are the colour pass of the object they belong to: put them
in that object's group and draw it with `{outline: false}` so they flood in after the pen draws the object.
Fading or dimming something the pen already drew is fine: do it on a WRAPPER (hp.js owns the drawn element's opacity).

Order of operations inside one illustration: outline the big shapes, then details, then colour, then labels.
Long or complex pieces: split them into several pen actions on successive words rather than one rushed action.

## Pen load (plan it before writing the scene)
One pen at ~2600 px/s. Count the pen-seconds a stretch of narration needs (lines + text) against the seconds the voice
gives; when it does not fit, simplify the drawing, move pieces to the pauses, or turn a light/colour into a wash. A
whole scene whose pen is constantly late is a design problem, not a timing problem.

## Scheduler (one pen, one place at a time)

`S.done()` sorts every pen action by its cue. If an action is still running when the next one is due, it is finished
faster (never below the pen's top speed, 2600 px/s); if even that is not enough, the next action starts later and the
check reports it (`[hp-pen] ... starts Xs after its cue`, an error beyond 1 s). Too-fast pieces are reported
(`[hp-pen] ... rushed`, an error above 6000 px/s). The hand flies between close pieces, comes in from the lower right
before a new piece and leaves after the last one.

## Audit (nothing appears without the pen)

`S.done()` walks the scene: every SVG shape/image/text, every `<img>`, `<video>`, `<canvas>`, every element with its own
text, and every painted box must be inside something drawn, written or sketched. Otherwise
`[hp-audit] sNN: N element(s) appear without the pen: #id ...` is logged as an error and `hyperframes check` fails.
Exempt: the drawing surface and texture overlays (`data-hp-static`), effects (`data-hp-fx`: particles, light;
use rarely, they are not elements), the pen outlines hp.js creates, the hand.

## Camera and motion of drawn things

| Call | Use |
|---|---|
| `S.camera(rigSel, [{t, x, y, z, r, ease}])` | travel over a big board (layers with `data-depth`, bleed: `svg.hp-bleed viewBox="-288 -162 2496 1404"`), push in to the area the pen will draw next, pull out to reveal the finished board |
| `S.follow(sel, pathSel, t, dur)` | a drawn object travels along a path |
| `S.shake(wrapperSel, t, dur, amp)` | impact on a wrapper |
| `S.fromTo(wrapperSel, from, to, t)` | any GSAP move of a drawn object, on a WRAPPER of what the pen drew |
| `S.particles(fxSel, ...)` | effect only, container needs `data-hp-fx` |

Principles: the camera moves while the pen rests, or slowly while it draws; frame the area about to be drawn; a big
move between ideas; pull back at the end of a scene to show the whole board (the payoff of a whiteboard video).
Rhythm follows the voice: emphasised words (`audio/analysis.json`) get the strongest pen moments.

## Transitions between scenes
Whiteboard language first: the camera slides to a fresh part of the board (`slideleft`/`slideup` at assembly read as a
pan), or `fade`/`fadewhite` for a new sheet. Other xfades exist (`hp.py scene add --transition TYPE:SEC`), use them only
when the idea calls for it.

## GSAP rules
Inside a scene use `fromTo`. A second tween on the same element and property needs `immediateRender: false`.
Never put GSAP transforms on an element that hp.js drives (camera layers, drawn shapes): use a wrapper.
