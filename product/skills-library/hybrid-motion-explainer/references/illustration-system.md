# Layered illustration system

Complex pictures are built from layers, not flattened. Each layer has a role and, where it moves, its
own file. In whiteboard mode every layer is on the board and is put there by the pen: line art is
drawn, pictures are traced and painted in, coloured areas are painted, text is written.

## Formats (use what the picture needs)

| format | use for | notes |
|---|---|---|
| SVG with gradients | original editorial illustration: rooms, buildings, objects, silhouettes, clouds | Scales cleanly; lighting is painted with linear/radial gradients and rim strokes. `userSpaceOnUse` gradients make a whole object share one light (otherwise each sub-shape lights itself and looks like a pile of balls). SVG filters (`feGaussianBlur`) soften volumes. |
| PNG / WebP with alpha | stock or public-domain raster art, photographic textures, cut-outs | register with `assets.mjs register`; check resolution ≥ the size on screen |
| sketch SVG (centre lines) | anything the hand draws or annotates | `src/sketches/`; see `hand-drawn-animation.md` |
| procedural | grain, paper, particles, light cones, glows, shadows | `make-textures.py`, and layer types in the design file |
| image sequences | 3D or external renders composited as one layer | an adapter for 3D can render to PNG and come in as image layers |

## Layer roles

`background` (a painted panel or ground) · `environment` (a room, a street) · `subject` / `secondary` /
`character` · `light` (a painted glow or cone) · `label` with the thing it names · `title`.
All of them are on the board (depth 1): the camera moves over the board instead of through planes.

## Stock pictures stay themselves

A stock picture is used in its original form and drawn by the hand:
- **line art** (icon sets such as Tabler, characters prepared as line art such as Open Peeps): a `sketch`,
  recoloured to the style's ink and accents, geometry unchanged; the pen draws its strokes;
- **filled pictures** (emoji sets such as Fluent Emoji, flat illustrations, SVG or PNG/WebP/JPG): an
  `image` with `trace: true` for SVG. The pen traces the outline of every shape, then paints the
  picture in under the tip in its own colours, and the tracing melts into it.
Never redraw a stock picture by hand when the user wants the stock look: trace and paint the file itself.

Moving parts are separate layers:
- what moves vs. what stays;
- occluders vs. the thing they hide;
- light vs. the lit object;
- a shadow vs. its caster;
- window lights vs. the facade, so the lights can dim.

Each animation-ready asset records the following in `assets.json`:
- dimensions, format, transparency;
- layer hierarchy and anchor;
- intended motion;
- source and licence.

## Asset pipeline (search, then create)

1. Write down what the scene needs: subject, style, angle, light direction, size on screen.
2. Search the local library first (`assets.mjs search`). Then search openly licensed sources: CC0 or public-domain collections, MIT/ISC icon sets, or CC BY with attribution recorded.
   - Free to download, free for personal use, free for commercial use, open source and public domain are not the same thing. Read the terms.
3. **Reject assets that are:**
   - low resolution or watermarked;
   - in an inconsistent style or the wrong angle or light;
   - impossible to separate where separation is needed;
   - legally unclear.
4. When nothing fits, create the asset originally: centre-line sketch SVG for the pen (see `hand-drawn-animation.md`), or a flat SVG picture that the pen traces and paints.
5. Register every file: `node <SKILL>/scripts/assets.mjs register <file|dir> --project <p> --source "..." --license "..."`.
6. Preview before it goes in a scene: `preview-svg.mjs` on a dark or light background as in the scene. Fix whatever reads wrong, such as balls instead of clouds, or a blob instead of a person.

No paid or credit-based image generation is part of the pipeline. Local image models are not
required. If one is used experimentally, its output is registered like any other asset, with its
licence terms.

## Quality bar

- A scene's main subject has light, shading and a silhouette that reads at thumbnail size.
- Rectangles or circles are never the final picture where an illustration was planned.
- Characters keep one style across the video. Mixing a flat cartoon with painted light is a decision, not an accident.
