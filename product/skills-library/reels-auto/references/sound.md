# Sound

Everything here is free and runs locally. `sound.py` writes `public/audio/mix.wav` (voice + bed +
effects, normalised to the brand loudness) and `sound/stems/` for checking.
The render takes the mix exactly as it is.

## Principles

- **The voice leads.** The bed is felt more than heard: it ducks under every line
  (`brand.json → sound.duck_db`) and lifts a little between them.
- **A sound needs a cause on screen.** A click where a click is seen, room tone where a room is felt.
  Text and transitions arrive in silence.
- **Silence is a tool.** Dropping the bed (`sound.silence`) before a key line or a question is often
  stronger than any sound.
- **The closing belongs to the brand.** The bed leaves before the closing logo. There is no sound mark:
  one needs the company's approval first (`brand.json → signature.enabled`, off).

## reel.json → sound

```json
"sound": {
  "bed": {"root": "D", "scale": "aeolian", "tension": 0.3, "brightness": 0.35, "motion": 0.2,
          "level_db": -10, "swells": [[t0, t1]], "seed": 7},
  "file": null,
  "events": [{"word": 15, "sfx": "click"}, {"at": 12.3, "sfx": "room", "dur": 3}, {"at": 20, "file": "sound/x.mp3", "gain_db": -14}],
  "silence": [[t0, t1]]
}
```

**The generated bed.** A slow, sparse harmonic bed, generated to the reel's exact length.
- `root` and `scale` (aeolian, dorian, phrygian, ionian, lydian, mixolydian) set its colour.
- `tension` (0–1) adds unease.
- `brightness` (0–1) adds air.
- `motion` (0–1) sets how much it moves.
- `level_db` sets how far under the voice it sits between lines.
- `swells` lift it for a moment.
- `seed` changes the chord walk. Each reel gets its own settings, chosen for its mood; a different
  seed alone already gives a different bed.

**Your own track.** `file` points at a licensed track in `sound/`. It's looped or trimmed to length,
ducked the same way, and leaves before the closing. Only use music you have the rights to for the brand's
channels.

**Effects:**
- Built-in effects are `click`, `key`, `tick`, `thud` and `room` (with `dur`).
- Real recordings come from Freesound, CC0 only (`python scripts/freesound.py search "..."`, then
  `get <reel> <id>`, with a free API key in `config.json`).
- Time an effect by `word` (+ `offset`) or `at`, and refine it once the clips exist.

**Listen** to `public/audio/mix.wav` (or the stems) before building. A bed you notice while the voice is
speaking is too loud.
