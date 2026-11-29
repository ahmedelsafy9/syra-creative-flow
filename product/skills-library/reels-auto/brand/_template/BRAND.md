# <Brand>: brand for the reel series

One paragraph: what the brand is, what its mark looks like, the feeling of its world.

## Constants (identical in every reel)

| constant | where it lives |
|---|---|
| Palette | `brand.json → palette` (the only colours; a reel may add one secondary colour when the user asks) |
| Type | `brand.json → fonts` (put the .woff2 files in `fonts/`) |
| House grade on AI clips | `brand.json → grade` (`dark` and `bright` ends; `reel.json → light` picks between them) |
| Closing frame | `brand.json → closing` |
| Sound signature | `brand.json → signature` |
| Caption style | `brand.json → caption` |

## Variables (different in every reel)

Everything else.

## Material (available, never mandatory)

The brand's shapes or textures that motion graphics may draw from, as raw material rather than templates.

## Rules

When the brand may appear, and anything the brand never does.
