# Visual storytelling: from a script to a plan

A whiteboard video fails when it illustrates sentences. It works when it shows one idea growing.
Plan the whole video before drawing any of it.

## 1. Understand the script

Read all of it, then answer in writing (these go into `src/storyboard.json → direction`):

- **Message.** What should the viewer understand at the end, in one sentence?
- **Turn.** Where does the script change direction (problem → cause, cause → fix, before → after)?
  Those are scene boundaries. Sentences are not.
- **Audience and tone.** A lesson for children, a product explainer, an internal briefing: this
  decides how literal, how dense and how playful the pictures are.

## 2. Find the metaphor

Ask of each idea: what picture makes it obvious? Literal is right for facts (the parts of a plant,
a process with real steps). For ideas, a metaphor usually says more:

| idea | literal | better |
|---|---|---|
| saving over time | a piggy bank | a sprout growing out of a stack of coins |
| a bottleneck | a slow machine | a wide road squeezing into one lane |
| an idea that develops | a light bulb | a bulb whose filament is a sprout, later a rocket |
| trust | a handshake | a bridge two people build from both sides |

Prefer **one metaphor for the whole video** that can change state: it gives you continuity for
free (the same object comes back, grown, broken, repaired) and gives the transitions a reason.

## 3. Scenes are ideas; beats are moments

- A **scene** is one board. Start a new one when the idea changes, not on a timer. A scene can hold
  five sentences or one.
- A **beat** is a moment inside a scene when something starts to be drawn. Tie it to the word that
  names it. Several beats build one composition while the speaker develops the idea.
- Do not give every sentence a drawing. Let some sentences only add a label, an arrow, an underline,
  or nothing. Stillness under an important sentence is a choice; a finished board that sits for many
  seconds should be gaining something small.
- The hero of a scene (the answer, the key word, the punchline) lands **last** and then holds for
  about a second.

## 4. Compose the whole board first

Before any stroke, decide what the finished board looks like: where the main drawing sits, where the
title goes, what stays empty. Then decide the order things arrive in. A board that is planned
finished-first never ends up with a label squeezed into a corner.

- Vary across the video: a diagram, then one huge object, then a small character in a big space,
  then words alone. Five boards with the same centred drawing and a label under it is a template.
- Reading order is drawing order: for English, left to right and top to bottom; for Arabic, right
  to left. Put the first thing spoken where the eye starts.
- Leave margins (about 80 px on a 1920×1080 board) and real empty space. Crowded boards read as noise.

## 5. Continuity between scenes

No scene should arrive by a hard cut. Choose per boundary:

- **The same object returns** (`drawn: true` in the next scene) and changes: the strongest link.
- **A morph** (`wb.morph`): the lines of one drawing flow into the next. Use it once or twice, at a
  turn in the argument.
- **A camera move** (`wb.look`) inside a scene: push in on a detail, pull back to the whole.
- **A slide or fade** between scene files (`slideTransition`, `fadeTransition`): the board moves on
  like a camera panning along a long wall. Slide in reading direction.

## 6. The hand

The hand is a performer, not a cursor. It should draw the things that matter and stay out of the
way otherwise:

- Titles, hero drawings, the answer: with the hand.
- Fine background texture, a guide line, things carried over from the last scene: no pen
  (`parallel: true`, `data-nohand`, `drawn: true`).
- A dense scene where the hand would cover the thing being explained: `hand: false` for that piece
  or that scene.

## 7. Write the scene specification

For each scene in `src/storyboard.json` write `intent` (the picture and why), `composition` (where
things sit, what arrives last) and the `beats`. This is the contract between planning and code:
the scene file reads its start, its end and its beats from here, so changing the plan never means
hunting numbers in code. Example: `examples/proof-of-concept/src/storyboard.json`.

Check the plan against the voice before drawing: a beat every 1.5–4 seconds is comfortable; a big
drawing needs 2–5 seconds of voice to live in; three objects named in two seconds can only be three
quick marks.
