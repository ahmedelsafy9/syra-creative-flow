# House rules for /animate

Read this before every video and every round of fixes. These override the defaults in SKILL.md.
Add a rule whenever a correction would apply to future videos too (format in references/direct.md).
Keep it short: merge, don't pile up.

## Footage & sync
- **Never alter the talent's voice or footage, and keep the render exactly as long as the cut** — why: graphics are cued to words; any length change breaks sync. (guide, Step 2)
- **The skill starts from the CapCut export; it never cuts or reorders** — why: cutting is done in CapRoughCut + CapCut by the user. (setup)

## Layout
- **Keep the talent on screen at all times: full screen, or a panel on the right with graphics on the left** — why: it's a talking-head channel; the person is the content. (guide, Step 2)
- **Graphics never cover the face; use the side away from the face, a lower third, or the panel layout** — why: frames with a covered face get rejected. (guide, Step 2 QA)
- **Nothing runs off screen; check start, middle, end and every card's hero frame before handing over** — why: guide QA step.

## Look
- **Use only colours, fonts and shapes from design/ (DESIGN.md → tokens); no generic default look** — why: every video must look like the brand. (guide, Step 2)
- **Use the real logo of any tool named, fetched, never redrawn** — why: guide, Step 2.

## Motion & montage
- **Time each graphic to the word it illustrates (data-anim-word)** — why: "appear as I say the words". (guide, Step 2)
- **It must feel like an edited YouTube video, not a slideshow: vary layouts, punch-in on jump cuts, leave breathing room** — why: guide, Step 2.

## Arabic / mixed text
- **Word-split Arabic titles sit in class="ar" (RTL), never class="mixed"** — why: inline-block word spans are ignored by bidi, so the words came out reversed in testing. (build test, 2026-10-03)
- **Never split Arabic into letters or letter-space it** — why: it breaks cursive joining.
- **On-screen English terms stay in English, as the talent said them** — why: the talent code-switches deliberately; translating changes their voice.

## Learned from corrections
<!-- append new rules here: - **rule** — why: reason. (video, date) -->
