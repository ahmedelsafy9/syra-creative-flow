# House rules for course-animate

Read this before every lesson, every course style and every round of fixes. These override the defaults in SKILL.md.
A rule for every course goes here; a rule for one course goes in its `_course/style/style.md` → Rules.
Add a rule whenever a correction would apply to future courses too (format in references/direct.md).
Keep it short: merge, don't pile up.

## The bar
- **Every lesson must be impressive: designed with full creative effort, layered and alive, never a slideshow or a template filled in** — why: "the only rule is to make impressive videos!" (owner, 2026-11-22)
- **Every lesson of a course must clearly match the others: same frame, palette, type, logo, series devices, sound language and music** — why: "they should all have the same style, and feel like a part of a series." (owner, 2026-11-22)
- **Design the body of every lesson fresh, in the course's language; never reuse a scene layout from another lesson, and check ideas.md** — why: matching is the frame and the language, not copies.

## Course and category
- **A course's colours come only from its category's primary palette and its subcategory's secondary palette, exactly as the user gave them** — why: "each course is a part of a category so expect a color palette"; "there is a category then a subcategory which has a bunch of courses." (owner, 2026-11-22)
- **Primary is the hero and the frame; secondary (support) colours are for diagrams, charts, icons, highlights and secondary cards only** — why: the user's choice for the secondary palette: "support colors". (owner, 2026-11-22)
- **The SYRA mark is visible the whole time, in every lesson, intro and outro included** — why: "make it visible all the time." (owner, 2026-11-22)
- **The frame shows "Lesson N of <count>" and the lesson's title** — why: owner, 2026-11-22.
- **Before anything is designed, the course session asks the user to pick the course's look from SYRA Studio's style library, and asks for the palettes, every course, even when saved ones exist** — why: "It should prompt him to pick a style from the SYRA studio before proceeding"; each course session "is gonna prompt for the style, also the color palettes." (owner, 2026-11-23)
- **The picked look gives the materials, drawing, motion and sound character; the palettes replace its colours and the brand's logo rules replace its logo** — why: what the person asks for wins, then the brand rules, then the style (SYRA Studio's own order).
- **Several courses run as a tree: a root session starts one course session per course, each course session starts its own lesson sessions** — why: "The main session is gonna open n main sessions, which correspond to the courses, and then each one's gonna open its 12 or whatever number of sessions." (owner, 2026-11-23)
- **Never decide a course's look or palettes for the user from the root session, and never touch another course's files, sessions or SYRA Studio projects** — why: each course is the user's to decide, in its own session.
- **Lesson sessions never change the course style, the plan or course.json; only the course session does, and never while lessons are running** — why: a change mid-run splits the course into two looks.

## Voice & sync
- **Never alter the voiceover: no cuts, moves, speed changes or level changes, and the video is exactly as long as the master timeline** — why: every graphic and sound is timed to its words. (setup)
- **The script is the spelling, the voice is the timing** — why: Whisper mishears names and terms; the script has them right, but the narrator may have said something else.

## On screen (the animate drawing rules)
- **Every moment of the body has something designed on screen; no stretch of bare background** — why: there is no person on screen. (setup)
- **Time each graphic to the word it illustrates (data-anim-word)** — why: "appear as I say the words". (animate guide)
- **Use only colours, fonts and shapes from the course's tokens; no generic default look** — why: every video must look like the brand. (animate guide)
- **Use the real logo of any organisation or product named, fetched, never redrawn** — why: animate guide.
- **Never captions or subtitles of any kind, including SYRA Studio's; words on screen are designed elements** — why: "they look cheap; these are motion graphics videos." (owner, 2026-11-02)
- **Nothing runs off screen; check the intro, every scene's hero frame and the outro before handing over** — why: QA.

## Sound
- **Every lesson has the course's music bed under it and its own sound effects on top, designed moment by moment** — why: "yes, both. but the music bed should fit with the educational style." (owner, 2026-11-22)
- **The same event sounds the same in every lesson of a course (sound.md)** — why: the series must sound like one.
- **SYRA Studio's sound library is a starting point, not a limit: read it fresh every time, and make the sound when nothing fits** — why: the pack will change. (owner, 2026-11-02)

## Running unattended
- **Lesson sessions never ask and never wait: decide, note it, keep going; mark failed only after a second try** — why: the user starts the course and leaves; everything must be done when they come back. (owner, 2026-11-22)
- **Always pass projectId to SYRA Studio's tools** — why: a dozen projects are open at once; without it a tool acts on someone else's lesson.
- **Every SYRA Studio project opens without a window (`window: false`), only with a `syra` place, and is closed with close_project as soon as its render is queued** — why: with several courses, one window per lesson was "60 tabs" and SYRA Studio crashed; a project in a window costs ~0.43 GB, in the background 0.09–0.28 GB, and queued renders survive the close (SYRA Studio step 36). (owner, 2026-11-24)

## Arabic / mixed text
- **Word-split Arabic titles sit in class="ar" (RTL), never class="mixed"** — why: inline-block word spans are ignored by bidi, so the words came out reversed in testing. (build test, 2026-10-03)
- **Never split Arabic into letters or letter-space it** — why: it breaks cursive joining.
- **On-screen English terms stay in English, as the narrator said them** — why: translating changes their voice.

## Learned from corrections
<!-- append new rules here: - **rule** — why: reason. (course/lesson, date) -->
