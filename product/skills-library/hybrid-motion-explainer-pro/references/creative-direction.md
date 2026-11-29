# Creative direction: deciding what to draw

`visual-storytelling.md` explains how a script becomes boards. This file is the decision procedure
and the record it leaves in `src/storyboard.json`, which `scripts/check-storyboard.mjs` checks
before any scene is animated.

## 1. Analyse each segment (before any concept)

For every passage of the narration, answer in your head or in the storyboard:

| question | storyboard field |
|---|---|
| What is the one concept here? What should the viewer learn or feel? | `objective` |
| Which words are the terms that must be seen (named parts, numbers, a formula)? | `terms` |
| Is there a cause and effect, a sequence, a comparison, a part-whole relation? | shapes the `treatment` |
| Is the idea concrete (a leaf, a heart) or abstract (trust, fear, inflation)? | concrete → diagram, abstract → metaphor |
| Tone: neutral, playful, serious, urgent? | colour, pace, character use |
| How accurate must the picture be? | scientific subjects: accuracy beats beauty, always |
| What came before, what comes next? | `transition`, recurring objects |

Copy the spoken words into `narration`, exactly as transcribed. Never rewrite them.

Do not illustrate every word. Choose what deserves a drawing (the concept and its terms), what only
needs a label or an arrow, and what gets nothing.

## 2. Compare concepts for key scenes

A **key scene** (`"key": true`) is one that carries a main idea or a turn in the argument. For each,
write 3 to 5 genuinely different concepts (`concepts`), score each 1–5 on:

| criterion | high means |
|---|---|
| `clarity` | a first-time viewer understands it immediately |
| `originality` | not the first stock image anyone would think of |
| `impact` | memorable, has a moment |
| `metaphor` | the picture's own logic explains the idea (5 only for a strong metaphor; literal diagrams score low here and that is fine) |
| `relevance` | matches what the narration says now, not in general |
| `feasibility` | can be drawn by a pen in the time the voice gives |
| `complexity` | visual richness (high is good only if feasible) |
| `consistency` | fits the video's art direction and recurring elements |
| `effort` | 5 = cheap to produce, 1 = very expensive |

Mark exactly one `chosen: true` with `why`. Scores do not pick for you: a concept with lower metaphor
but higher clarity and accuracy wins in a science lesson; a strong metaphor wins for an abstract
idea. The `why` records that judgement.

## 3. Pick the treatment (the hybrid rule)

The **identity** stays fixed for the whole video (`direction.identity`): this video's own style (line,
lettering, paper), the stock hand with its pen, the palette meaning, the transition language. The
**treatment** may change per scene (`treatment`), within that identity:

| content | treatment |
|---|---|
| a real structure (organ, leaf, machine) | scientific illustration or cutaway, labels with leaders |
| a process with steps | diagram with arrows drawn on the words, or a timeline |
| a quantity, a law | handwritten equation (`wb.equation`), a graph built step by step |
| geometry | construction lines (`data-guide`) then ink |
| an abstract idea | one visual metaphor that can change state across scenes |
| people, behaviour, emotion | characters (own sketches or stock Open Peeps), a small story |
| a comparison | two halves, same layout, drawn in the same order |
| history | editorial vignettes, ink and wash |

Not every scene needs a metaphor; most scientific scenes should not have one.

## 4. Write the storyboard

Per scene: `id`, `start`, `end`, `narration`, `objective`, `terms`, `key` (+ `concepts`),
`treatment`, `intent`, `assets` (each `{"sketch": name, "source": "original" | "stock"}`),
`composition`, `camera`, `sequence` (drawing order), `technique`, `transition`, `beats`.
Template: `templates/storyboard-template.json`. A real one: `examples/leaf-poc/src/storyboard.json`.

Then:

```
node <SKILL>/scripts/check-storyboard.mjs <project>
```

It fails on: template text left in, missing direction, key scenes with fewer than 3 or more than 5
concepts, unscored concepts, no or several chosen, overlapping scenes, beats on words that do not
exist, a stock asset not recorded with its licence, an unknown style. It warns on gaps, missing
fields, beats outside their scene and planned sketches not drawn yet.

## 5. When the user is present

For a long or new-look video, show the scene list (time · picture · why) and the chosen concepts of
the key scenes before drawing. Otherwise carry on and put the choices in the report.

## 6. In the hybrid studio

- **Story first:** before the storyboard, write `src/visual_narrative.json`.
  - concepts with their kind (cause-effect, comparison, sequence, transformation, abstract, list, question);
  - what must be seen, and what stays in the narration;
  - segments that own every spoken word (gate A).
- **Treatment per scene, chosen from the content:**
  - layered editorial illustration with light and depth, for places, situations and people;
  - kinetic typography, for a question, a definition or a key phrase;
  - visual metaphor, for abstract ideas;
  - diagram or cutaway, for structure and process;
  - hand-drawn construction or annotation, when watching something being built or marked up helps understanding.
- **Combine languages inside one scene** only when the combination says something: the hand annotating a lit scene, kinetic words riding on the clouds they name.
- **Ask, or decide yourself:** decide composition, colour within the palette, assets, motion, transitions and timing yourself. Ask the user only when a choice changes the video's identity (art style, palette family), the narrative (a metaphor that reframes the message) or the scope (length, adding a 3D insert). When you ask:
  1. state the problem;
  2. give 2–3 options with their visual and production consequences;
  3. recommend one.
