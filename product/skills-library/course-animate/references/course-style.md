# The course style: what it holds, and how it is made

One course style per course, made by the course session in Phase A (`orchestrate.md` → A4) from the look the user
picked in SYRA Studio's style library and the palettes they gave (A2), approved by the user at the two checkpoints,
then read (never changed) by every lesson session. It is two things:

1. **The frame**, the same in every lesson: background, intro, outro, the logo overlay and their fixed sounds, plus
   the music bed. Files in `chrome/`, placed by `build_composition.py` (the bed by `music_bed.py`). Only their words
   change per lesson.
2. **The language** for the body of every lesson: `style.md` (how it looks and moves), `sound.md` (how it sounds),
   `stills/` (approved frames). A description, **never a set of templates**: each lesson's body is designed fresh.

## The folder (`<course>/_course/style/`)

```
look.json             the SYRA Studio style(s) the user picked, best first, with their note (course.py look)
look/<id>.md          each picked style's DESIGN.md (get_style), unchanged: the look's reference
style.json            the frame: pieces, lengths, placement, fixed sounds, music, fields
tokens.json           colours (the category's primary + the subcategory's secondary palette, exact; or the course's
                      own, _course/palette.json), fonts (the brand's when it sets them, else the look's), radius,
                      shadow, motion
tokens.css, tokens.resolved.json, fonts/      made by design.py build --style <this folder>
chrome/               background.html, intro.html, outro.html, overlay.html, syra-mark.svg, the frame's sounds,
                      music-bed.wav (chrome/x.svg is style/x.svg inside a fragment)
style.md              the visual language (below)
sound.md              the sound language (references/sound.md → A course's sound.md)
stills/               4–8 frames from the approved frame preview and sample
```

## style.json

```json
{
  "fields": {
    "course_title": "the course's title",
    "chapter": "Chapter N",
    "chapter_title": "the chapter's title",
    "lesson_label": "Lesson N of 12",
    "lesson_title": "the lesson's title",
    "next_label": "Next lesson / Course complete",
    "next_title": "the next lesson's title, or the course title on the last one"
  },
  "intro":      { "file": "chrome/intro.html", "duration": 5.0, "placement": "before", "enter": "none" },
  "outro":      { "file": "chrome/outro.html", "duration": 5.0, "placement": "after" },
  "overlay":    { "file": "chrome/overlay.html", "during": "all" },
  "background": { "file": "chrome/background.html", "enter": "none", "exit": "none" },
  "sounds": [
    { "file": "chrome/intro-sting.wav", "at": "intro", "offset": 0.0, "volume_db": -6 },
    { "file": "chrome/outro-tail.wav", "at": "outro", "offset": 0.2, "volume_db": -9 }
  ],
  "music": { "file": "chrome/music-bed.wav", "from": "intro", "to": "end", "volume_db": -22,
             "fade_in": 1.5, "fade_out": 3.0, "duck_db": -12 }
}
```

- `fields`: the words that change per lesson. `course.py fields <course> <n>` produces all of these (also
  `course_subtitle`, `chapter_number`, `lesson_code`, `lesson_number`, `lesson_count`); list only the ones the frame
  shows. A fragment shows one as `{{lesson_title}}`, and gives it `data-control="text"` so its words can be changed
  in SYRA Studio. Leave room: the longest lesson title in `course.json` must fit (check it in the frame preview).
- `intro.placement`: `before` = the intro plays first and the voice starts when it ends (the usual choice for a
  course: a clean title moment); `over` = over the voice's first seconds. `outro.placement`: `after` or `over`.
- `overlay.during`: `all` (the SYRA mark is visible the whole time, the user's rule) or `body`.
- `sounds`: the frame's fixed sounds (`at`: `intro`, `outro`, `body` or seconds; `offset`; `volume_db`).
- `music`: the bed (`music_bed.py` reads it). `from`/`to`: `intro`, `body`, `end` or seconds.
- Each piece takes `enter`/`exit` like a card. The frame's fragments follow the card contract
  (`storyboard-and-cards.md`), with ids prefixed by the piece's name (`intro-title`…) and timings from the piece's own
  start (`data-anim-at`).

## Designing the frame

The frame is what a learner sees twelve times. Make it worth it:

- **The intro** is the course's signature: the course title small, the chapter, "Lesson N of 12" and the lesson
  title big, built with the motion the body will use. It should feel like the same doorway every time, with a new
  name on it. 4–6 s; nothing in it should need the voice.
- **The outro** closes the lesson and points forward: "Next lesson" and its title (or "Course complete"), the mark.
  4–6 s.
- **The background** gives the body its depth: the palette's ground with a quiet texture, grid or light that never
  competes with a scene. It is under every scene; scenes may cover it fully.
- **The overlay** is the SYRA mark in one corner (`brand/brand.json → logo_rules`), always on, plus at most one small
  quiet element (the lesson code, a chapter tag in its accent). Scenes keep that corner free.
- **Chapter colour:** the plan gives each chapter one accent; the intro and the overlay's tag can carry it.
- Check the frame with the longest lesson title, the shortest, and the last lesson's outro.

## style.md: the visual language

Written before the lessons start (Phase A), from what the frame preview and the sample actually do, and concrete
enough that twelve sessions reading it would design in the same course, open enough that they design different
lessons. Sections:

- **In one paragraph:** what this course feels like and why it suits its learners and topic.
- **The look:** the picked style(s) and the user's note; what this course takes from each (materials, drawing,
  motion, transitions, how it shows things, sound) and what it leaves (anything that fights a long lesson, the logo
  rules or the palettes); the **colour map**: each of the style's colour jobs → the palette role that replaces it.
- **Colour:** each token's role (the hero colour, what is never text, how much of the frame is accent), the chapter
  accents, **which support colour plays which supporting role** (steps, the two sides of a comparison, icons,
  highlights, secondary cards), the contrast pairs to avoid.
- **Type:** which font for what, the size scale actually used, weights, how numbers and units are set, Arabic with
  English when the course has both.
- **Composition:** margins and grid, how much is on screen at once, where the eye goes first, how the logo's corner
  stays free.
- **Motion:** speeds, eases, how elements enter and leave, how scenes change from one to the next, what moves
  constantly (or never), how a scene stays alive when the narration lingers.
- **How this course shows…:** a key term, steps and processes, a do/don't, a comparison, a checklist, a worked example,
  a number, a person or a room (figures: how they are drawn, if at all), a quote. As principles, never one layout.
- **The series devices:** the same list as `plan.md`, with how each looks in this style.
- **Do and don't:** what makes it this course, what would break it.
- **Rules:** lessons from the user's notes that hold for this course only (format: `direct.md`).

## Changing the style later

Only the course session changes it, and never while lesson sessions are running: a change mid-run would split the
course in two looks. A note that is about the style itself ("the intro is too long, everywhere") after the course is
made: change `chrome/` or `style.json`, then each lesson's project gets the change through SYRA Studio's tools (its
session, or the course session lesson by lesson). Say which lessons have it.
