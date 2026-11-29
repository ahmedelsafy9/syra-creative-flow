# Arabic (and mixed Arabic and English) text

## How Arabic is drawn

- Every piece of text (`kinetic`, `text`, `handwrite` and headlines) is drawn by the browser's canvas text engine inside Motion Canvas. That engine performs Arabic shaping: joined letters, contextual forms, lam-alef.
- **Shaping unit:** text is never split below the word. In kinetic type, each word is one node, so it is shaped as a whole; only whole words animate. Never animate single Arabic letters.
- **Layout:** the studio lays words out right to left (`dir: "rtl"`, the default) and wraps at `maxWidth`. `align` aligns each line.
  - For mixed lines, write the English term as its own word; it keeps its left-to-right letter order inside the right-to-left word order.
- **Arabic punctuation** (، ؛ ؟) stays attached to its word. Matching emphasis keys ignore it, so `emphasis: {"الخوف": …}` matches «الخوف؟».
- **Fonts:** Cairo for display and kinetic type, Playpen Sans Arabic for handwriting. Both come from `@fontsource` under the SIL OFL. Fonts must be imported in `src/fonts.ts`; the runtime waits for them before measuring.

## Handwriting vs. reveal

- **Arabic with the hand (`handwrite`):** the shaped text is revealed right to left along its ink, with the pen tip following the reveal. It is not stroke-order calligraphy; say so if asked.
- **Latin with the hand:** traced stroke by stroke in single-line fonts. Equations use `equation`.

## Verification (required)

The renderer is trusted only after looking at real frames.
- Check every Arabic string in the keyframes: joined letters, no reversed words, punctuation on the correct side.
- If a fallback font appears (a different shape, or a warning in the measure pass about a font that did not load), add its import and re-render.

Verified on this machine: Cairo and Playpen Sans Arabic render shaped and right to left, in v1, v2 and the hybrid pilot. Kinetic words were checked word by word in the pilot's keyframes.
