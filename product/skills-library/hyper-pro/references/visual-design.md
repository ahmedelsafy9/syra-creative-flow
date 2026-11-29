# Art direction, static scene design and the layered drawing system

Everything in a scene is something the pen will draw, so design in drawable terms: clear outlines, one consistent
line, colour as a second pass, text as handwriting-friendly blocks. Rich does not mean painted: depth comes from planes
the camera crosses, detail from more lines, light from colour washes the pen lays after the outline.

## 1. Static design first (Gate C)

No final animation before the static composition is acceptable. For each scene, `plan/scenes/sNN.json`
(template: `templates/scene-design.json`) holds:

1. **Composition sketch**: grid, focal point, eye path, negative space, where text sits (safe area 100 px).
2. **Visual keyframe**: the scene's strongest frame. Build the scene's markup in its FINAL state first, check it
   with `hp.py keyframes <work> sNN --at <times>` and look at the PNGs honestly. Fix, re-shoot, then animate.
3. **Layer plan**: every layer with role, depth, format, asset id, what moves and its pivot/anchor.
4. **Colour spec**: palette roles used, light direction, shadow colour (never pure black: a dark of the palette).
5. **Asset spec**: which assets are fetched (licence), prepared, or drawn originally.
6. **Typography spec**: which lines, font, size, colour; Arabic lines one per element.
7. **Motion-safe boundaries**: how far the camera travels -> how much bleed each layer needs.

Critique the keyframe like a senior designer: hierarchy (what is seen 1st, 2nd, 3rd), contrast, crowding,
alignment, scale contrast, depth (foreground/mid/background separated by value and saturation), light coherence,
text readability at phone size. Primitive-looking flat geometry is a defect for a complex concept.

## 2. Layered illustration system

A rich scene is a stack of planes, each a separate element so it can move, light or blur on its own:

| Plane | depth | content |
|---|---|---|
| sky / backdrop | 0.1-0.3 | gradients, distant shapes, texture |
| far environment | 0.3-0.6 | skyline, mountains, room back wall |
| midground | 0.6-0.9 | secondary objects |
| subject | 1.0 | the main subject (separate parts that animate: door, arm, lid) |
| foreground | 1.2-1.6 | framing elements, plants, railings, blurred objects |
| light | any | glow, light shafts (`mix-blend-mode: screen`), shadows (`multiply`) |
| texture | above all | grain (`.hp-grain`), vignette (`.hp-vignette`) |
| labels / type | above | annotations, kinetic text (outside the rig unless they must move with the world) |

Do not flatten early: keep moving parts, occluders, shadows and lights as their own elements.
Each animated part records its pivot (`transform-origin` / `svgOrigin`) in the layer plan.

## 3. Making rich artwork (free, local)

- **Vector, original**: SVG with layered gradients (`linearGradient`, `radialGradient`), soft shadows (`feGaussianBlur`
  on a dark copy), rim light (a lighter offset copy clipped to the shape), hatching patterns (`pattern`), texture
  (`feTurbulence` + `feDisplacementMap` sparingly, or the grain PNG), detail at three scales (silhouette, mid shapes,
  small accents). Build complex objects from many shapes, not one path.
- **Openly licensed assets**: `hp.py assets search/fetch` (Wikimedia Commons, licence read from the file page). Compose
  several, recolour with CSS filters or SVG fills to match the palette, cut layers with `assets prep`.
- **Raster**: PNG/WebP layers (transparent), prepared with `assets prep --trim --key --max`. `hyperframes remove-background`
  (local model) can cut a subject out of a photo: verify the edge quality.
- **Procedural**: canvas via `hf-seek`, seeded particles, generated textures.
- **Diagrams**: precise SVG with consistent stroke weights; labels in the type system.

## 4. Lighting and depth recipes

- Atmospheric perspective: far planes lighter, less saturated, lower contrast; near planes darker and sharper.
- Light shafts: a soft polygon with a gradient to transparent, `mix-blend-mode: screen`, opacity .3-.6.
- Glow: a blurred copy of the shape behind it (`filter: blur(18px)`), or `drop-shadow(0 0 30px colour)`.
- Contact shadows: a dark ellipse under objects, blurred, multiply.
- Night windows: warm `--accent` fills with a soft outer glow; switching them off one by one tells a story.
