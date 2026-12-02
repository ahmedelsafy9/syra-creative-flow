# Direct: fixes by pointing at moments

## Getting notes

- **Review page**: every render gets `<voiceover>_animated_vN_review.html` next to it. The user opens it in a browser, presses **N** to pin a note at the current moment, types it, then clicks **Copy notes for the agent** and pastes the result to you. Notes are kept in that browser between sessions.
- **Typed notes** work the same: `0:42 - …`, `1:15–1:20 …`, `[02:30] …`, `01:02:03 …`. A line without a time is a general note. Apply it everywhere it fits, and say where you applied it.
- Notes may be in Arabic, English or mixed. Read them as written.

## Turning a note into an edit

`notes.py plan` gives you, for each note, the scene(s) on screen (or the style's intro or outro), their zone, and the words being said. After the handoff the video is a SYRA Studio project: make every edit through its tools (SKILL.md → Working in SYRA Studio). Its project is usually closed by now: take a `syra` place and open it again (`open_project(<its folder from course.py status>)`; with a window when the user will look at it there, else `window: false`), and close it when the round is rendered. Map the note to an edit:

| note says | usual edit |
|---|---|
| "covers the logo" | move it out of the overlay's corner |
| "show X logo when he says X" | `fetch_logo.py`, then add an element (or a short new card) cued on the word X |
| "stays too long" / "take it off when he finishes" | end the card at the last word of that sentence + ~0.3 s (`find_words.py`, `trim_clip`) |
| "comes too early/late" | move the cue, or the card's start |
| "too small" / "can't read it" | `set_control` size, or raise font-size within the style's scale and cut words |
| "wrong colour" / "doesn't look like the style" | swap to the right variable and re-read the style's `style.md` |
| "too much going on" | remove elements, a whole card, or sounds |
| "boring here" / "nothing happens" | a new reveal inside the scene, or a new scene, in the style's language |
| "add a graphic here" | a new card at that time |
| "the sound is too loud / wrong / missing" | `set_clip_audio`, a different or newly made sound, or a new one at that frame (SKILL.md Step 8) |
| "looks like lesson N" | a different idea for that passage; check `ideas.md` |
| Arabic looks broken | see arabic-and-mixed-text.md: direction class, no letter splitting, font |

Change **only** what the notes ask, and keep everything else exactly as it is. If a fix forces a neighbouring change (moving a card's end means the next card can start earlier), keep it minimal and mention it.

## After the fix

1. `contact_sheet` at each note's time in SYRA Studio, then ask the user to check (with the times).
2. Once they say it is right: render through SYRA Studio, close the project (`close_project`, free the place), then `render.py <workdir> --from …` (it runs QA).
3. Reply with one line per note, then the new render path.

## Learning: RULES.md and the style's rules

After each round, ask yourself which notes would apply to the *next* video too. Those become rules: in `<SKILL>/RULES.md` when they hold for every course, in the course's `_course/style/style.md` → Rules when they hold for this course only (only the course session writes these; a lesson session puts a proposed rule in its report). Format (append under the right heading):

```
- **<rule, imperative, specific>** — why: <the user's reason, in their words if possible>. (from <video name>, <date>)
```

Good: "**Show every figure with its unit, never a bare number** — why: 'what is 160? 160 what?' (L03, 2026-11-05)".
Not a rule: "Change the 1:15 title to say 'Projection'" (that's content).

If a new note contradicts an old rule, update the old rule and keep the latest preference. Keep the rules short. Merge similar rules.
