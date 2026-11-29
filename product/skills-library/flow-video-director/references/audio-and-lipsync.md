# Audio and lip sync

## What Flow lets you put in (observed 2026-11-15)

- **Voices**: a list of built-in voices in the ingredient picker (for example Achernar, Achird, Algenib). They select how generated speech sounds.
- **Video ingredients**: clips from the project or an upload.
- **Uploads**: images and video only (`.png .jpg .jpeg .webp .gif .heif .heic .mp4 .m4v .mov .3gp .avi`). The dialog does not accept `.wav`, `.mp3` or `.m4a`.

So Flow offers **no way to give the model the user's own audio file to speak**. Google describes "audio cues and voice references" for the model, but that is not a control in this Flow account. Do not tell the user their recording will drive the mouth.

Two things that sound similar and are not:

| | Generated audio | Original audio |
|---|---|---|
| Where the sound comes from | The model, in a Flow voice | The user's file |
| Lip sync | The model animates the mouth to the speech it generates | The mouth was animated to something else; the original is laid on top afterwards |
| Is it the user's voice | No | Yes |

## Routes, with their honest result

**Route 1: original voice, picture matched to it (default when the user supplied a recording).**

1. Split the audio at pauses; each clip covers one segment.
2. Each prompt contains the exact words spoken in that segment, in the original language, marked as dialogue, plus the pacing ("speaks steadily for the whole clip, short pause after …"). This makes the mouth move with roughly the right words at roughly the right time.
3. In assembly the generated audio is dropped and the original audio is laid over the picture.

Result: the voice is preserved exactly. Mouth movement is **approximate**. It drifts most on long clips and fast speech. QA rates lip sync NEEDS REVIEW until someone has watched the clip against the audio, and FAIL if the mismatch is visible.

**Route 2: generated voice.**

The model speaks the lines in a Flow voice (`voice:<name>` ingredient). Lip sync is whatever the model produces for its own audio. The voice is not the user's, the timing will not match the original recording, and the language/accent may differ. Use only if the user chooses it.

**Route 3: a dedicated lip-sync step outside Flow.**

Generate the picture with Route 1, then run a lip-sync tool on picture + original audio. This skill does not include one. Propose it when Route 1 fails QA; it is the user's decision and their tool.

**Not established: a video reference that carries the original audio.** Flow accepts a video ingredient, and a video file can hold the recording, but nothing observed shows that Flow uses a reference's sound, and Google describes video references as short motion clips. Treat it as an experiment: it costs credits, so it needs its own dry run and approval, and it proves nothing until the result has been watched.

## Preparing the audio

- `scripts/analyze_audio.py <audio> --json plan/audio.json` gives duration, codec, sample rate, channels and the pauses (FFmpeg `silencedetect`).
- Never re-encode, trim or normalise the original. Work on copies in `audio/`.
- If no pauses are found (music bed, noise), lower the threshold or shorten the minimum length, and tell the user the cut points are less certain.
- Cut in the middle of a pause, never on its edge.

## Reporting

Say which route was used. State lip sync as: not checked, checked and acceptable, or checked and mismatched at given times. Waveform alignment and matching durations are not evidence of lip sync.
