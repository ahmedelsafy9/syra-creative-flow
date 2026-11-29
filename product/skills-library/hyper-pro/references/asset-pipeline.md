# Asset pipeline (free and licensed)

For each asset need: define it (role, style, size, layers, motion) -> look for an existing one -> check relevance,
quality and licence -> compare -> select -> prepare -> register. If nothing fits, make it (original SVG/raster).

## Sources (free; licence checked per file)

| Source | How | Verified here |
|---|---|---|
| Wikimedia Commons | `hp.py assets <work> search "query" --type svg|bitmap` then `fetch --title "File:..." --id NAME [--width 2400]` | yes: search + licence metadata (LicenseShortName, Artist, AttributionRequired) |
| Openclipart (all public domain) | `hp.py assets <work> search "query" --from openclipart`, `fetch --from openclipart --title <clip number> --id NAME` (licence confirmed on the clip page) | yes: search, fetch, inline, drawn by the pen |
| User's own files | `hp.py assets <work> add --file PATH --id NAME --license "..." --author "..."` | yes |
| Original artwork | write SVG/PNG in `hf/assets/`, `assets add` with licence "original" | yes |
| Openverse API | not reachable from this machine (timed out) | no |

Wikimedia rate-limits bursts: in testing, full-size originals from upload.wikimedia.org returned HTTP 429
(Retry-After 120 s) after a few requests, while scaled copies (`fetch --width 2400`, a PNG/JPG rendition, also for SVG files)
downloaded at once. `fetch` waits and retries up to 3 times; space out downloads and prefer `--width`.

Licence classes (from the licence name): `free` (CC0, public domain), `attribution` (CC BY: credit required),
`share-alike` (CC BY-SA: credit + adapted asset under the same licence: use only when acceptable), `rejected`
(NC, ND), `unknown` (refused by `fetch`: check by hand). Free to download != free for commercial use: only the
file page licence counts. Reject low resolution, watermarks, style that cannot be matched, assets that cannot be
separated for the planned motion.

## Preparation

`hp.py assets <work> prep --id NAME [--trim] [--key "#ffffff:30"] [--max 2400] [--fmt png|webp]` copies SVGs to
`hf/assets/`, and for rasters keys out a flat background colour, trims empty space, downsizes, and writes PNG/WebP.
For photo cut-outs: `hyperframes remove-background IN.png -o OUT.png` (local model; check edges).
Split complex vector assets into layers by moving groups into separate `<g>`/SVG files (one per plane or moving part).

## Stock art is drawn by the pen too

- Stock SVG: `hp.py assets <work> fetch --title "File:..." --id NAME` (no `--width`, keeps the vector), then
  `hp.py assets <work> inline --id NAME` writes `hf/assets/NAME.inline.svg` with ids and classes prefixed; paste it into a
  layer (wrap it in `<g transform=...>` to place and scale) and `S.draw` it: strokes are drawn, colour-only shapes are
  outlined by the pen and then coloured. Very complex files: `S.sketch` the group instead.
- Stock raster / photo / PNG rendition of an SVG: put it in the scene as `<img>` and `S.sketch` it (hatched in).
- Stock video / animated clip: `<video class="clip" muted data-start data-duration src=...>`; `S.sketch` it at its start,
  it keeps playing under the finished hatch. (Lottie/GIF are not verified in this engine: convert to MP4/WebM first.)

## Records

`assets/manifest.json` holds every asset: id, file, prepared file, role, source URL, title, licence, licence class,
author, attribution flag, size. `hp.py assets <work> credits` writes `CREDITS.md` (put attributions in the video
description or an end card when required).
