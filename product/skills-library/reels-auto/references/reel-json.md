# reel.json: the plan

`new_reel.py` writes a skeleton. You fill it in. Times are seconds on the **re-timed** timeline, and
word indices (`w12`) come from `transcript.txt`. Indices never change when you re-time, so beats stay
attached to their words.

## Top level

| key | value | notes |
|---|---|---|
| `title` | text | the reel's title (used for the brief and the review page) |
| `brand` | folder name in `brand/` | default from `config.json` |
| `light` | 0.0 (dark) … 1.0 (bright) | where the reel sits in the story's light. It drives the house grade on AI clips and is `var(--light)` for cards |
| `accent` | `null` or a hex colour | a secondary colour, **only when the user asks** for one. Cards use it as `var(--accent)` (defaults to the brand silver) |
| `show_brand` | true / false | false blocks the brand's name and mark from every card (the build fails if one appears) |
| `constraints` | list of text | binding production constraints copied from the script |
| `timing` | object | see below |
| `cast` | list | optional: only a person who must recur across shots (see below) |
| `beats` | list | the reel, in order (see below) |
| `closing` | object | how the reel arrives at the closing logo (see below) |
| `sound` | object | see `sound.md` |

## timing

```json
"timing": {"lead_in": 0.25, "tail": 0.0, "pauses": [{"after_word": 23, "sec": 0.35}, {"after_word": 14, "sec": -0.5}]}
```

- `lead_in` is the silence before the first word. The VO's own leading silence is trimmed first.
- A positive `sec` adds silence after that word. A negative one shortens the gap that's there (never
  below 0.06 s).
- Cuts land at the quietest point between the two words, with short fades.

## cast

```json
"cast": [{"id": "learner", "description": "<who, in one line: age, look, clothes>", "image_prompt": "<a reference still of them, 9:16>"}]
```

**Optional, and the exception.** By default there is no cast: each AI shot describes its own subject (often a person) in its own prompts. Add a cast member only when the story needs the same person in more than one shot. Then
those shots list `"cast": ["learner"]`, and their prompts repeat the same description word for word.
The autopilot creates a Flow character only for text→video shots that use one; image→video shots take
the person from their still.

## beats

Beats are contiguous. A beat runs from its start to the next beat's start, and the last one runs to the
closing frame.

| key | value | notes |
|---|---|---|
| `id` | letters/digits/-/_ | also the card file name `cards/<id>.html` |
| `from_word` | word index | the beat starts at this word (minus `lead`, default 0.12 s). The first beat always starts at 0 |
| `at` | seconds | instead of `from_word`, for a beat that starts in a pause |
| `medium` | `"ai"` or `"mg"` | |
| `captions` | true / false | the brand caption style over this beat's words. Decide per moment |
| `overlap` | `[before, after]` seconds | lets this beat's card start earlier or end later than the beat, over its neighbour, for a transition the card designs itself |
| `treatment` | one sentence | **required on MG beats**: the idea of the beat in your own words. Compared with earlier reels to avoid repeats |
| `shot` | object | **required on AI beats** (see below) |

An AI beat may also have `cards/<id>.html`. It's drawn over the footage (a transparent overlay).

### shot

```json
"shot": {"id": "s01", "mode": "i2v", "length": 6, "purpose": "...",
         "image_prompt": "...", "video_prompt": "...", "check": ["..."], "in": null, "speed": 1.0}
```

| key | notes |
|---|---|
| `id` | the file the human saves: `inserts/<id>.mp4`. Two beats may share one shot (different `in` points) |
| `mode` | `t2v` (text → video) or `i2v` (a still first, then image → video). Choose per shot: see `prompts.md` → "t2v or i2v" |
| `length` | one of `config.json → generator.lengths`. Must cover `in` (default 0.5 s, the model's settle-in) + the beat × `speed` |
| `purpose` | plain words for the human: what the shot must make the viewer feel or understand |
| `image_prompt` / `video_prompt` | see `prompts.md` |
| `check` | what the human verifies before sending the clip back |
| `in` | where in the clip the beat starts. Empty = `ingest.py` picks the steadiest sharp window |
| `speed` | 0.85–1.15 to fit a clip to a beat without a visible change |

## closing

```json
"closing": {"transition": "fade", "at_word": null, "at": null, "hold": 2.5}
```

Every reel ends held on the brand logo (`brand.json → closing.image`), alone: no lines, no sound mark.
- `transition`: how the logo arrives: `cut`, `fade`, `zoom` or `wipe`. Choose it for the last line's mood,
  and don't fall into the same one every reel.
- By default the logo arrives 0.4 s after the last word. `at_word` brings it in on a word, so it can land
  while the last line is still being said. `at` gives an exact time.
- `hold`: how long the logo stays (at least `brand.json → closing.image_hold_s`).
- A brand without a closing image falls back to a typographic closing with `lines`.
