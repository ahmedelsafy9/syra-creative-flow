# Rendering backend: evaluation and decision

Machine: Windows 11, GTX 1650 Ti (4 GB), 16 GB RAM. Requirement: free to operate, no paid or
credit-based services, works offline once installed.

| candidate | licence (checked 2026-11-18) | fit | verdict |
|---|---|---|---|
| **Motion Canvas 3.17.2** | MIT | Already installed and proven on this machine: headless renders at about 10–20 frames/s at 1080p, raster and SVG images, gradients, canvas composite operations (screen, multiply, destination-in masks), filters (blur, brightness), text shaped by the browser (Arabic correct), deterministic frames, MC transitions (fade, slide, zoom through an area) | **kept as the backend**, behind an adapter |
| Remotion | Remotion License: free for individuals and for-profit companies of up to 3 people; a paid Company License above that | Same Chromium rendering class as Motion Canvas; would mean a React rewrite for no visual gain | rejected: conditional licence, no demonstrated benefit |
| GSAP | Standard "No Charge" licence (since 2025, Webflow); proprietary, terminable by the vendor | Tweening library, not a renderer; Motion Canvas already provides deterministic tweening | rejected: not needed, not open source |
| Blender | GPL | True 3D, lighting, physics; Python scripting; heavy on 4 GB VRAM, slow Eevee/Cycles renders, steep authoring cost | not added now. Candidate for a future adapter for occasional 3D inserts, rendered to PNG sequences and composited as image layers |
| HTML/CSS/SVG + puppeteer | open standards | Equivalent capability, but would need a new frame-accurate render harness | rejected: duplicates the working harness |
| FFmpeg | LGPL/GPL builds | Encoding, muxing, analysis, contact sheets | kept |

Sources: [Remotion licence](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md),
[GSAP standard licence](https://gsap.com/community/standard-license/),
[Motion Canvas](https://github.com/motion-canvas/motion-canvas) (MIT).

## The decision: an adapter, not a dependency

Creative and motion decisions are written as engine-independent JSON:
- `src/design/<scene>.design.json`
- `src/motion/<scene>.motion.json`

Only `src/studio/runtime.ts` knows Motion Canvas. To change engine, write another adapter that reads the
same two files. Neither the creative director nor the scene files need redesigning.

## Confirmed limits of this backend

- **Rendering:** Chromium canvas, CPU-bound for filters. Blur is the costliest effect: use it on few, small layers.
- **3D:** no real 3D. Depth is 2.5D, made from planes with parallax, blur, light and scale.
- **Text:** no text on a path.
- **Fonts:** must be loaded with `@fontsource` packages, listed in `src/fonts.ts`.
- **Maintenance:** Motion Canvas 3.17.2 is pinned. The harness uses an internal import (`ReadOnlyTimeEvents`).
