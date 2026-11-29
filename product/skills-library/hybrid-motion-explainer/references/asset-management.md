# Assets: reuse before drawing, and know the licence

## The library

`<SKILL>/assets/library/` holds animation-ready SVGs (`svg/`) and one record per asset in
`registry.json`. Shipped today (33 assets, all licences read and recorded):

| set | count | source | licence | pen technique |
|---|---|---|---|---|
| Open Peeps busts (`peep-*`) | 8 | Open Peeps by Pablo Stanley, generated locally from the DiceBear `open-peeps` style definition (`@dicebear/styles` 10.6.0) | CC0 1.0 (no credit required; credited anyway in reports) | contour trace |
| Tabler line icons (`tabler-*`) | 25 | Tabler Icons 3.52.0 (`@tabler/icons`) | MIT (keep the copyright notice: in `docs/THIRD-PARTY.md` and in each project's `assets.json`) | centre line |

Only these were acquired, selectively. Libraries checked and not included: Open Doodles (CC0, but
distributed through a Dropbox download, not a versioned package), unDraw (own licence with use
restrictions, not CC), Humaaans (not checked in depth). Any addition needs its licence read first.

## Using it

```
node <SKILL>/scripts/assets.mjs search microscope lab           # ranked by tags, name, category
node <SKILL>/scripts/assets.mjs search fear --kind character
node <SKILL>/scripts/assets.mjs info peep-fear-afro
node <SKILL>/scripts/assets.mjs use tabler-sun <project> --as sun
```

`use` copies the SVG into `src/sketches/<name>.svg` and records the asset, its source, licence and
credit in `<project>/assets.json`. The storyboard names it `{"sketch": "sun", "source": "stock"}`
and `check-storyboard.mjs` fails if a stock asset is not recorded there. Credit what needs credit
in the production report.

## Is a stock asset right for this scene?

Search first, then judge; a near match is often worse than a fresh drawing.

- **Meaning**: does it show exactly what the narration says, or just something nearby?
- **Style**: line weight and fill style next to your own sketches. Tabler icons are uniform
  single-weight lines (good as small props, not as hero illustrations); Open Peeps are loose ink
  with flat colour (good for people and emotion; contour-traced).
- **Animatability** (`stroke_animation_supported`): `true` = centre lines, the pen draws them
  naturally; `"contour"` = filled line art, the pen traces the outline of each filled shape (both
  edges of every line) and the fill soaks in; `false` = cannot be drawn, only revealed.
- **Editability**: you can recolour (`ink` option, or theme colours after adaptation), split by
  `data-part` if you add groups, and scale freely.
- **Composition**: a bust cannot become a full figure; an icon has no depth.

## Adding to the library

```
node <SKILL>/scripts/assets.mjs analyze file.svg --project <p>          # what the pen can do with it
node <SKILL>/scripts/assets.mjs add file.svg --project <p> --id x --name "..." --kind object \
     --tags "a,b" --source "..." --source-url URL --license "CC0 1.0" --license-url URL \
     [--attribution "..."] [--style "..."] [--category ...]
node <SKILL>/scripts/assets.mjs check --project <p>
```

`add` adapts the file for the pen (in the same browser DOM the board uses):

1. inlines `<use>` references, drops `defs`, metadata, clip paths and masks;
2. classifies every shape: stroked (centre line), dark fill (line art drawn as a thin filled
   shape → traced: stroke added in the same colour), light/colour fill (→ `data-wash` under the
   lines);
3. turns black and `currentColor` into the theme ink `var(--text)`; for icons removes stroke widths
   so the theme's line weight applies;
4. fits the viewBox to the real drawing (content that a clip path used to hide);
5. records dimensions, shape count, technique and complexity.

Licences the registry accepts without a warning: CC0 1.0, Public Domain, MIT, ISC, Apache-2.0,
CC BY 4.0 (needs attribution text), and `Original (this skill)`. Never add assets whose licence
you have not read; never bulk-download a whole library.

## Record fields

`asset_id, name, category, kind (character | object | icon | scene), source, source_url, license,
license_url, attribution_required, attribution, style, format, tags[], file, editable, layered,
stroke_animation_supported (true | "contour" | false), technique (centre-line | contour-trace |
wash-only | reveal-only), complexity (low | medium | high), dimensions [w, h], shapes`.

## Original drawings

When nothing fits, draw it as a sketch SVG (`references/hand-drawn-animation.md`). If it is
generally useful, add it with `--license "Original (this skill)"` so the next video can reuse it.

## Project assets of any format (hybrid studio)

Layered artwork, PNG/WebP/JPG cut-outs and textures are recorded per project:

```
node <SKILL>/scripts/assets.mjs register <file|dir> --project <p> --source "..." --license "..." [--attribution "..."] [--motion "what moves"] [--anchor 0.5,1]
```

This writes `assets.json` entries with:
- format, dimensions, transparency, layers, anchor and intended motion;
- source and licence, attribution, and whether credit is required.

Gate C refuses an `image` layer whose file is not registered. Template: `templates/asset-manifest.json`.
