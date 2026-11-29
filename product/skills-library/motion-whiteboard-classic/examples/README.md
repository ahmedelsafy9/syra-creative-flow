# Examples

Each folder with a `scene.tsx` is a scene you can drop into a project. They use plain seconds for
their cues, so they need no narration and no storyboard.

```
node scripts/setup-project.mjs my-video --example all
node scripts/setup-project.mjs my-video --example basic-drawing,animated-handwriting
node scripts/stills.mjs my-video --auto            # look at them
node scripts/render-video.mjs my-video --preview   # watch them
```

| example | shows |
|---|---|
| `basic-drawing` | one sketch drawn from many paths: outline, quick hatching, parts on their own cues, colour soaking in after the line |
| `hand-following-path` | the pen tip pinned to a curve, a loop, sharp zigzags and a spiral, over a dashed guide nobody draws; swing and lean of the hand |
| `animated-handwriting` | traced single-line handwriting in three fonts, a formula with superscripts, a display title revealed along its ink, Arabic right to left, strike / underline / frame marks |
| `complex-illustration` | a seven-part workplace scene with washes under the lines and faster details |
| `transform-morph` | a carried-over drawing whose lines flow into another, with a camera push-in, then the pen adds to it |

`proof-of-concept/` is not a single scene but the sources of a complete narrated video: the
storyboard with beats tied to spoken words (`src/storyboard.json`), six scene files that read it,
the sketches, and the narration's measured timings (`audio/`). Read it to see how planning, drawing
and animation fit together. To render it, create a project, copy `src/` and `audio/` over it, add a
narration recording as `audio/narration.wav` (the sample voice is not included: its text is in
`audio/transcript.txt`), then run the usual scripts (the storyboard already names the default `stock` hand). With a different recording the word indices
change: re-run `analyze-audio.mjs --words` and re-point the beats.
