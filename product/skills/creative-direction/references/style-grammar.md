# Style grammar — choosing and using a SYRA Studio look

The style library is the only source of the production's look. You never invent a look system, never replace its
colours, type or drawing language with your own, and never skip the library. (What the person asked for wins, then a
skill's brand rules, then the style.)

## Choosing (keep doing this)

1. If the person named a look (the brief's `requestedLook`, or a pick in SYRA Studio), start from it.
2. Otherwise search `list_styles(query)` with 2–3 queries from the script's world and from your concept's world, and
   the feeling ("calm money", "investigation", "hand drawn lesson"). Arabic words work; the library indexes them.
   Read the info cards: `look`, `suits`, `madeWith` (`needs-images` means stills are part of the look).
3. Shortlist 2–3 and read each one's full description with `get_style(id)`.
4. Choose the look whose grammar can **carry the concept**, not only the topic. A heritage pottery look can carry a
   story about patience; a hologram lab can carry "the future is already in your hands". Say in one sentence why it
   beats the others.
5. In guided mode the person may pick in SYRA Studio's Styles view (`get_style_picks`): their pick is final.

## Reading a DESIGN.md as a grammar

Every style's description has the same parts. Extract, in your own short notes:

| part of DESIGN.md | what to take for the direction |
|---|---|
| Style identity, mood, pace | the feelings this look does naturally; fit them to the emotional journey |
| Composition rules (ground line, grid, flush sides, logo corner) | the frames available: where subjects can stand, how depth works here |
| Drawing language | what a "character", an "object", a "place" is in this look; your motifs must be drawn this way |
| Motion language | the look's verbs (stand up, draw on, drop with bounce, wipe, assemble); your motion language uses these verbs |
| Signature transition(s) | the look's own scene change; plan where it lands (often at the turn or between acts) |
| Component library | ready scene types (title, big number, steps, before/after, map, quote, timeline); use them as starting shapes, never copy their content |
| Do / don't, Not for | hard limits. A concept that needs what the style forbids must be adapted |

Write the result as `concept.styleGrammar`: the components and transitions this video uses, the motion verbs it leans
on, and what it deliberately avoids.

## Adapting a concept to the style (never the reverse)

When the concept and the style disagree, translate the concept into the style's language:

- **Needs faces, the style has silhouettes:** tell it through posture, props and shadows; give the protagonist one
  distinctive object.
- **Needs many colours, the style has two:** carry meaning with scale, position, fill vs outline, or the style's one
  accent colour for the single thing that matters.
- **Needs photographs, the style is drawn:** draw the photograph as the style would (a print, a cut-out, a sketch of
  it), or use a still only where the look's `madeWith` and the card allow.
- **Needs 3D depth, the style is flat:** use layering, scale and overlap within the style's own rules; never fake 3D the
  style does not own.
- **Needs fast energy, the style is calm:** escalate with cuts, scale and density, not with a different motion style.

If an idea cannot be translated without breaking the style, replace the idea, or choose a different look before
going on. Never break the style silently.
