# House rules for /animate-whiteboard

Read this before every video and every round of fixes. These override the defaults in SKILL.md.
Add a rule whenever a correction would apply to future videos too (format in references/direct.md).
Keep it short: merge, don't pile up.

## Voice & sync
- **Never alter the voice, and time every drawing to the word it illustrates (data-anim-word)** — why: the voice decides everything; a drawing that starts on its word is what makes the video feel alive.

## Drawing
- **Draw fresh for each video; use the library only when a piece truly fits or the user asks** — why: the user chose fresh drawings by default, with the library setting the style.
- **Look at every drawing before it goes on a board** — why: SVG written blind often has stray lines; a drawing that doesn't read fails the video.
- **Use the real logo of any tool named, fetched, never redrawn** — why: from the animate skill.

## Look
- **Use only colours, fonts and shapes from design/ (DESIGN.md → tokens)** — why: the user chose the full design system for the look.

## Arabic / mixed text
- **Word-split Arabic titles sit in class="ar" (RTL), never class="mixed"** — why: inline-block word spans are ignored by bidi, so the words came out reversed in testing. (from animate, 2026-10-03)
- **Never split Arabic into letters or letter-space it** — why: it breaks cursive joining.
- **On-screen English terms stay in English, as the speaker said them** — why: the speaker code-switches deliberately; translating changes their voice.

## Learned from corrections
<!-- append new rules here: - **rule** — why: reason. (video, date) -->
