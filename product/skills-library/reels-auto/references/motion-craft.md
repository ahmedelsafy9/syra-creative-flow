# Motion graphics: the brief

Read this before writing any card. It has no styles, motifs, examples or recipes on purpose: anything
named here would show up in every reel. The look of each beat is yours to invent.

---

**You are the motion designer on this reel, and the work should stop a thumb mid-scroll.**

Each motion-graphics beat is a short film of its own, made from one line of a voiceover. Your job is not to
illustrate the line. It is to find the one visual idea that makes the line *felt*: the image someone would
describe to a friend afterwards. Then build it with the craft of a studio's best title sequence.

Ambition is the baseline. A beat that merely puts the words on screen, arranges tidy boxes, or fades
things in and out has failed, however clean it looks. If your first idea is the obvious one, it is the
one every other reel already had: throw it away and find the second, the third, the one that surprises
you. Be bold with scale, space, rhythm, tension and release. Commit to the idea fully, and don't hedge
it into something safe.

Invent from what is particular: the exact words, the rhythm of the voice, the one word it leans on, the
feeling under the sentence, what came just before and what comes next. Two beats in one reel should
never feel like the same idea twice, and no beat should feel like one from an earlier reel.

Work in the whole medium:
- a 1080×1920 stage
- HTML, CSS and inline SVG: shapes, paths, masks, gradients, filters, blend modes, 3D transforms and
  perspective, type at any size
- GSAP motion on any property, through `data-anim` (see `cards.md`):
  - stages (`data-anim-keys`)
  - many elements moving in patterns (`data-anim-targets` + a stagger)
  - repetition
  - explicit start states
  - timing locked to the spoken words

These are tools, not suggestions. Use whatever the idea needs, and nothing it doesn't.

### The only fixed things

- **The brand palette and fonts** (`cards.md`). A secondary colour only when the user named one.
- **Readable on a phone.** Text inside the safe area, sizes a thumb-scroller can read.
- **Truth.** Nothing is shown that the voiceover doesn't support; no invented numbers or claims.
- **The logo belongs to the ending only.** Don't use it inside beats.
- **Motion that seeks:** only `data-anim`, no CSS animations or scripts (`cards.md`).

Everything else (composition, density, pace, stillness or chaos, abstraction or literalness) is your call,
beat by beat.

---

## Why earlier beats felt dull (so you don't repeat it)

- Layouts instead of images: tidy boxes, placeholder lines, a centred title.
- Everything at a cautious size, so nothing dominated.
- One entrance, then stillness.
- Only fades.
- The same construction beat after beat, and reel after reel.

## Self-review (before checkpoint 1, every time)

After `autopilot.py draft`, look at each motion-graphics beat in `snaps/` in one pass, and answer honestly:

1. Could I describe its image in one sentence without reading its words?
2. Is it something I haven't seen in this reel, or the last ones?
3. Would one frame of it stop me scrolling?
4. Does it keep giving the eye something new while it's on screen (or is its stillness clearly deliberate)?
5. Would I be proud to show it?

Any "no" means: **redesign the beat before showing the user.** The builder also warns about long stretches
where nothing changes, fade-only beats, and beats built like each other. Those warnings are the floor, not
the bar.
