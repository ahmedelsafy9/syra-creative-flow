# Arabic and mixed Arabic/English on screen

The speaker may use Arabic with English words mixed in. The board will often carry both. Browsers handle this well **if** you set direction and font correctly. These rules come from real failures.

## Direction

- Put Arabic or mixed text in an element with `class="ar"`, which tokens.css makes `direction: rtl` with the Arabic font. Wrap embedded English words in `<span class="en">workflow</span>`. They stay LTR and isolated, so punctuation doesn't jump.
- `class="mixed"` (`unicode-bidi: plaintext`) works only for **plain text runs**, where the first strong letter decides the direction. **Never** use it on a container whose words are `<span class="w">` (inline-blocks). The bidi algorithm ignores inline-blocks, so the words come out in LTR order, reversed for a reader. The builder rejects that combination. Use `class="ar"` there.
- Mostly-English lines with one Arabic word: a normal LTR element with `<span class="ar">…</span>` for the Arabic word.
- Lists, rows and flex layouts inside an `ar` container flow right-to-left automatically. Don't add `flex-direction: row-reverse` on top of that.
- Alignment: Arabic blocks align to the right (start) unless the composition centres them.

## Letters must join

- **Never split Arabic into letters.** `chars` and `typewriter` are forbidden on Arabic (the builder errors). Per-letter spans break the cursive joining, and the word turns into isolated letter forms.
- **Never letter-space Arabic.** tokens.css forces `letter-spacing: 0` on `.ar`. Don't override it. Brand rules like "headings tracked +2%" apply to Latin only.
- No `text-transform: uppercase` on Arabic (it has no effect), and don't fake small caps.
- To write Arabic with the marker, use `pen-write`: it reveals whole lines from the right and never touches the letters. Line by line works too. `words`, `mask-reveal`, `blur-in`, `fade-in`, `slide-in` and `highlight` are also safe.

## Fonts and sizes

- The design build pairs the Latin brand font with an Arabic companion (see design-system.md). Font stacks list Latin first and Arabic second, so a mixed line renders each script in its own font automatically.
- Arabic looks smaller than Latin at the same px size and needs more line height. Use about +10–15% size and `line-height` 1.35–1.6 (`.ar` defaults to 1.45). Don't set `line-height: 1` on Arabic headings, or diacritics and tall letters (ل ك ط) get clipped.
- Make the Arabic weight match the visual weight of the Latin, not the number. A 900 Latin often pairs best with a 700–800 Arabic.

## Numbers and punctuation

- Digits follow the speaker's context, and there's no safe universal default. Tech and business talk usually means Western digits (0–9). School lessons in many Arab countries write Arabic-Indic digits (٠١٢٣) and set maths right to left, others don't. If a video leans on numbers and the context doesn't settle it, ask once, and say in your report what you chose. `data-anim-digits="arabic"` makes `count-up` use ٠١٢٣.
- An equation inside Arabic text: decide its direction deliberately. Left-to-right maths sits in `<span class="en">3 + 4 = 7</span>`. Right-to-left maths needs each term placed so that the first term read is on the right.
- A percentage inside Arabic text: write `40%` inside `<span class="en">40%</span>` so the sign stays on the right side of the number.
- Arabic punctuation: use ، ؛ ؟ in Arabic sentences, and , ; ? in English ones.

## Text you put on screen

- Use the speaker's own words. Don't translate their English terms into Arabic, or the other way round. If they said "dashboard", the graphic says "dashboard".
- Keep the dialect they spoke. Don't "correct" Egyptian into MSA on screen unless the user asks.
- Spelling of their words: transcript.json, corrected in Step 1. For brand names, the glossary spelling.

## QA checklist for Arabic frames (look at the contact sheet)

- Letters connected, never isolated forms in the middle of a word.
- Reading order: the first spoken word is on the right.
- English words inside Arabic are not reversed, and punctuation sits at the correct end.
- Nothing clipped at the top or bottom of the lines.
- The right font. A generic system font appearing means the Arabic companion failed to load, so check `design/tokens.resolved.json → font_problems`.
