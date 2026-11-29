# Style preset: the Zedny whiteboard look, and how to build each part

One preset among many (see creative-direction.md). Use it when the prompt asks for the Zedny look, Zedny Books, or the calculus videos; otherwise invent a style.

Taken from a reference Zedny Books explainer (Arabic, hand-drawn, 2026-11-10) and two finished calculus videos
made with this skill (a road-trip version and a "Detective Zezo" version, `examples/`).

## Palette and type (preset: assets/styles/zedny, use with setup.py --style zedny)

| token | hex | use |
|---|---|---|
| `--bg` | #FDFDFB | the board: near-white, flat, no texture (`board.texture: "none"`) |
| `--text` | #141414 | marker ink, black silhouettes |
| `--muted` | #9A9A96 | first-pass pencil lines, "not this" elements, quiet labels |
| `--stroke` | #E7E7E2 | light-grey discs behind circle cards |
| `--accent-0` | #7A1414 | **maroon**: section titles, the hero word of a board (المشتقة) |
| `--accent-1` | #7B2D8E | **purple**: card 1, arrows that move a number, the student's sweater |
| `--accent-2` | #C0261A | **red**: points, tangents, ✗, "?", flags, card 2 |
| `--accent-3` | #1FA387 | **teal**: card 3, slope triangles, the "good" branch, answer boxes |
| `--accent-4` | #DCEB6A | **lime**: highlighter swipes, glow rings, the moon. **Never text** (contrast 1.3:1) |

Fonts: Arabic headings Cairo 800, Arabic body Cairo 700, Latin and maths Poppins 600/700. Arabic stays in
`class="ar"`; maths in `class="en"` (LTR).

## Signature elements

1. **The hand.** A real photo of a hand with a black-and-gold fountain pen (`assets/hand/hand_stock.svg`), nib
   tip at the stroke, arm to the lower-right fading out, soft board shadow. The vector alternative
   (`hand_vector.svg`) is a drawn hand with a Zedny-branded marker whose nib takes the ink colour.
2. **Sketch → colour.** Line art is drawn, then colour fades in under it. In sketches give closed shapes their
   own `fill` (it fades in as the stroke finishes); on boards use `data-anim="wash"` shapes under the lines.
3. **Ornamental title badge.** `sketches/zb_badge.svg` (parts `top` and `bottom`): a small sun, ruled lines
   either side, a curved rule and three stacked rules below. The maroon title (pen-write) sits in its middle.
   At 16:9 place it `data-at="460 14 800"` with the title at `top:84px; left:460px; width:800px`. It is ~19
   strokes: give it ~1 s, or cue `{"bottom": <word after the title>}` so the title is written between.
   On a crowded board use a **double maroon underline** instead (2 strokes).
4. **Numbered circle cards.** A filled circle (purple 1 / red 2 / teal 3) with a white number
   (`scale-pop`, no marker) and the label to its left (RTL). For a recap, the bigger version: a light-grey disc
   (wash, `--stroke`), a coloured swoosh along its lower-left (wash), a numbered tab at the top-right, a mini
   drawing inside and the caption under it.
5. **Black silhouettes + lime moon.** A black hill / road / skyline as a `wash` filling the bottom third,
   a white road line pen-drawn over it, a lime moon `wash` circle top-right. One board per video, as homage.
6. **Highlighter + box on every answer.** Lime wash behind the result, then a hand-drawn box (teal or purple).
7. **Camera pans.** Boards don't cut or erase: `exit: pan-right` on one board + `enter: pan-right` on the
   next (or `pan-up`), with the next board starting **0.9 s before** the previous one ends. Right-to-left
   flow (`pan-right`) suits Arabic; alternate with `pan-up`. The last board: `exit: none`.
8. **A recurring character** who asks the question at the start, returns with "how?" in the middle, and is
   happy at the end (`zb_student` / `zb_student_happy`, or invent one: Detective Zezo in `examples/`).

## Composition (16:9, 1920×1080)

- Leave y 0–250 for the badge/title. Content in y 260–1000, margins ≥ 80 px.
- Maths: `f(x) = x` at `left:240px; top:268px; font-size:120px`, the exponent as its own element at
  `left:672px; top:250px; font-size:66px` (it must not touch the x). Next lines at top 540 and 796.
- A tangent must visibly *touch*: draw the curve as a real parabola (`M460 940 Q880 940 1300 260`), put the
  point where it bends (880,770) and the tangent through it with the true slope (`M640 964 L1190 519`).
  A tangent on a nearly straight part of a curve just looks like the curve.
- Labels never on top of other drawings: check every still.

At 9:16 (1080×1920) the same ideas stack vertically; see `examples/cards` (the detective version is 9:16).

## Creative patterns that worked

- One **visual metaphor** per idea, chosen before layout: the car's frozen speedometer = instantaneous rate;
  the radar laser / headlight beam = tangent; a number diving / riding an elevator down = "bring the
  exponent down"; a tunnel labelled −1 = "reduce the exponent by one"; a stopwatch filling 2 s of lime = "take
  two seconds and think" (leave that moment silent); stairs to a flag/city = "first step into the world of…".
- Cross out the wrong idea instead of only showing the right one (grey chord between two points, red ✗).
- Each board builds up while the voice develops the idea; the hero word lands last and sits for ~1 s.
