# Audio: the user's voice is the clock

- The voice-over is the user's. Never generate narration, never replace it, never rewrite it without permission.
- `hp.py init` copies it untouched into `audio/` (sha256 recorded). From a video container the audio stream is
  copied, not re-encoded. A `--range A,B` pilot excerpt is the only cut, and it is recorded as an excerpt.
- `hp.py assemble` puts that exact stream into the master (`-c:a copy` when it is AAC; otherwise AAC 320k), aligned at 0.
- `hp.py qa` proves it: bit-identical stream check (when copied), cross-correlation lag at three points, and a per-second
  RMS comparison that flags any second where the master is quieter than the voice (missing or attenuated speech).

## Analysis (`hp.py audio <work>`)

- Duration, noise floor, peak, clipping samples (reported, not "fixed").
- Pauses from FFmpeg `silencedetect` (-35 dB, 0.3 s).
- Narration segments: word runs split at pauses >= 0.35 s or sentence punctuation -> `plan/timeline.json`.
- Emphasis: words louder than their neighbourhood (local z-score) -> good moments for a pop, a cut or a camera beat.
- The 50 ms loudness envelope is stored for QA (frozen picture while talking).

## Transcript

- `scripts/audio/transcribe.py` (faster-whisper, local, word timestamps, Arabic/English code-switching) writes
  `transcript.json` (words `{i, text, start, end}`), `transcript.txt`, `segments.json`, `transcript.srt`.
- Fix misheard words in `transcript.json` (text only, never the times); `hp.py words` lists `i:word@seconds` for cueing.
- With a written script too: compare it with the transcript sentence by sentence; report differences (added,
  missing, changed words) to the user. The recording wins for timing; never silently drop spoken content.

## Timeline mapping

audio time -> narration segment (`timeline.json`) -> scene (`project.json` scenes tile the whole voice, no gaps)
-> visual events (word cues `S.w(i)` in the scene file) -> animation. Scene boundaries sit in pauses, at the ends of segments.
