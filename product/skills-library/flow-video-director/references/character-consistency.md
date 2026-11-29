# Character and brand consistency

## Character bible (fix before the first prompt)

Write one short paragraph per item and reuse the wording unchanged in every prompt.

- Face: shape, proportions, eyes, brows, nose, mouth, facial hair, skin tone
- Hair: cut, colour, parting
- Build and posture
- Wardrobe: each garment with colour and texture; accessories
- Style: photoreal or the exact animation style
- Manner: energy, how the hands move, how much the head moves

Describe what is in the reference. Do not improve it. If the sheet and the brief disagree, ask.

## Environment and brand bible

- Room: layout, wall, desk, laptop position, what is on the desk
- Logo: where it sits, its size in frame, exact colours. The wording and shape come from the supplied file only; never retype or redesign a logo in a prompt beyond "the supplied logo, unchanged"
- Camera: height, distance, lens feel, framing (default for a presenter: eye level, waist-up, static)
- Light: direction, softness, colour temperature
- Palette

## Choosing references

From a character sheet, crop a clean, front-facing, evenly lit view for identity. Keep side and back views for wardrobe only if Flow accepts more references than you need for identity.

What goes where in Flow:

| Purpose | Flow input | Server argument |
|---|---|---|
| Lock the opening composition | Start frame | `start_frame` |
| Lock where a clip ends | End frame | `end_frame` |
| Identity / product / style without fixing a frame | Image ingredient | `ingredients: ["image:…"]` or a file path |
| Motion to imitate | Video ingredient (Flow fixes the length) | `ingredients: ["video:…"]` |
| A reusable person | Flow Character or Avatar (created by the user in Flow) | `character:<name>`, `avatar:<name>` |

Frames and ingredients cannot be combined in one generation. Pick per clip:

- First clip, or a clip that must open on an exact composition: **start frame**. A still of the character already in the set, with the logo in place, is the strongest anchor for identity, set and logo at once.
- A clip continuing the previous one: **start frame = the previous clip's last frame**.
- A new angle of the same person: **image ingredient(s)**.

Logos: generated video rarely reproduces lettering. The reliable route is a start frame that already contains the logo exactly as it should look, a static camera, and nothing passing in front of it. If the logo still degrades, plan to composite the real logo in post and say so.

How many references Flow accepts at once was not established. Attach, then read `references_attached`; a reference that does not land stops the call.

## Keeping it stable across clips

- Same wording for identity, wardrobe, set, light and camera in every prompt.
- One camera setup for the whole piece unless the brief asks for cuts.
- Change one thing per clip (the action), not three.
- Check every clip against the same reference frame, not against the previous clip, so drift does not accumulate.
- When a clip drifts, do not "correct" the next prompt to match it. Fix or replace the drifting clip.
