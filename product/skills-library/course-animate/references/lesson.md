# A lesson session: one lesson, start to finish, alone

You make one lesson of a course. The course session has already done everything that must be the same for every
lesson: the look the user picked in SYRA Studio, the course style (frame, colours, type, music, sound and visual
language), the plan, and usually your lesson's timeline and transcript. The other lessons' sessions are working right
now (other courses' too, when several run at once), and the user is away.

So: **never ask a question and never wait for an answer.** When something is unclear, decide what serves the lesson
and the course best, note the decision in your report, and keep going. When something fails, try once more in a
sensible way; if it fails again, mark the lesson `failed` with what happened and stop: the course session will come
back to you.

Report every step: `python <SKILL>/scripts/course.py mark "<course>" <n> --step <step> --note "<one line>"`. The course
session watches these; a lesson that goes quiet for long looks stuck.

What you share with the other sessions, and how not to step on them:

- The course style (`_course/style/`, the look in `style/look/` included), `plan.md`, `course.json`, the palettes
  and the brand: **read only**. Never change them.
- `ideas.md`: add to it only with `course.py idea` (others write at the same time).
- SYRA Studio: your project only, **always with its `projectId`**, opened without a window, and only while you hold
  a `syra` place (at most `syra_projects_at_once` projects are open for the whole PC). Never touch another project.
- The GPU and memory: the scripts take turns on their own, across every course on the PC (`[slot] waiting…` means
  another lesson is using it; let it wait). Run `render.py --check-only` in the background if your shell would time out, and come back when it ends.
- SYRA Studio renders one at a time for everyone, every course: waiting in its queue, even for hours, is normal.
- Never use SYRA Studio's Styles view or `get_style_picks`/`show_styles`: the look is chosen; it is in
  `_course/style/look/`.

## Step 0 — Take in the course

Read, in this order, all of it: `<SKILL>/RULES.md`; `_course/course.json`; `_course/plan.md` (the arc, the series
devices, and your lesson's section closely); `_course/style/style.md` and `sound.md`; the look the user picked
(`_course/style/look.json` and each `look/<id>.md`: a reference for materials, drawing, motion and how things are
shown, never a template, and never its colours: the course's palettes replace them as `style.md` maps them); and
**look at** the pictures in `_course/style/stills/`; `_course/ideas.md`; your lesson's script (`course.json → script_text`, or the original
script file); `references/storyboard-and-cards.md` and `references/arabic-and-mixed-text.md`. Then
`course.py mark … --step started`.

You are making one episode of a series the learner watches in order. The frame and the series devices are the
course's; the body is yours to design, fresh and as well as you can.

## Step 1 — The transcript

**If your lesson isn't prepared yet** (`course.py status` shows no `prep` for it: its transcription was still running
when the sessions started): `python <SKILL>/scripts/course.py wait-raw "<course>" <n>` until it exits 0 (exit 3 =
still running, run it again; exit 1 = it failed, do what it prints), then
`python <SKILL>/scripts/course.py prepare-all "<course>" --lesson <n>`.

Your work dir (`_course/lessons/LNN`) is then prepared: `metadata.json`, `chrome.json`, `public/voiceover.wav` and the
transcript, all on your lesson's timeline (the voice starts after the intro). If `transcript.json` is missing, run
`python <SKILL>/scripts/transcribe.py "<voiceover>" --workdir <workdir> --language <course language>` (it waits for
the GPU if another lesson has it).

Check it against the script: read `transcript.report.json` and `transcript.txt`; fix every word Whisper got wrong
(names, terms, numbers) **in `transcript.json`, only its `text`**, never `start`/`end`. The script is the spelling;
the voice is the timing. Where the narrator said something different from the script, the voice wins.
`python <SKILL>/scripts/find_words.py <workdir> "<term>"` gives exact times; `--at 1:15` shows what's said there.

## Step 2 — Plan the lesson (`storyboard.json`)

- `chrome.fields`: `python <SKILL>/scripts/course.py fields "<course>" <n>` prints them; paste them in.
- The body (`chrome.json → body`) is entirely yours. Every moment of it has a designed scene; there is no person on
  screen.
- **Design for the idea, not the sentence.** For each passage, find what it's really about and show that: a process
  that builds, two ways side by side, a room seen from above with where to stand, a voice's volume as a shape, a
  checklist that ticks itself, a figure that grows. Key words and numbers land **as they are said**
  (`data-anim-word`).
- **The series devices** (`plan.md`) are how this course does its recurring moves: when your lesson opens its
  question, sets a key term, shows a do/don't, recaps, use the device, designed for this content. Use your chapter's
  accent as the plan says.
- **Your reserved ideas** (your section of `plan.md`) are yours; ideas in `ideas.md` from other lessons are not: an
  idea already used needs a different form here. If the sample covered your lesson, start from its cards
  (`_course/sample/cards/`), re-timed to your timeline.
- **Rhythm.** Vary scale, density and pace with the narration: a big single statement, then a rich build-up, then a
  calm moment. A scene stays at least 1.5 s; past ~8 s, reveal something new in it.
- End the body with the course's recap device, then the outro takes over.

Write the scene list (time · what appears) into your report later instead of asking anyone about it.
`course.py mark … --step storyboard`.

## Step 3 — Logos and pictures

For every organisation, product or tool named on screen: `python <SKILL>/scripts/fetch_logo.py <workdir> "<name>"`.
Never redraw a logo; when none is found, leave it out and note it. Simple figures, rooms, icons, diagrams you build
yourself in SVG, in the style's language, are welcome.

## Step 4 — The scenes (`cards/<id>.html`)

Follow the card contract and the drawing rules (SKILL.md → Drawing rules). Every scene gets the effort of a hero
shot: layered, alive, precise, and clearly this course. Keep the overlay's corner free. Declare editable controls.
`course.py mark … --step cards`.

## Step 5 — Build and check

```
python <SKILL>/scripts/build_composition.py <workdir>
```

Fix every `[ERROR]`; treat warnings as defects unless you can say why one is fine. Then the controls at their limits
(`--controls max`, `render.py <workdir> --check-only`, build normally again), then `render.py <workdir> --check-only`
on the normal build. **Look at its snapshots** and at `build_report.json → hero_times`: nothing off screen, nothing
clipped, the logo corner free, every scene readable. Fix and check again until clean. `course.py mark … --step checked`.

## Step 6 — Into SYRA Studio

1. `python <SKILL>/scripts/syra_handoff.py <workdir> --name "<the project name in your brief>"`.
2. **A place in SYRA Studio:** `python <SKILL>/scripts/course.py slot take syra --owner "<course>" --part L<nn>
   --max-wait 540`. Exit 3: every place is taken by other lessons (of any course); `course.py mark … --step checked
   --note "waiting for a SYRA Studio place"`, then run it again. Waiting here is normal.
3. `open_project(<the folder it printed>, {"window": false})`: in the background, no window. Keep its `projectId` and
   pass it to **every** SYRA Studio tool from now on.
4. `course.py mark … --step in-syra --project-id <projectId> --project-dir "<its folder>"`. Marking keeps your place
   yours; a place not marked for 4 hours is taken back.
5. `begin_task("Finishing L<nn>", projectId)`, `lint`, fix every error through the tools, `end_task(projectId)`.

## Step 7 — Sound

Read `references/sound.md` and the course's `style/sound.md` first.

1. **The music bed** (the same music in every lesson): `python <SKILL>/scripts/music_bed.py <workdir>` cuts it to your
   timeline and prints its start and levels. Then `import_media([its file], {"folder": "sounds"})`, `add_clip` at that
   start on a track of its own, `set_clip_audio` with the volume it printed, `duck_music` with its duck level.
2. **The effects**, moment by moment, in the course's sound language: the same kind of event sounds the same in every
   lesson of the course (`sound.md` says which sound for which event), the special moments sound special, silence is a
   choice. `list_sounds` fresh, or make the sound (`sound.md` → Making a sound). One task, a group per passage,
   `set_clip_audio` for each clip. The voice always stays clear.
3. `course.py mark … --step sound`.

## Step 8 — Your own check (instead of the user's)

`get_project`, then `contact_sheet` at: the intro, every scene's hero moment, the recap, the outro (10 frames per
sheet; several sheets). Check what the user would: the frame and logo exactly as the course has them with your
lesson's words; nothing off screen or clipped; colours and type only the course's; each scene readable and alive; no
scene a near-copy of one in `ideas.md`; every sound sitting on its picture (`get_project`'s clip list against the
scenes' times). Fix through the tools (a task per round). `lint` clean.

## Step 9 — Render

1. `render("high", projectId)`. `refused_lint_errors`: fix, render again. Keep the `job` id and `output`.
2. **Close the project at once:** `end_task(projectId)` if a task is open, `close_project(projectId)` (its answer
   lists your render under `renders`: it keeps going), then
   `python <SKILL>/scripts/course.py slot free syra --owner "<course>" --part L<nn>`. Your place goes to the next
   lesson while yours waits in the queue. `course.py mark … --step rendering --note "queued; project closed"`.
3. `python <SKILL>/scripts/wait_render.py "<project folder>/<output>"`, in the foreground. Exit 3 = still waiting:
   `job_status(id)` (its queue position goes in a `course.py mark … --step rendering --note "<position>"` so the course
   session sees you're alive), then run it again. Exit 0: `job_status(id)` must say complete. A failed job: open the
   project again (Step 6, 2–4), render once more and close it; failed again → mark `failed` with the job's message.
4. `python <SKILL>/scripts/render.py <workdir> --from "<project folder>/<file.path>"`: the copy in
   `<course>/output/`, QA, the review page. `course.py mark … --step rendered --render "<the output path>"`.

## Step 10 — QA

**Look** at `<workdir>/qa/contact_sheet_*.png` and the QA output: length, the voice in sync, the frames. A real defect
(text off screen, a broken scene, the voice drifting, a missing logo overlay): take a place and open the project
again in the background (Step 6, 2–4: use the `projectId` it returns), fix through the tools and render once more
(back to Step 9, which closes it again). Taste-level polish doesn't justify a second render; note it instead.
`course.py mark … --step qa-ok`.

## Step 11 — Done

1. Add your scene ideas: `python <SKILL>/scripts/course.py idea "<course>" <n> "<idea> · <time>" "<idea> · <time>" …`.
2. `course.py mark … --step done --render "<the output path>" --note "<n> scenes; <anything unsure>"`.
3. Reply with a short report: the video's path and its review page; the scenes (count, and the ideas they use); the
   sounds (library or made); decisions you made alone; anything you're unsure about, with its time.

## When the course session writes to you

It may send a fix ("continue from Step 6", or timed notes on your render after it compared the lessons). Take a place and
open your SYRA Studio project again in the background (Step 6, 2–4), apply it through the tools
(`references/direct.md`), render again and close it (Steps 9–11), and report the same way.
