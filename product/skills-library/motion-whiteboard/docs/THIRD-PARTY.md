# Third-party material

## Bundled in the skill

| what | where | source | licence |
|---|---|---|---|
| `hand` single-line font | `templates/project-template/src/wb/fonts/hand.json` | EMS Felix by Sheldon B. Michaels, SVG conversion by Windell H. Oskay; a derivative of Felipa (Fontstage) | SIL Open Font License 1.1 |
| `print` single-line font | `…/fonts/print.json` | EMS Readability; a derivative of Source Sans Pro (Paul D. Hunt, Adobe) | SIL Open Font License 1.1 |
| `script` single-line font | `…/fonts/script.json` | EMS Allure; a derivative of Allura | SIL Open Font License 1.1 |
| `tech` single-line font | `…/fonts/tech.json` | EMS Tech; a derivative of Architects Daughter | SIL Open Font License 1.1 |
| `greek` single-line font | `…/fonts/greek.json` | Hershey fonts, Greek simplex (A. V. Hershey, U.S. National Bureau of Standards) | public-domain data; attribution requested |

The font data was converted with `scripts/convert-stroke-font.mjs` from the files distributed in the
`hersheytext` npm package (MIT, James T / Evil Mad Scientist Laboratories). Each JSON file keeps its
source, licence and credits in its header fields. The OFL requires that derivatives stay under the
OFL and do not use the original fonts' reserved names; the converted files use the generic names
above.

## Installed per project by npm (not bundled)

| package | licence |
|---|---|
| `@motion-canvas/core`, `2d`, `ui`, `vite-plugin`, `ffmpeg` 3.17.2 | MIT |
| `vite` 5 | MIT |
| `puppeteer-core` 24 | Apache-2.0 |
| `typescript` | Apache-2.0 |
| `@fontsource/caveat`, `architects-daughter`, `playpen-sans-arabic`, `cairo` | SIL Open Font License 1.1 (fonts), MIT (packaging) |
| `@ffmpeg-installer/ffmpeg`, `@ffprobe-installer/ffprobe` (dependencies of the Motion Canvas FFmpeg plugin) | wrap FFmpeg builds under LGPL/GPL; see the packages |

## Stock library (`assets/library/`, bundled, selected files only)

| what | source | licence | credit |
|---|---|---|---|
| 8 busts `peep-*.svg` | Open Peeps by Pablo Stanley (https://www.openpeeps.com/), generated locally from the `open-peeps` style definition in `@dicebear/styles` 10.6.0 (the style's metadata: "Remix of Open Peeps by Pablo Stanley, licensed under CC0 1.0") | CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/) | not required; given anyway |
| 25 line icons `tabler-*.svg` | Tabler Icons 3.52.0, `@tabler/icons` (https://github.com/tabler/tabler-icons) | MIT | "Tabler Icons, Copyright (c) 2020-2026 Paweł Kuna, MIT License" must stay with copies |

All 33 were adapted by `scripts/assets.mjs add` (references inlined, ink mapped to the theme colour,
viewBox fitted); the registry records source, licence and credit per file. The DiceBear code (MIT)
was only used to generate the files and is not bundled.

## Made for this skill

The drawing engine (`src/wb`), the render harness, every script, the example sketches (bulb, rocket,
office) and the documentation.

## The hand

`templates/project-template/assets/hands/stock/draw.png` is the user's own stock photo of a hand
holding a fountain pen, taken from their `hand-whiteboard` skill and prepared with
`prepare-hand.mjs` (tip at pixel 0,202 of 1024×740). It is bundled at the user's instruction as the
skill's default and only hand. Its licence is the user's to check; do not pass this folder on to
others without checking it.
