# Motion Canvas: the APIs this skill is built on

Checked against the installed source of **Motion Canvas 3.17.2** (`@motion-canvas/core`, `2d`, `ui`,
`vite-plugin`, `ffmpeg`, all 3.17.2, the `latest` tag on npm) and the official docs
(https://motioncanvas.io/docs/, repository https://github.com/motion-canvas/motion-canvas) on
2026-11-16. Everything marked *used* is exercised by the proof-of-concept render. If you upgrade
Motion Canvas, re-check the items marked *internal*.

Status of the project: 3.17.2 was published in December 2024; an alpha `3.18.0-alpha.0` exists
(February 2025) and the repository has seen little activity since. The project template pins
3.17.2 exactly.

## Project and scenes (*used*)

```ts
// vite.config.ts — both plugins are CommonJS; unwrap a possible default export
import motionCanvas from '@motion-canvas/vite-plugin';
import ffmpeg from '@motion-canvas/ffmpeg';
export default defineConfig({plugins: [motionCanvas({project: './src/project.ts'}), ffmpeg()]});

// src/project.ts
import {makeProject} from '@motion-canvas/core';
import intro from './scenes/intro?scene';
export default makeProject({scenes: [intro], audio});      // audio: an imported URL, one track

// src/scenes/intro.tsx
import {makeScene2D} from '@motion-canvas/2d';
export default makeScene2D(function* (view) { ... });
```

- `tsconfig.json` extends `@motion-canvas/2d/tsconfig.project.json`; `src/motion-canvas.d.ts`
  references `@motion-canvas/core/project` (types for `?scene`, `?raw`, `?url`).
- Peer dependency: Vite 4 or 5. `npm init @motion-canvas` pins `@motion-canvas/ffmpeg ^1.1.0`,
  which is the wrong major; this skill's template pins 3.17.2.
- `src/project.meta` and `<scene>.meta` are created by the Vite plugin on first load. The scripts
  pass size, frame rate and exporter explicitly, so the meta files do not affect renders.
- The view's origin is the centre of the frame. The skill works in top-left board pixels inside a
  container node offset by half the frame.

## Drawing primitives (*used*)

- `Line` (`@motion-canvas/2d`): `points`, `stroke`, `lineWidth`, `lineCap`, `lineJoin`, `lineDash`,
  `closed`, and from `Curve`: `start`, `end` (0–1 of the arc length), `opacity`. Every pen stroke is
  one `Line` whose `end` is a function of the scene clock. This is Motion Canvas' own progressive
  reveal; no dash-offset trick is involved, so dashed strokes reveal correctly too.
- `Path`: `data` (SVG path data) with `fill`; used for filled areas (washes, fills after outlines).
- `Curve.getPointAtPercentage(v)` returns `{position, tangent, normal}` in the node's local space
  (`tangent` is deprecated). The skill does not need it: strokes are polylines it sampled itself, so
  the pen tip is computed from the same points that are drawn.
- `Img`: `src`, `width`, `height`, `offset` (-1…1, moves the origin: here, to the pen tip),
  `shadowColor`, `shadowBlur`, `shadowOffset`. Used for the hand; SVG, PNG and WebP sources work.
- `Node`: `position`, `scale`, `rotation`, `opacity`, `add`, `insert`. A node with opacity below 1,
  a shadow or a filter is drawn through an offscreen cache automatically.
- `Grid` for paper grids.
- Custom node: `InkText` extends `Node` and overrides `protected draw(context)` and
  `getCacheBBox()` to draw revealed text from an offscreen canvas.

Not used, on purpose: the `SVG` component. It builds nodes from an SVG string, but reads styles from
attributes only, drops `<text>`, and gives no control over stroke order, wobble or part cues. The
skill has its own SVG-to-stroke parser (`src/wb/svgpath.ts`, `sketch.ts`). `Txt` is not used for
Arabic either: with wrapping on it splits text into graphemes for layout, which is unsafe for
joined scripts; reveal-mode text is drawn with `fillText` on a canvas whose `direction` is set.

## Signals and time (*used*)

- `createSignal(0)`; a property given a function is recomputed when read: `end: () => f(clock())`.
- `usePlayback()` → `PlaybackStatus` with `time`, `frame`, `fps`, `framesToSeconds`. `time` is the
  project's frame clock; the scene clock is `time − sceneStart`.
- `useScene()` → `name`, `getSize()`.
- A scene generator may `yield` a Promise: the scene waits for it (used to load fonts before the
  first frame).
- Flow helpers available to scenes: `all`, `any`, `chain`, `sequence`, `delay`, `loop`, `waitFor`,
  `waitUntil`, `spawn`; tweens `signal(value, seconds, easing)`; easings `easeInOutCubic`, `linear`…
- `useRandom()` is seeded per scene and deterministic. The skill uses its own seeded generator so
  results do not depend on the scene meta file.

## Transitions (*used*: slide, fade)

`slideTransition(Direction.X, seconds)`, `fadeTransition(seconds)`, `zoomInTransition(area, seconds)`,
`zoomOutTransition`, `useTransition(current, previous)` from `@motion-canvas/core`. Yield one at the
start of the incoming scene; the outgoing scene stays frozen until it ends.

## Camera

Motion Canvas 3.16+ has a `Camera` node (`zoom`, `centerOn`, `followCurve`). The skill moves a
container node instead (`wb.look`), so the camera is a function of the scene clock like everything
else. Use `Camera` in your own code if you prefer tweens.

## Audio

- One track: `makeProject({audio})`, played in the editor and offered to the FFmpeg exporter.
  The audio offset lives in `project.meta` (`shared.audioOffset`).
- Multi-track `sound()` exists only in the 3.18 alpha. Mixing here is done with FFmpeg before the
  render (`mix-audio.mjs`), and the final mux is done by FFmpeg after it.

## Rendering (*used*, partly *internal*)

- Exporters: `@motion-canvas/core/image-sequence` (`fileType`, `quality`, `groupByScene`; writes
  `output/<project>/000000.png`) and `@motion-canvas/ffmpeg` (`fastStart`, `includeAudio`; writes
  `output/project.mp4` with the FFmpeg binary npm installs). Both send frames over the Vite dev
  server's websocket: **a dev server must be running**.
- **There is no official headless or CLI render.** The editor renders when you press RENDER, or
  when opened as `http://localhost:9000/?render`.
- What this skill does instead: `render.html` + `tools/harness.ts` import the project
  (`./src/project?project`) and call Motion Canvas' own `Renderer`:

  ```ts
  const renderer = new Renderer(project);
  await renderer.render({...project.meta.getFullRenderingSettings(), name, size, fps, resolutionScale,
                         range: [from, to], exporter: {name, options}});
  ```

  The scripts start Vite (`createServer`) and open that page in headless Chrome or Edge with
  `puppeteer-core`. Final renders use the image sequence and encode with the system FFmpeg
  (H.264, CRF 16, yuv420p, AAC); previews use the FFmpeg exporter at half size.
- *Internal*: for timings and stills the harness builds a `PlaybackManager` + `PlaybackStatus` +
  `Stage` the way `Renderer` does (`ReadOnlyTimeEvents` is imported from
  `@motion-canvas/core/lib/scenes/timeEvents`, not re-exported from the package root). These classes
  are exported but documented as internal; they are the part most likely to change in a new version.
- Measured on this machine (Windows 11, Edge headless, 1920×1080, 30 fps, the 70 s proof-of-concept):
  timings pass about 13 s; preview about 20 frames/s; final PNG export 6.6 frames/s (2112 frames in
  318 s) before encoding. One machine, one project: treat as an order of magnitude.
