# Prompt: Whiteboard explainer — "The Road Trip of the Derivative"

You are making a **hand-drawn whiteboard animation video** for an Arabic (Egyptian dialect) voice-over lesson about the **basics of differentiation (التفاضل)**.
You get three inputs:

1. **The voice-over** — `white board.mp3.mpeg` (97.4 s). The voice decides everything: never cut, speed up or edit it.
2. **The stock hand** — `hand_final.png`, a transparent PNG (1024 × 740 px) of a real hand holding a black-and-gold fountain pen. **The pen's nib tip is at pixel (1, 201).** The arm runs to the lower-right and fades out at the bottom/right edges.
3. **This scenario** — the look, the story, and the timing.

Output: **one MP4, 1920 × 1080, 30 fps, 98.6 s** (voice + 1.2 s tail), with the voice untouched.

---

## 1. The big creative idea

Instead of separate slides, the whole video is **one long road trip on one giant whiteboard**. A camera follows a little teal car along a single winding road, and **the road *is* the math**:

- The road climbs and bends like the graph of a function.
- The car's **speedometer** is the "rate of change".
- The car's **headlight beam** — a straight ray shooting out exactly in the direction the car is facing at one instant — **is the tangent line**. That is the whole lesson in one picture: *the derivative is where you are heading at this exact moment.*
- The power rule happens at a roadside **"exponent diving board"** and a **tunnel that shrinks the exponent**.
- The trip ends at the gates of a city called **عالم التفاضل**.

Every board is a stop on this road. The camera never cuts: it **pans and glides along the road** from stop to stop, so earlier drawings are still on the canvas and sometimes drift past at the frame's edge.

---

## 2. Visual style (follow it strictly)

Reference look: classic Arabic edu-whiteboard (Zedny style).

| Element | Rule |
|---|---|
| Board | Near-white `#FDFDFB`, flat, no paper texture |
| Ink | Black marker `#141414`, slightly rough edges, round caps, lines bend a little (hand-drawn wobble) |
| Titles | Maroon `#7A1414`, heavy condensed Arabic (Cairo 800 / Lalezar), inside an **ornamental badge**: a tiny sun arc on top, two ruled lines each side, a curved line and three stacked short rules below |
| Accents | Purple `#7B2D8E`, red `#C0261A`, teal `#1FA387` — one colour per idea. Lime `#DCEB6A` only as a highlighter wash / glow / moon — **never for text** |
| Drawings | Line art drawn by the hand first, **then colour fades in under the lines** (sketch → fill), like a real illustrator |
| Atmosphere | Solid **black silhouettes** (hills, skyline, trees) against the white board, plus a big lime moon/sun — a deliberate homage to the reference |
| Math | Latin, left-to-right, Poppins SemiBold (`f(x) = x²`), exponents as real superscripts |
| Arabic text | Right-to-left, letters always joined, never split letter by letter. Keep the speaker's Egyptian wording on screen |

### The hand (most important rule)
- Show `hand_final.png` **only while something is being drawn or written**. Between drawings it lifts out of frame (fast, ~0.25 s) or glides to the next stroke if it is close.
- **The nib tip (pixel 1, 201 of the PNG) must sit exactly on the point being drawn**, every frame. The hand moves; the drawing grows from under the nib.
- Scale ≈ 0.8× (hand ≈ 820 px wide on the 1920 frame). Tilt between 0° and +10° only. Add a soft shadow on the board (offset ≈ 20 px right / 28 px down, blur ≈ 14 px, 20 % black).
- Writing Arabic: the hand moves **right → left** along the line. Writing math: **left → right**.
- Never leave the hand parked over the thing the viewer must read.

### Motion rules
- Every drawing **starts on the word that names it** (timestamps below). Being 0.3 s late is OK; early or 1 s late is not.
- Drawing speed: fast and confident (~1700 px of line per second). A character takes ~1.2 s, a word ~0.5 s.
- Camera moves: 0.9 s, ease-in-out, **only while the hand is lifted**. Never draw during a camera move.
- No bounces, no spins, no flashy transitions. The only "effects" are: sketch → colour fill, a lime highlighter swipe, a soft glow ring, and gentle pans.

---

## 3. The voice-over, with timestamps

Word timings (seconds) for the cues used below:

| # | Time | Sentence |
|---|---|---|
| S1 | 0.00–3.23 | إزاي نقدر نعرف الدالة بتتغير بمعدل قد إيه؟ |
| S2 | 3.44–8.11 | وهل ممكن نحسب معدل التغير عند نقطة معينة بالظبط، مش بين نقطتين؟ |
| S3 | 8.38–16.22 | علشان نفهم ده، لازم الأول نعرف إن التفاضل ببساطة هو فرع من فروع الرياضيات بيدرس معدل التغير اللحظي للدوال. |
| S4 | 16.68–18.57 | يعني إيه معدل التغير اللحظي؟ |
| S5 | 18.85–22.94 | تخيل معايا عربية بتتحرك، والمسافة اللي قطعتها بتتغير مع الزمن. |
| S6 | 23.36–27.02 | إحنا ممكن نحسب متوسط سرعتها خلال فترة زمنية معينة، |
| S7 | 27.14–32.91 | لكن لو عايزين نعرف سرعتها في لحظة محددة بالظبط، هنا بنحتاج مفهوم اسمه المشتقة. |
| S8 | 33.31–36.26 | والفكرة دي بنقدر نفهمها كمان من خلال المنحنيات. |
| S9 | 36.61–43.36 | لو عندنا منحنى بيمثل دالة، فالمشتقة عند نقطة معينة بتعبر عن ميل المماس للمنحنى عند النقطة دي. |
| S10 | 43.72–45.41 | طيب، نحسب المشتقة إزاي؟ |
| S11 | 45.69–47.04 | خلينا ناخد مثال بسيط. |
| S12 | 47.29–52.05 | لو عندنا الدالة F ل X بتساوي X تربيع، وعايزين نوجد مشتقتها، |
| S13 | 52.17–57.64 | هنا هنستخدم قاعدة القوة، اللي بتقول إننا بننزل الأس ونضربه في معامل X، |
| S14 | 57.66–63.85 | وبعد كده نقلل الأس واحد، يعني المشتقة هتساوي 2 في X أس 2 ناقص 1، |
| S15 | 63.86–66.66 | وبالتالي الناتج النهائي هو 2X. |
| S16 | 67.12–68.76 | طيب، نجرب بمثال تاني. |
| S17 | 68.89–73.50 | لو الدالة F ل X بتساوي X تكعيب، تفتكر مشتقتها هتكون إيه؟ |
| S18 | 73.60–75.42 | خد ثانيتين وفكر في الإجابة. |
| S19 | 75.68–82.53 | هننزل الأس 3 ونضربه في X، وبعد كده نقلل الأس 1، فالناتج هيكون 3X تربيع. |
| S20 | 82.92–89.65 | وبكده نكون فهمنا الفكرة الأساسية للتفاضل، وعرفنا إزاي نوجد مشتقة دالة بسيطة باستخدام قاعدة القوة. |
| S21 | 89.94–97.20 | ودي أول خطوة لنا في عالم التفاضل، واللي هنقدر من خلاله نحل مسائل أكتر، ونفهم سلوك الدوال بصورة أعمق. |

Key word cues: «الدالة» 1.06 · «بتتغير» 1.50 · «نقطة» 5.58 · «بالظبط» 6.35 · «نقطتين» 7.36 · «التفاضل» 10.62 · «فرع» 12.00 · «الرياضيات» 12.90 · «اللحظي» 15.20 · «إيه» 16.94 · «عربية» 19.42 · «والمسافة» 20.70 · «الزمن» 22.60 · «متوسط» 24.18 · «فترة» 25.58 · «لحظة» 28.84 · «بالظبط» 29.69 · «المشتقة» 32.19 · «المنحنيات» 35.46 · «منحنى» 37.02 · «نقطة» 39.48 · «ميل» 41.14 · «المماس» 41.42 · «إزاي» 44.99 · «الدالة» 47.74 · «تربيع» 49.80 · «قاعدة القوة» 52.98 · «بننزل الأس» 54.94 · «ونضربه» 55.84 · «نقلل الأس» 58.20 · «2» 61.05 · «ناقص 1» 62.83 · «2X» 65.76 · «تاني» 68.26 · «تكعيب» 71.06 · «إيه» 73.08 · «ثانيتين» 73.76 · «هننزل الأس 3» 75.68 · «3X تربيع» 81.11 · «الفكرة الأساسية» 84.04 · «قاعدة القوة» 88.80 · «أول خطوة» 90.19 · «عالم التفاضل» 91.36 · «مسائل» 93.92 · «سلوك الدوال» 95.42 · «أعمق» 96.78

---

## 4. The scenario, stop by stop

The canvas is one long landscape. Imagine it as a map; the camera (1920 × 1080 window) travels along it.

### Stop 1 — "The question" (0.00 → 8.9)
**Camera:** still, wide.
- **0.00** — The hand draws a small **thinking student** on the left (hair, face, purple sweater, hand on chin). Colour fades in under the lines.
- **1.50 «بتتغير»** — On the right, a **mountain road** is drawn as one long wavy line rising left → right. A tiny sign at its start reads `f(x)` (grey, Latin).
- **2.78 «إيه»** — A thought bubble with a red **؟** pops above the student.
- **3.4 → 4.4** — Maroon badge title at the top: **معدل التغيّر**.
- **5.58 «نقطة»** — One spot on the road glows (lime ring), and a red dot lands on it with a small "ping" circle.
- **7.08 «مش بين نقطتين»** — Two grey flags appear at two other spots; a dashed grey straight line joins them … and at **7.36** the hand slashes a big **red ✗** through that line.
- **Idea:** "an exact point, not an average between two points".

**Exit:** camera pans **left** along the road (content slides right), Arabic reading direction.

### Stop 2 — "The family tree" (8.0 → 18.4)
- **9.0** — A big tree trunk with roots, a plank nailed on it at **12.90** reading **الرياضيات** (white on maroon).
- **9.7** — Lime canopy (wash) with black outline and three branches.
- **10.62 «التفاضل»** — One branch grows out **teal and thick**, reaching right; a teal leaf; the label **التفاضل** is written above it.
- **13.6** — At the tip of the teal branch the hand draws a **stopwatch**; at **15.20 «اللحظي»** its red hand snaps to 12.
- **14.14** — Under it, maroon: **معدل التغيّر اللحظي**.
- **16.94 «إيه؟»** — A giant red **؟** is scribbled beside it.
- **Twist (creative):** at 17.3 the teal branch visibly continues off-frame as a **road** — the camera follows it.

**Exit:** camera follows the branch-road **up and right**, 0.9 s.

### Stop 3 — "The night drive" (17.5 → 34.0) — reference homage
- **18.85 «تخيل»** — The bottom third floods with a **black hill silhouette** (wash) and a white road line on it; a big **lime moon** blooms top-right.
- **19.42 «عربية»** — A **teal hatchback** is drawn on the road (body → windows → wheels), then motion lines behind it.
- **20.70 «والمسافة»** — A long black double-arrow above the road, labelled **المسافة**.
- **22.60 «الزمن»** — Top-left: a stopwatch + **الزمن**.
- **24.18 «متوسط»** — Purple title **متوسط السرعة**; at **25.58 «فترة»** two small red flags plant at both ends of the distance arrow and a purple bracket joins them.
- **27.14 «لكن»** — The camera **pushes in slightly** (1.1×) on the car.
- **28.84 «لحظة»** — A **speedometer** is drawn above the car; its red needle swings and **freezes**. Short red "flash" rays burst around it (like a camera snapshot) at **29.69 «بالظبط»**.
- **31.66 → 32.19 «المشتقة»** — The hand writes **المشتقة** big in maroon under the speedometer and underlines it twice. This is the hero word: let it sit for 1 s.

**Exit:** camera pans **left**.

### Stop 4 — "The headlight" (33.1 → 46.3) — the key insight
- **35.46 «المنحنيات»** — Axes are drawn; **37.02 «منحنى»** a smooth upward curve (parabola) appears on them — the same road, now seen as a graph.
- **37.5 (creative)** — The little teal car from Stop 3 is redrawn **small, sitting on the curve**, tilted to follow the slope.
- **39.48 «نقطة»** — Lime glow + red dot under the car.
- **41.14 «ميل»** — A teal **slope triangle** (run + rise) and the label **الميل**.
- **41.42 «المماس»** — The car's **headlight shoots a straight red beam** forward and backward through the dot: that beam **is the tangent**. It only *touches* the curve at the dot.
- **38.60 / 42.00** — Right column: **المشتقة** (maroon, big) then **= ميل المماس**.
- **44.99 «إزاي؟»** — The student pops back in at the bottom-left corner with a "?" bubble.

**Exit:** camera pans **up**.

### Stop 5 — "The diving board" (45.4 → 67.5) — power rule
- **52.3 → 52.98** — Maroon ornamental badge: **قاعدة القوة**.
- **47.74 «الدالة»** — Big math: `f(x) = x²`. At **49.80 «تربيع»** the hand circles the exponent **2** in purple.
- **Creative metaphor:** the small **2** stands on a tiny **diving board** drawn off the top of the x. At **54.94 «بننزل الأس»** it **dives** (purple curved arrow with a splash) down to the front of the next line.
- Right column — three **numbered circle cards** (filled circles with white numbers, label to the left), each appearing on its word:
  1. purple **1** — **ننزّل الأس** (54.6)
  2. red **2** — **نضربه في المعامل** (55.84)
  3. teal **3** — **نقلّل الأس واحد** (58.20)
- **59.74 → 63.23** — Line 2 builds piece by piece on the words: `f′(x) =` · red **2** (61.05) · `x` (61.93) · exponent `2` (62.49) · teal `−1` (62.83). At **58.20** draw a tiny **tunnel** over the exponent labelled `−1`: the exponent goes in as 2 and comes out as 1.
- **64.51 → 65.76 «2X»** — Line 3 `f′(x) = 2x`; lime highlighter swipes behind `2x`, then a teal hand-drawn box around it.

**Exit:** camera pans **left**.

### Stop 6 — "Your turn" game show (66.6 → 83.6)
- **68.26 «تاني»** — Maroon badge: **مثال تاني**.
- **69.5 → 71.06 «تكعيب»** — `f(x) = x³` with a purple **3**.
- **71.86 «تفتكر»** — A huge red **؟** is scribbled on the right.
- **Creative:** a simple **game-show buzzer** (dome on a box) is drawn next to it.
- **73.60 «خد ثانيتين»** — A stopwatch; its lime wedge fills **2 s** (73.76 → 75.6) while the word **فكّر…** is written in grey. Nothing else moves: give the viewer that silence.
- **75.68 «هننزل الأس 3»** — The buzzer gets a red "ding" burst; the **3 dives** down like the 2 did.
- Line 2: `f′(x) =` · red **3** (76.45) · `x` (77.64) · `3` (79.25) · teal `−1` (79.57).
- **80.18 → 82.05** — `f′(x) = 3x²`, lime highlighter, purple box.

**Exit:** camera pans **up**.

### Stop 7 — "Two postcards" recap (82.7 → 90.5)
- **84.04 «الفكرة الأساسية»** — Maroon title with a double underline.
- Two big **circle cards** (light-grey disc, coloured swoosh at the bottom, numbered tab at the top-right — like the reference's numbered discs):
  - Right card, purple **1** (84.4): the tiny car on a curve with its red headlight beam. Caption **المشتقة = ميل المماس** (85.86).
  - Left card, teal **2** (86.56): `xⁿ → n·xⁿ⁻¹` written inside (87.37). Caption **قاعدة القوة** (88.80).

**Exit:** camera pans **left**.

### Stop 8 — "The city of calculus" finale (89.6 → 98.6)
- **90.19 «أول خطوة»** — **Stairs** climbing right → left; the first step glows lime. The student, now **smiling and waving**, stands on step one (90.6).
- **91.36 «عالم التفاضل»** — Behind the top step, a **black city-skyline silhouette** with a lime moon (echo of Stop 3), a maroon flag on the top step, and the title **عالم التفاضل**.
- **93.56 / 93.92 / 94.36 «مسائل أكتر»** — Three small framed sketches pop in along the top: a parabola, a wave, a line with a tangent.
- **95.42 «سلوك الدوال»** — Bottom-left: a curve with a **magnifying glass** over it (purple rim, lime lens).
- **96.78 «أعمق»** — Three red sparkle strokes by the lens.
- **97.4 → 98.6** — The hand lifts out. Hold the full board. (Optional last touch: the teal car drives a few px toward the city.) No logo, no fade to black.

---

## 5. Quality checklist (check before you deliver)

- [ ] Voice untouched; video length 98.6 s; audio in sync.
- [ ] Each drawing starts on its word (±0.3 s).
- [ ] The **pen nib** is exactly on the growing line in every drawing frame; the hand is never visible when nothing is being drawn.
- [ ] Hand moves right → left for Arabic, left → right for math.
- [ ] Arabic letters joined, words in the right order, nothing clipped at the top (ل ط ك need room).
- [ ] No text on the lime colour; lime only for glows/highlighter/moon.
- [ ] The tangent **touches** the curve at one point (it must not lie along the curve).
- [ ] Exponents sit as superscripts and never overlap the `x`.
- [ ] No camera move while drawing; nothing important hidden under the hand for more than a moment.
- [ ] Only the colours in §2.
