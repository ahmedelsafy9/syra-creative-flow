# Arabic and mixed text

- Every Arabic line: `class="hp-line hp-ar"` (direction rtl, isolate), one line per element. Line breaks inside a
  written element are not supported by `S.write`; earlier engines dropped `<br>` in the render while stills looked right.
- Fonts (local, OFL): Lalezar (display), Cairo 700/900, Tajawal 700/800. Latin: Bebas Neue, Oswald, Alfa Slab One, Courier Prime.
  Add a family only with its woff2 files and an `@font-face` in `shared/fonts/fonts.css` (lint fails otherwise).
- Kinetic text: split by WORDS (`S.words`), never by letters: Arabic letters change shape with their neighbours.
- Mixed Arabic/English in one line: wrap the English term in `<span class="hp-en">` so punctuation and order stay right.
- Digits: keep the speaker's choice; `S.count(..., {arabicDigits: true})` writes Arabic-Indic digits.
- Punctuation: Arabic question mark (؟) and comma (،) in Arabic lines.
- Verify in the RENDERED video (frames from the MP4 via `hp.py qa` sheets or ffmpeg), not only in snapshots: look for
  disconnected letters, reversed order, clipped diacritics (give lines `line-height` >= 1.3 and some top padding).
