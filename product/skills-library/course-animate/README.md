# course-animate

A whole course of educational motion-graphics videos (e.g. 12 lessons) from voiceovers and their scripts, every
lesson in one course style, made by one course session plus one lesson session per video running in parallel, through
SYRA Studio. Several courses at once: a root session starts one course session per course (a tree). Start with
`SKILL.md`.

Built from the voiceover engine of `mostaqbal-misr-animate` (master timeline, intro/outro frame, sound design, SYRA
Studio handoff) and the drawing rules of `animate` (card contract, `data-anim` timed to each spoken word, design
tokens only, Arabic rules, editable controls, lint and QA).

What's new here:

- **Category → subcategory → course.** The category gives the primary palette (hero colours and the frame), the
  subcategory a secondary palette of support colours (`--support-N`, `--support-surface`), the brand gives the SYRA
  mark and the type. `course.py palette` merges them.
- **The look, picked by the user in SYRA Studio.** Before anything is designed, the course session suggests 3–6
  styles from SYRA Studio's library (`show_styles`), the user watches their samples and picks there, and the session
  reads the picks (`get_style_picks`) and saves each style's DESIGN.md in the course (`course.py look`). It also asks
  for the palettes every time (saved ones are offered; new ones can be for this course only, `_course/palette.json`).
  The Styles view is one for the PC, so course sessions take turns with it (`course.py slot`).
- **Several courses at once, as a tree** (`references/courses.md`): root session → one course session per course →
  one lesson session per lesson. Each course session asks the user its own questions; the root watches every course
  (`course.py phase`, `fleet`, `wait-fleet`). The GPU and HyperFrames-check slots are counted for the whole PC
  (`~/.course-animate/locks`), and lesson sessions can prepare their own lesson when its transcript arrives late
  (`course.py wait-raw`), so a course's lessons start right at the user's yes to the sample.
- **Projects without a window** (SYRA Studio 0.5.0-beta.4+): every lesson's project opens with `window: false` and
  is closed (`close_project`) as soon as its render is queued; at most `syra_projects_at_once` (12) are open at once
  for the whole PC, every course together (`course.py slot take syra`). The sample gets a window (`show_project`) only
  when the user plays it.
- **One course style per course** (`<course>/_course/style/`): the frame, the visual and sound language, the music
  bed, and a course plan with series devices and per-lesson reserved ideas, so parallel sessions stay one series.
- **Background transcription** of every lesson before the style exists (`transcribe_all.py`, `transcribe.py --raw`);
  `prepare.py` moves each transcript onto its lesson's timeline later. The script's text goes to Whisper as a prompt.
- **Two checkpoints** with the user: the frame (`sample.py --frame`), then a 3-second sample made through the whole
  pipeline including SYRA Studio and sound (`sample.py`).
- **Parallel lesson sessions** that never ask: progress in `_course/status/` (`course.py mark/status`), a watcher for
  the course session (`course.py wait`), slots so Whisper and HyperFrames checks take turns
  (`_course/locks/`), `wait_render.py` for SYRA Studio's one-at-a-time render queue, `course.py sheet` to see every
  lesson side by side, `course.py report`.
- **Music:** one bed per course (`music_bed.py` fits it to each lesson; `compose_bed.py` makes one when there's
  none).

Tested on 22 Nov 2026 with a 3-lesson test course (Windows TTS voices): init, background transcription, prepare-all,
both palettes into tokens and controls, frame preview build + HyperFrames check + render + QA, music bed looping,
status/mark/idea/wait/sheet/report, the GPU slot between two processes. The SYRA Studio steps (handoff, sound,
render queue) are unchanged from `mostaqbal-misr-animate` and weren't run in that test.

Added 23 Nov 2026 (style pick, palettes prompt, several courses): the new `course.py` commands (phase, look, slot,
wait-raw, fleet, wait-fleet) and the machine-wide slots were run on the test course; the SYRA Studio style tools were
called for real (`list_styles`, `get_style`, `get_style_picks`); `show_styles` with a user picking, and a real
multi-course run, were not.

Added 24 Nov 2026 (projects without a window, after SYRA Studio step 36): the `syra` places (`course.py slot take|free
syra`, refreshed by `mark`) and the new `fleet` line were run on the test courses. SYRA Studio's side (`window: false`,
`close_project` with a queued render, 12 flows at once, 24 idle projects) was proven in its own step 36 report. On
0.5.0-beta.4, a copy of the reel-01 fixture went through the lesson's SYRA Studio steps: a `syra` place,
`open_project` with `window: false`, `get_project`, `list_sounds`, `begin_task`, `lint`, `contact_sheet`, `render`,
then `close_project` during the render (it ended the open task and listed the render), the place freed,
`wait_render.py` and `job_status` complete (h264 + aac, 10.0 s, the frame matching the preview). Reopening gives the
same `projectId` (the folder's name); `show_project` and `close_project` on the sample path worked too. A real course
run hasn't happened yet.

Install: copy this folder to `~/.claude/skills/course-animate` (with this machine's `config.local.json`).
Tests: `python -m pytest tests` in `scripts/`.
