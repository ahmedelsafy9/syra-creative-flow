# The hand

Every project uses one hand: **`stock`**, the user's own photographed hand holding its fountain pen
(`assets/hands/stock/draw.png` + `hand.json`). It is the default of every theme and is named in the
storyboard template. Do not replace it unless the user asks for a different hand explicitly.

`hand.json` in this folder is a copy of its manifest:

```json
{
  "name": "stock",
  "poses": {"draw": {"src": "draw.png", "size": [1024, 740], "tip": [0, 202]}},
  "scale": 0.8,
  "rotation": 6,
  "swing": 0.5,
  "lean": 3,
  "shadow": {"color": "rgba(0,0,0,0.24)", "blur": 26, "offset": [16, 22]},
  "above": 369
}
```

| field | meaning |
|---|---|
| `poses.draw` | required. `tip` is the pen tip (the nib's point) in the image's own pixels from its top-left corner |
| `poses.lift` | optional second picture shown while the pen is off the board (cross-faded). Without it the lift is done by moving, scaling and separating the shadow. Not verified: no two-pose hand has been built |
| `scale` | size on a 1920×1080 board relative to the image's pixels |
| `rotation` | resting angle in degrees, clockwise positive |
| `swing` | 0–1: how much the hand turns as it crosses the board, like a forearm pivoting at an elbow below-right of the frame |
| `lean` | extra degrees of lean into fast sideways movement |
| `shadow` | soft shadow on the board, or `false` if the picture already has one |
| `above` | how far the picture reaches above the tip, in board px, so the hand can leave the frame completely |

Per scene: `new Whiteboard(view, {scene: 'x', handScale: 0.9})` resizes it, `hand: false` hides it.

Known limit of this photo: the forearm is short, so its faded end is inside the frame when the hand
works in the far upper left of the board.

## Only if the user asks for another hand

A new photo of the same kind (pen tip pointing left or down-left, arm leaving to the right or lower
right; ideally with a long forearm that runs off the picture) is prepared the same way:

```
node scripts/prepare-hand.mjs photo.png <project>/assets/hands/<name> --scale 0.8 --rotation 6
```

It removes a white or fake-checkerboard background when the picture has no transparency, finds the
tip (leftmost opaque pixel; pass `--tip X,Y` in source pixels if that is wrong), fades a cut-off arm
into the edge it touches, and writes `preview.png` with a red cross on the tip. **Open the preview**:
the cross must sit exactly on the pen's point. Then name it: `"hand": "<name>"` in
`src/storyboard.json`. To make it the default for every new project, put the folder in
`<SKILL>/templates/project-template/assets/hands/` and set `hand` in `src/wb/theme.ts`.
