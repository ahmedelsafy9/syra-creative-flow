# Sound design

Sound carries as much of the feeling as the pictures. You design it the same way: for this video, moment by moment.
No script places sounds, and no list of "a whoosh on every slide" applies. A video where every movement makes a
noise sounds cheap; a video with no sound under its reveals feels dead.

## Deciding

Go through the video scene by scene, with the picture and the words in mind:

- **What is this moment?** A reveal, a figure landing, a map filling, a shift to a new idea, a build-up, a pause for
  the idea to sink in. Each wants something different, sometimes nothing.
- **What does the movement do?** Fast or slow, light or heavy, one hit or a rising build. The sound has the same
  shape, the same length, and lands on the same frame.
- **What does the voice need?** Narration must stay clear. Effects sit under it; the loud ones go where the voice
  pauses.
- **What does the style say?** Its `sound.md`: its palette of sounds, how present they are, music or none.
- **Consistency inside a video:** the same kind of event sounds the same throughout the video (every figure that
  lands, every scene change), so the sound becomes part of the language, and the special moments sound special.

## The library

`list_sounds` lists what SYRA Studio has right now: its own pack plus the team's sound folder. Both change, so look
every time, with a `query` for the kind of sound you need ("whoosh", "riser", "hit", "click"…). Never assume a
sound exists because an earlier video used it; never rely on a fixed list.

The library is there to be used when it has the right sound. It is not the limit of what a video may sound like.
When nothing fits, make the sound.

## Making a sound

Make it in `<workdir>/sounds/<what-it-is>.wav` (48 kHz, stereo, 16-bit), then `import_media([its full path],
{"folder": "sounds"})` and `add_clip(<the path it returns>, start, track)`. Listen-free checks you can do: its
length (`ffprobe`), its peak level (`volumedetect`), and its waveform/spectrum picture (`showwavespic`,
`showspectrumpic`) to see its shape.

FFmpeg can make most motion-graphics sounds from nothing. The building blocks:

| what | FFmpeg |
|---|---|
| a tone | `-f lavfi -i "sine=frequency=880:duration=0.4"` |
| noise (air, whoosh body) | `-f lavfi -i "anoisesrc=color=pink:duration=0.8:amplitude=0.6"` (white, pink, brown) |
| any formula | `-f lavfi -i "aevalsrc='sin(2*PI*(200+600*t)*t)':s=48000:d=0.6"` (a sweep) |
| shape it in time | `afade=t=in:d=0.05`, `afade=t=out:st=0.2:d=0.4`; `volume='…':eval=frame` for a custom envelope |
| colour it | `lowpass=f=…`, `highpass=f=…`, `bandpass=f=…:width_type=o:w=1`; a moving filter for a whoosh |
| pitch and speed | `asetrate=48000*1.5,aresample=48000` (higher and shorter), `atempo` (speed only) |
| space | `aecho=0.8:0.6:40\|80:0.4\|0.2`, `areverse` for a reverse swell |
| layer | several inputs into `amix=inputs=3:normalize=0` |

Shapes that recur in motion design:

- **Whoosh**: pink or white noise, 0.3–0.8 s, a band-pass whose frequency sweeps up then down, faded in and out.
- **Riser** (into a reveal): noise plus a rising sine sweep, 1–3 s, getting louder, ending exactly on the reveal.
- **Hit / impact** (a figure landing): a short low sine drop (120 → 45 Hz in 0.2 s) layered with a 30 ms noise click,
  fast decay.
- **Tick / click** (items counting in): 5–20 ms of filtered noise or a very short high sine.
- **Pop** (a small element appearing): a sine with a fast upward pitch blip, 60–120 ms.
- **Shimmer** (something positive): a few high sines a few Hz apart, slow fade, a little echo.

For anything longer or more musical, Python with numpy writing a WAV is fine too. Keep every sound you make in the
work dir; never write into SYRA Studio's pack or the team's folder. A made sound worth reusing: tell the user, who
can add it to the team's folder.

## Placing and mixing

- One task (`begin_task("Sound design")`), a `begin_group` per passage of the video.
- Library sounds: `add_sound(sound, start, track)`. Your own: `add_clip(src, start, track)`. Put effects on tracks
  of their own, away from the voiceover's.
- Time each sound to the frame its movement happens, not to the word: a hit lands with the figure, a riser ends on
  the reveal (its start is the reveal's time minus its length), a whoosh peaks mid-movement.
- `set_clip_audio(clip, volumeDb, fadeIn, fadeOut)` for every clip. A starting point: effects under speech
  −14 to −20 dB, in a pause −8 to −12 dB; risers and beds faded in. Trust the style's `sound.md` over these numbers.
- Music, when the style has it: one bed for the body, `add_clip` it, `set_clip_audio` with fades, then
  `duck_music(clip)` so it dips under the narration (−12 dB by default; the style may say more or less).
- Never touch the voiceover clip's level or timing. SYRA Studio sets the export's loudness (−14 LUFS): don't
  normalise or compress anything yourself.
- After placing: `get_project` to see every sound clip's time, and `contact_sheet` at those times to check each one
  sits on its picture. In a lesson session nobody listens before the render: be exact (lesson.md → Step 8).

## Music in a course

One bed for the whole course, so the lessons sound like one series: chosen or made by the course session, approved
with the sample, saved as `style/chrome/music-bed.wav`, described in `style.json → music`. A lesson never picks its
own music: `music_bed.py <workdir>` cuts the course's bed to its timeline (looping it with a crossfade when the
lesson is longer), then it goes in with `import_media`, `add_clip`, `set_clip_audio` and `duck_music`.

What a course bed must be: calm and steady, under a voice for minutes without tiring; a light pulse at most; no
melody that competes with speech, no vocals, no big drops or builds; warm rather than cold for people skills, a
little firmer for technical or safety topics. In order of preference: a track the user gives (they have the rights);
a fitting bed in SYRA Studio's library (`list_sounds` with "music", "bed", "ambient", "corporate", "background";
listen-free checks: its length, `volumedetect`, `showspectrumpic`); otherwise `compose_bed.py` (bright, warm or focus).
The user hears it at checkpoint 2, so that is where it gets its yes.

## A course's sound.md

Written by the course session before the lessons start, from the frame preview and the sample:

- **Character**: what this style sounds like in one paragraph (soft and airy, punchy and digital, warm and
  documentary…).
- **Palette**: the kinds of sound it uses and for which events (scene change, figure landing, list item, map,
  reveal), and what it never uses. Describe sounds by what they are, not by a library id, because the library
  changes.
- **Presence**: how often sounds happen and how loud, relative to the voice.
- **Music**: none, or what kind, how loud, and when it drops out.
- **The frame's sounds**: what the intro and outro sounds are (the files are in `chrome/`).
- **One sound per recurring event:** for each series device and common event (a key term lands, a step builds,
  a do/don't flips, the recap, a scene change), the kind of sound and its level, so twelve lessons sound alike.
