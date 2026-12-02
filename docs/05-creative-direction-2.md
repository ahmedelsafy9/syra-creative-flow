# 05 · Creative direction 2.0

Owner's decision, 2026-12-02: turn the creative-direction skill from a style-and-voice picker into a creative concept
engine, keeping SYRA Studio's style library as the source of the look. Owner tests it in the app.

## Undo

Restore point: tag `before-creative-direction-2` (commit `dd867dc`). The whole upgrade is one commit after it.
- Undo it: `git revert <the upgrade commit>` and push to `main`: the next release brings the old behaviour back.
- Productions made with 2.0 keep their stored concept; the old app ignores the field.

## What was limiting it

- The skill (40 lines) described how to *pick* a look, tone and voice, not how to *invent* an idea.
- The saved direction had no place for a concept: summary, why, tone, pacing, the style id with a 200-character
  note, and the voice. Extra fields were dropped by the app.
- Scenes were invented one at a time by the scene builder with no shared concept, motifs or variety plan.
- Each style's DESIGN.md (identity, motion verbs, signature transitions, components, "not for") was read only to
  choose; none of it reached the scenes.
- The scene plan's visual idea, on-screen words and motion were not stored with the scenes (only title, words and
  timing), so a scene builder in a new chat never saw them.

## What changed

| where | change |
|---|---|
| `skills/creative-direction/SKILL.md` 2.0.0 | nine stages (script intelligence → exploration of ≥ 5 concepts → selection → style integration → visual world → narrative → beat direction → critique → handoff), gates, guided/autopilot unchanged, course-frame use |
| `references/concept-lab.md` | reading past the literal script, exploration lenses, cliché watch |
| `references/style-grammar.md` | choosing a look (as before) and reading its DESIGN.md as a grammar; adapting a concept to the style, never the reverse |
| `references/visual-storytelling.md` | literal vs metaphor per beat, tools of meaning, film shape, cinematic and motion language in 2D/2.5D HyperFrames terms |
| `references/critique.md` | 10-criterion rubric with anchors, rejection thresholds, the variety check |
| `DirectionOutput.concept` (required) and `CreativeDirection.concept` (optional when stored) | idea, interpretation, journey, motifs, styleGrammar, camera, motion, hook, peaks, payoff, variety, beat intentions, rejected runners-up, production |
| scene plan (`ScenesOutput`) | purpose and variety tags per scene (composition, camera, transition, metaphor, motif) |
| `director/variety.ts` | the app refuses a scene plan whose neighbours share a composition or camera move, where one composition fills over a third, a metaphor returns undeclared, a motif isn't the direction's, or one transition is used everywhere (unless named as the look's signature) |
| `SceneSummary` | keeps every planned field with its scene, so the builder reads it in the brief |
| task cards | creative_direction: stages, references, concept; guided check shows "Idea / Opening" in its explanation (flow_ask `why` up to 400 characters). plan_scenes, build_scene, review: follow the concept |
| skills explainer-video 1.1, hyperframes-motion-design 1.1, quality-control 1.1 | follow the concept's beats and motifs, self-review against purpose and cohesion, review the concept |
| app | the direction card shows the idea, the motifs and a collapsible "film, beat by beat" |

Not changed: the style library and how a look is found, read and shown (`list_styles`, `get_style`,
`flow_capture_style`, picks); the voice steps; guided and autopilot behaviour; courses (their frame card includes the
skill and reads its course-frame section; the course plan itself is the next step).

## Tested / not yet

- Automated: typecheck; 76 tests, including the single-video flow with the new contract (a direction without a concept
  and a repeating scene plan are refused; planned fields are kept) and the variety rules.
- **Not tested on real scripts** (owner's choice: tested by the owner in the app). No before/after creative runs.

## Next

- Bring the concept stages to the course plan and course frame (series concept, per-lesson beat intentions).
- If directions grow too long for one card, move the beat intentions into a data asset.
