# Direct: fixes by pointing at moments

## Getting notes

- **Review page**: every render gets `<source>_whiteboard_vN_review.html` next to it. The user opens it in a browser, presses **N** to pin a note at the current moment, types it, then clicks **Copy notes for the agent** and pastes the result to you. Notes are kept in that browser between sessions.
- **Typed notes** work the same: `0:42 - …`, `1:15–1:20 …`, `[02:30] …`, `01:02:03 …`. A line without a time is a general note. Apply it everywhere it fits, and say where you applied it.
- Notes may be in Arabic, English or mixed. Read them as written.

## Turning a note into an edit

`notes.py plan` gives you, for each note, the board(s) on screen and the words being said. Map the note to an edit:

| note says | usual edit |
|---|---|
| "can't tell what it is" / "that doesn't look like X" | redraw the sketch, look at the preview, and don't just add detail |
| "draw it when I say X" | cue it with `data-anim-word` on X, or split the drawing into `data-part`s with `data-cues` |
| "show X logo when I say X" | `fetch_logo.py`, then add an image on that board cued with `data-anim-word` on X |
| "stays too long" / "take it off when I finish" | set the board's `end` to the last word of that sentence + ~0.3 s (`find_words.py`) |
| "comes too early/late" | change `data-anim-word`, or the card `start` |
| "too small" / "can't read it" | raise the font size or the drawing's `data-at` width, cut words |
| "too fast" / "the drawing is rushed" | give it more time before the next cue, or cue its parts to several words |
| "wrong colour" / "doesn't look like the brand" | swap to the right design variable and re-check DESIGN.md's rules |
| "too much going on" | remove elements or a whole card |
| "add a drawing here" | a new element on that board, or a new board at that time |
| Arabic looks broken | see arabic-and-mixed-text.md: direction class, no letter splitting, font |

Change **only** what the notes ask, and keep everything else exactly as it is. `notes.py verify` lists every card that changed and flags changes no note pointed at. If a fix forces a neighbouring change (moving a card's end means the next card can start earlier), keep it minimal and mention it.

## After the fix

1. `build_composition.py` → `render.py`. Use `--draft` if the user wants a quick look; otherwise do a full render.
2. `qa_render.py <workdir> <render> --times <note times>`. Look at the frame for each note and confirm it's fixed.
3. Reply with one line per note, then the new render path.

## Learning: RULES.md

After each round, ask yourself which notes would apply to the *next* video too. Those become rules. Format (append under the right heading in RULES.md):

```
- **<rule, imperative, specific>** — why: <the user's reason, in their words if possible>. (from <video name>, <date>)
```

Good: "**Keep lines thick enough to read on a phone: at least 7 px on the canvas** — why: 'I can't see the drawing on my phone' (Episode 3, 2026-10-05)".
Not a rule: "Change the 1:15 title to say 'Syra'" (that's content).

If a new note contradicts an old rule, update the old rule and keep the latest preference. Keep RULES.md short. Merge similar rules.
