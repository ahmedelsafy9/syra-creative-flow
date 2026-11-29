# Audio and timing

The voice decides everything. It is never cut, stretched, filtered or re-timed; the drawing is
planned around it.

## 1. Bring the narration in

```
node <SKILL>/scripts/analyze-audio.mjs <project> "<file>" --words [--model small] [--language auto]
```

| output in `<project>/audio/` | what |
|---|---|
| `narration.<ext>` | a copy of the file (the audio track of a video file is extracted to WAV). The original is never touched |
| `audio.json` | duration, sample rate, `segments` (stretches of speech) and `pauses`, from FFmpeg `silencedetect` |
| `words.json` | with `--words`: `[{i, text, start, end, prob}]`, one entry per spoken word |
| `transcript.txt` | with `--words`: one line per sentence with its word-index range and start time |

- Speech segments need only FFmpeg. Tune with `--noise -34` (dB, raise toward -28 for a noisy
  recording) and `--min-silence 0.3`.
- Word timings need Python with `faster-whisper` (`pip install faster-whisper`; set `WB_PYTHON` to
  pick an interpreter). Models: `tiny`, `base`, `small` (default), `medium`, `large-v2`, `large-v3`;
  larger is slower and more accurate. Language is detected by default, so Arabic, English or a mix
  work; pass `--language ar` only if detection is clearly wrong. A GPU is used when its libraries
  load; otherwise the script falls back to the CPU by itself.
- Without `faster-whisper` the script says so and carries on: plan beats in seconds from the
  segments.
- **Onset correction.** A recogniser often puts the first word after a pause a little early, inside
  the silence. The measured speech onsets are exact, so such words are moved to the onset (the
  recogniser's own value is kept as `heard`). On the proof-of-concept this moved 20 of 105 words,
  one of them by 0.87 s.
- Fix recognition mistakes by editing `text` only. Never change `i`, `start` or `end`: beats point
  at them.

Look things up later:

```
node <SKILL>/scripts/analyze-audio.mjs <project> --find "single line"     word indices and times
node <SKILL>/scripts/analyze-audio.mjs <project> --at 12.4                what is said around 12.4 s
```

## 2. Map scenes and beats to the voice

- Scene boundaries go in **pauses** between ideas (see `audio.json → pauses`), not mid-sentence.
- A beat is the word that names the thing: `{"id": "desk", "word": 42}`. A drawing that should be
  *finished* on a word starts earlier: `"lead": 0.6`, or put the beat on an earlier word.
- Not every sentence gets a beat, and one sentence can carry several (a list of objects).
- Emphasis: land the hero mark on the stressed word, then leave the board still for a moment.
- Deliberate overlap: a wash or a guide can run while the pen draws something else (`parallel: true`);
  two pen pieces cannot overlap, because there is one pen.
- Leave about 0.8 s at the end of each scene with nothing being drawn: the hand leaves and the
  transition has a clean frame to move.
- The last scene ends at narration length plus a tail (1–2 s) so the final mark can settle.

Then measure: `node <SKILL>/scripts/render-video.mjs <project> --check-only`. "Late" and "rushed"
lines in its output are the voice telling you a drawing does not fit where you put it.

## 3. How sync is kept

Scenes take their start from the storyboard, and the scene clock is the video's own frame clock
minus that start. A beat at 26.165 s is therefore drawn at frame 785 of a 30 fps video whatever
happened in the scenes before; nothing accumulates. The render then checks that every scene really
starts where the storyboard says.

In the editor (`npm start`) the project's `audio` is the mix or the narration, so scrubbing plays
the voice against the drawing.

## 4. Music and sound effects

```
node <SKILL>/scripts/mix-audio.mjs <project> [--pen] [--pen-gain -30]
                                   [--music bed.mp3] [--music-gain -22] [--duck 8]
                                   [--sfx sfx.json] [--length seconds]
```

Writes `audio/mix.wav`, which `render-video.mjs` uses automatically when it exists (delete it to go
back to the bare narration).

- `--pen` synthesises a soft felt-tip sound for every stroke from `output/sense.json` (run
  `--check-only` first; re-run both after changing any timing). Keep it quiet: -30 to -26 dB.
- `--music` loops the bed to length, lowers it to `--music-gain`, ducks it further under speech with
  a side-chain keyed by the narration, and fades it out.
- `--sfx` takes a JSON list: `[{"file": "audio/pop.wav", "at": 12.4, "gain": -8}]`, `at` in seconds
  on the video timeline.
- The narration is only summed with the other layers: no gain, filter, limiter or normaliser
  touches it. The script prints the peak of the result and warns if the sum would clip; lower the
  other layers then.

Verified here: the pen layer and the final mux (the proof-of-concept video uses them), and the
music path on a synthetic bed. Sound-effect one-shots use the same FFmpeg graph but were not
exercised with real files; listen to the result.

## 5. The final mux

`render-video.mjs` renders the picture silently and lets FFmpeg add the audio: the source is encoded
once to AAC 256 kb/s and padded with silence to the picture's length. `validate-video.mjs` then
checks that the audio stream exists, that audio and picture end together, and cross-correlates the
render's audio against the source at three points; more than 1.5 frames of offset fails the QA.
