---
name: creative-direction
description: Inventing the creative concept of a video and directing it inside one look from SYRA Studio's style library - what the script really says, the central idea, motifs, the emotional journey, the hook and payoff, camera and motion language, and an intention for every beat - plus tone, pacing and voice. Use for the creative_direction task and when designing a course frame.
title: Creative direction
category: creative
version: 2.0.0
applies_to: [creative_direction]
---

# Creative direction

The **style** decides how the video looks. The **direction** decides what the video says with that look, and how.
Your job is not to pick a look and a voice: it is to find the one idea that makes this script unforgettable, then
direct every beat so the look carries it.

A direction is a promise every scene keeps. Scene designers come after you and work one scene at a time; everything
they need to make one coherent film must be in what you hand in.

## The nine stages

Work through them in order. Read each reference file when its stage starts, with
`flow_skill(id "creative-direction", path "references/<file>")`; they hold the methods, this page holds the gates.

1. **Script intelligence** (`references/concept-lab.md`, part 1). Separate what the script *says* from what it is
   *trying to do to the viewer*. Write the interpretation, the emotional journey beat by beat, and the one or two
   moments the viewer should still remember tomorrow.
2. **Creative exploration** (`concept-lab.md`, part 2). Generate at least **five** candidate concepts through
   different lenses. At least two must come from lenses other than "show what is said".
3. **Concept selection** (`references/critique.md`). Score the candidates. Pick the strongest; keep the two runners-up
   and why they lost (you hand them in as `rejected`).
4. **Style integration** (`references/style-grammar.md`). Search SYRA Studio's style library, read the shortlisted
   styles' DESIGN.md (`get_style`), and choose the look whose grammar can carry the concept. The style is
   authoritative: if the concept fights it, adapt the concept, never the style.
5. **Visual world.** Name the concept's vocabulary inside the style: 2–4 **motifs** (each with what it means and how it
   is drawn in this style), the style's signature transition or components you will use, what you will never show.
6. **Narrative visualization** (`references/visual-storytelling.md`). Shape the film: hook, escalation, the turn, the
   payoff that answers the hook. Decide where the film is literal and where it is metaphor.
7. **Beat direction** (`visual-storytelling.md`, cinematic and motion parts). One intention per beat: its purpose,
   what the viewer should feel, the image, literal or metaphor, the shot, and how it hands over to the next.
8. **Creative critique** (`critique.md`). Run the rubric on the whole direction and the variety check on the beats.
   Replace anything generic, repeated or decorative. Run it again until it passes.
9. **Handoff.** Tone, pacing, voice (below), then the written direction.

## Gates (do not hand in until all hold)

- The central idea is a *specific* idea about this script, not a style or a topic ("money explained with coins" is a
  topic; "your salary as a melting ice block that shrinks while you hold it" is an idea).
- Every beat has a purpose a viewer would notice if the beat were cut.
- Visuals add meaning the narration doesn't already carry: no beat simply re-draws its own sentence.
- No two neighbouring beats share a composition or a camera move; nothing repeats unless it is a declared motif.
- The opening makes the viewer curious within 3 seconds; the payoff returns to the hook, changed.
- Every idea can be built with the tools this production has (motion graphics in SYRA Studio by default; stills or
  clips only when the card allows them).
- The critique scores pass the thresholds in `critique.md`.

## Tone, pacing and voice

- **Tone**: two or three words ("warm, reassuring, a little playful"). **Pacing**: one line, following the emotional
  journey (where it breathes, where it speeds up).
- **Voice**: list the available voices (the card names the route), pick two that fit the tone and the language,
  audition each with the script's first one or two sentences, then choose. The sample you keep is what the person
  hears. With the person's own recording there is no voice to choose.
- Confirm the target length and the number of scenes (about one scene per beat; merge beats under 4 seconds).

## When to ask the person

Guided mode: show the direction once and ask "Is this the right direction?" (options continue, try another look, try
another voice). Put the concept in one line and the opening hook in one line in the question's explanation, so the
person approves an idea, not only a look. Recommend continuing when you are confident; say what you would try next.

Autopilot: decide yourself and record the decision; ask only if two looks are genuinely equal and very different.

## The written direction (creative_direction)

The card's submit schema is the contract. Besides summary, why, tone, audience, pacing, length, scene count, look and
voice, hand in `concept`:

| field | what |
|---|---|
| `idea` | the central concept in one sentence a teammate could repeat |
| `interpretation` | what the script is really saying and doing to the viewer, beyond its words |
| `journey` | the viewer's emotional path, one short line per stage |
| `motifs` | 1–4: name, meaning, how it is drawn and moves in this style |
| `styleGrammar` | what of the style's DESIGN.md this video uses (signature transition, components, motion vocabulary) and what of it you avoid |
| `camera`, `motion` | the film's shot and motion language, and the one rule each never breaks |
| `hook`, `peaks`, `payoff` | the opening image, the 1–3 moments built to be remembered, the ending that answers the hook |
| `variety` | how scenes stay different while staying one film |
| `beats` | one intention per beat: `beat`, `purpose`, `feel`, `image`, `treatment` (literal, metaphor, symbol, abstract or data), `shot`, `transition` |
| `rejected` | the runners-up and why they lost |
| `production` | how it is built (motion graphics, stills, clips) and anything risky |

`look.note` names what to keep from the style in one line; the full style stays in its DESIGN.md.

## In a course (course frame)

A course has its own plan with series devices and per-lesson ideas. When you design a course frame, run stages 1–5 on
the whole course: the course's central idea and motifs become `styleMd` (the visual language every lesson follows),
the series devices are drawn as motifs, and the frame (intro, outro, background) is where the motifs are introduced.
