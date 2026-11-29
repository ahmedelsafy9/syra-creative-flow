# Story intelligence and creative direction

## 1. Story intelligence -> `plan/visual_narrative.json`

Read the whole transcript (`transcript.txt`) and `plan/timeline.json` before any picture.
For the video, write: the educational objective (one sentence), the audience, the arc (hook, problem, explanation, turn, close).
For every narration segment, decide its job:

| Job | Typical treatment |
|---|---|
| hook / emotional claim | creative visual metaphor, cinematic layered scene |
| definition / key term | kinetic typography, the term written by the pen |
| cause -> effect, process, sequence | progressive construction, diagram that builds, path animation |
| comparison / not-this-but-that | split composition, spotlight switch, before/after wipe |
| abstract idea | metaphor made concrete (a ghost, a storm, a bridge) |
| numbers | counters, charts drawn by the pen |
| list | numbered beats, one visual change per item |

Mark what must be SHOWN and what can stay in narration (not every word needs a picture: clutter kills clarity).
Never drop spoken content: every second of the voice belongs to a scene (`hp.py sync` refuses gaps).

## 2. Creative direction (the Hybrid Creative Director)

Decide alone: scene concepts, metaphors, composition, colour, assets, motion, transitions, timing.
Ask the user only for decisions that change the identity, the narrative or the scope (a whole new style, cutting
or reordering the story, going far beyond the requested length or effort). Then: state the problem, show 2-3 real
alternatives with their consequences, recommend one, wait.

### Invent this video's style (never reuse one)
Every video gets a look born from ITS script; presets and earlier looks are off-limits (the registry
`<HP>/style-registry.json` holds every delivered style; `hp.py style <work> check` refuses a repeat of surface + line,
the Arabic font pair, or most of the accent palette). Derive the style from the subject's own world:
- **Surface** the pen draws on, chosen for the story: kraft paper, slate chalkboard, blueprint, school notebook,
  glass board, newsprint, linen, a lab notebook, a map, parchment, a whiteboard with marker ghosts... (`--surface-kind`).
- **Line** of the pen: thin technical ink, brush marker, felt tip, chalk, ballpoint, fineliner with hatching (`--line-kind`);
  stroke widths and caps follow it (one stroke weight family for the whole video).
- **Palette**: ink + 2-3 accents with fixed roles (hero word, danger, light), never the colours of an earlier video.
- **Type**: an Arabic heading + body pair not used before (`hp.py fonts <work> add "Family"`: Reem Kufi, El Messiri,
  Amiri, Aref Ruqaa, Rakkas, Marhey, Changa, Lemonada, Mada, Readex Pro, Alexandria, Markazi Text, Noto Kufi Arabic,
  IBM Plex Sans Arabic, Almarai, Harmattan, Zain, Playpen Sans Arabic...), plus a Latin face.
- **Texture and light**: grain, paper fibres, chalk dust, smudges; where light comes from.
- **Cast and motifs**: drawn in the same line; a colour that tracks one idea through the video.
Write all of it in `hf/shared/style.css` (`--style-name`, `--surface-kind`, `--line-kind`, colours, `--font-*`) and
`project.json.direction`; after delivery `hp.py style <work> register`. A user who asks for a known style explicitly may
get it (`register --force`), and the reason is logged.

### Scene concepts
For each scene explore at least two genuinely different ideas (literal, metaphorical, typographic, diagrammatic),
score them on clarity, originality, teaching value, emotion, visual potential, feasibility, accuracy, and keep the best.
Do not take the first literal illustration. Never bend a fact for a picture.

Visual languages available, ALL put on the board by the pen (use what fits, never all at once): line drawing, editorial illustration,
rich layered illustration with light and depth, kinetic typography, scientific/diagram visualisation, visual
metaphor, mixed media (photo/vector/texture), 2D and 2.5D, selective 3D (CSS 3D planes), cinematic camera,
particles and light effects.

## 3. Visual diversity manager

Every scene records in `project.json` -> `scenes[i].diversity`:
`composition, art_style, palette, motion, camera, transition, metaphor, illustration, typography, depth`.
Before designing scene N run `hp.py diversity <work>`: it shows repeats between neighbours and fields stuck on one value.
Repetition is allowed when it is a deliberate motif (say why in the scene's design file); otherwise change it.
Do not force variety that hurts continuity: the identity (palette roles, type, cast) stays.
