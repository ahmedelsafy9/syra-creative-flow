# This video's style

Every video is styled from scratch. Put this video's style here as `<name>.json` and name it in
`src/storyboard.json` ("style") and in the scene designs ("theme"):

```json
{
  "name": "kraft-vermilion",
  "origin": "this-video",
  "description": "one line: the look and why it fits this script",
  "theme": {"bg": "#C9A97C", "palette": {"text": "#2B1D14", "accent-0": "#D2462A"}, "displayFont": "Lalezar", "arabicFont": "Aref Ruqaa"},
  "direction": {"line": "...", "colour": "...", "typography": "...", "texture": "..."}
}
```

`scripts/style-check.mjs` refuses a style that is not marked `"origin": "this-video"` or that is too
close to the style of any earlier video (history in `~/.claude/motion-whiteboard-styles.json`).
The files in the skill's `references/style-examples/` show the format; they are not to be reused.
