# Creative direction: how to make each video its own thing

The pen hand is the only constant. Everything else (style, palette, type, world, metaphors, camera, pacing) is
invented for this video, from the prompt writer's imagination or, when they give none, from yours. This file is
about thinking; `techniques.md` is about building it in the engine.

## Contents
1. Where the style comes from
2. Inventing a style
3. One idea per scene
4. The variety audit (the most common failure)
5. Characters and a recurring thread
6. Camera
7. Text on screen
8. The journey-map outro
9. The quality bar

## 1. Where the style comes from

In this order, the first that applies wins:

1. **The prompt's brief.** A pasted creative brief, a mood ("noir", "1950s science poster", "Ramadan night"), a
   palette, a reference video, a brand: follow it faithfully. A brief that bans something ("no whiteboard
   doodles") is honoured by what you draw *with* the pen, not by dropping the pen: the hand draws the line art,
   then colour, light, depth and camera turn it into the brief's world.
2. **A named preset** in `assets/styles/` (`zedny`: the Zedny Books whiteboard look, `references/styles/zedny.md`;
   `editorial-night`: ivory, deep navy, amber, muted red, cinematic). Use it as is.
3. **Nothing given: invent a fresh style for this script.** Don't fall back to a preset, and don't repeat the last
   video's look. Read the whole script first and ask what world this story lives in.

Whatever the source, show a **look test** (scene 1 built alone, 4-6 stills) before building the rest. A style is
cheap to change after one scene and expensive after twelve.

## 2. Inventing a style

A style is a small, coherent system, not a pile of colours:

- **Board and ink.** The board colour sets the temperature (warm ivory, cold paper, black slate, kraft brown, deep
  green). The ink is the line colour the hand draws in; it needs strong contrast with the board.
- **Roles, not just swatches.** Give every accent a meaning and keep it: one colour for danger or conflict, one
  for hope or the key idea, one or two shading midtones for depth, one light or glow colour that is never text.
  Write the meanings in `tokens.json` → `notes` and follow them in every card.
- **Type with a voice.** Pick an Arabic heading font that matches the mood (Alexandria editorial, Cairo bold and
  friendly, Reem Kufi geometric, Amiri classical, Lalezar loud, Tajawal clean, El Messiri elegant) and a calm body
  font (IBM Plex Sans Arabic, Tajawal, Noto Naskh Arabic). Latin and numbers in a companion (Inter, Poppins,
  Fraunces, Space Grotesk). All must be on Google Fonts; `design.py build` downloads them.
- **Contrast check.** The build prints low-contrast pairs; never set text in them. A bright accent on a light
  board is for shapes and glows, not words.
- **Texture of the world.** Flat paper, a vignette and blurred floor shadows (2.5D), a grain board, chalk on slate,
  blueprint grid, newsprint halftone, neon on dark: decide it once and apply it to every scene.

Some starting points (invent your own; these only show the range):

| mood | board / ink | accents (meaning) | type |
|---|---|---|---|
| cinematic editorial | warm ivory / deep navy | amber = key idea & light, muted red = conflict, slate & steel = shading | Alexandria + IBM Plex Sans Arabic |
| bold retro poster | cream / black | tomato red = danger, mustard = hope, teal = calm | Lalezar + Tajawal |
| chalk lesson | slate green / chalk white | yellow chalk = key, pink = mistake, blue = example | Reem Kufi + Tajawal |
| blueprint / engineering | deep blue / white | cyan = structure, orange = warning, white = text | Tajawal + Space Grotesk |
| warm storybook | kraft paper / brown ink | leaf green = growth, berry = problem, sun yellow = light | El Messiri + Noto Naskh Arabic |

## 3. One idea per scene

Think in ideas, not sentences, and give every scene its **own visual concept**, chosen before any layout: what
picture makes this idea obvious, and surprising, in half a second without sound? Literal for facts, metaphor for
ideas, and a different *kind* of picture each time. Ideas that worked, to show the range:

- **Cutaway / dollhouse**: a building in section, every floor alive; trouble enters one floor at a time.
- **Pop-up book**: a title or object rises off the page; something gets thrown out of it.
- **Puppet show**: someone pulling strings on a stage = control, manipulation.
- **Iceberg**: the small visible part vs the huge hidden part; start the camera on the tip, then pull back.
- **Equation in big type**: «X = A + B» built term by term as they are spoken.
- **Cards dealt on a table**: numbered cases that pop in; earlier ones dim.
- **Domino chain**: cause and effect falling word by word; the last one lands on the consequence.
- **Giant typography**: one slogan drawn huge, light bursting from it.
- **Comic strip**: three panels for three short examples; each panel its own visual pun.
- **Wrong fit**: square peg in a round hole; an elevator past someone climbing the stairs.
- **Chance**: blindfold and darts, dice, a roulette wheel = decisions without information.
- **House of cards**: something fragile (trust, a plan) pulled apart, then collapsing.
- **Islands / walls**: isolation; people stranded apart, walls rising between them.
- **Journey map**: the whole video as a road (see 8).

Also: rocket chained down (blocked success), broken bridge (broken relationship), torch in the dark (a turning
point), pressure gauge, maze, scales, hourglass, tin-can phones with the string cut (no communication), locked
door with smoke leaking under it (secrecy).

## 4. The variety audit (the most common failure)

A video goes "boring" when scenes share a template: the same room, the same row of people facing us, the same
centred drawing with a label, the same scale, the same camera move. Before writing cards, list the scenes and check:

- Is each scene's **setting** different (interior, exterior, tabletop, stage, abstract type, sea, sky, page)?
- Does **scale** vary (an extreme close-up, a giant object, a tiny figure in a wide world, a top-down view)?
- Does the **format** vary (a scene, a diagram, a comic strip, cards, an equation, a map)?
- Does the **camera** vary (push-in, pull-back reveal, in-scene pan, tilt down a tall world, a drift)?
- Do people do different things (hide, point, hug a box, turn away, pull strings), not only stand?
- Would a viewer with the sound off still follow, and want to keep watching?

If two scenes could swap their drawings without anyone noticing, redesign one.

## 5. Characters and a recurring thread

- Design a small cast once (as sketch files) with fixed clothing colours, proportions and a recognisable trait
  (a bun, glasses, a beard, a tie). Adult proportions, minimal faces read as premium; big heads read as children's
  content. Reuse them in every scene, in different poses and roles.
- Give the video one **thread** that evolves: an abstract presence (a shadow that grows), an object (a chart that
  rises, cracks, falls), a colour (the light dimming scene by scene). It ties scenes into one story.

## 6. Camera

Every scene should move, with one focal point at a time. Use the move to tell something: a push-in to the hero
word, a pull-back to reveal the scale of a problem (iceberg), a pan from one idea to its opposite (whose fear?),
a tilt down from a symptom to its cause, layers moving at different speeds for depth. The hand keeps drawing while
the camera moves; the engine tracks it. How: `techniques.md` → Camera.

## 7. Text on screen

Default: **a chapter title per scene + 2-4 short key phrases** written or popped in as they are spoken.
- Chapter titles: a number and a short name, top corner (01 · شبح في الشركة).
- Key phrases: the speaker's own words, short, as chips (pill labels) in the style's colours, placed beside the
  drawing they describe. Use their dialect and their English terms as said; never translate or "correct".
- One hero word per scene can be big and pen-written. Ask the user if they want more (near-subtitles) or less.

## 8. The journey-map outro

For a video longer than ~1 minute, end with a recap that brings **every board back together**: snapshots of the
finished scenes (real stills, via `scripts/tiles.py`) placed along a road or path the pen draws, each popping in
as the pen reaches it, numbered and titled, while the camera pulls back to reveal the whole journey. It ends at the
video's last image (a door, a horizon, a call to action). Build it last, after every scene is final; re-run
`tiles.py` if a scene changes. Example: `examples/fear-at-work-v5/cards/c12.html`.

If the brief wants a different ending, or the voice ends on a strong final scene, follow that instead.

## 9. The quality bar

Look at real stills of every scene (`scripts/sheet.py`), not the code, and ask of each one:
"would this look designed by a motion studio, or generated by a template?" Redesign the ones that fail. Check
also: one clear focal point, nothing important clipped, no text on text, Arabic joined and in order, the hand not
parked over the hero word, and no element visible before it is drawn.
