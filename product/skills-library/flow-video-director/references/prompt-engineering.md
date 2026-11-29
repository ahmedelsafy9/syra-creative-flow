# Prompts

In direct mode the prompt reaches the model exactly as written. Nothing wraps it, so it must stand alone.

## Shape of a clip prompt

Write in plain sentences, in this order. Keep each block identical across clips except Action and Dialogue.

1. **Shot**: framing, camera height, camera movement ("static").
2. **Subject**: the character bible paragraph, unchanged.
3. **Setting**: the environment paragraph, including the logo's position ("the supplied logo on the wall behind, unchanged").
4. **Action**: what happens in this clip only. One main action. Where the hands are, where the eyes look.
5. **Dialogue** (Route 1 and Route 2): the exact words, in the language spoken, in quotation marks, with pacing. Do not translate or paraphrase the user's recording.
6. **Performance**: expression and gesture tied to the meaning of the line, not generic ("opens a hand on 'three tools'").
7. **Light and look**.
8. **Avoid**: a short list of the failures that matter for this shot.

Length: a clip prompt is usually 120 to 220 words. Longer prompts do not buy more control; contradictions cost it.

## Model-aware choices

- **Omni 1.2 Flash, 3 to 15 s**: one continuous action per clip. For a long clip give two or three beats with rough timing ("for the first half…, then…"), never a shot list.
- **Fixed-length models (Veo, 8 s)**: write for the whole 8 s; the dialogue segment must fit inside it.
- **With a start frame**: describe what changes from that frame, and say "begin exactly from the supplied frame". Do not re-describe a different composition.
- **With image ingredients**: name what each is for ("the person in the reference image", "the logo in the reference image").
- **With a video ingredient**: Flow sets the length. Say what to take from it (the motion) and what not (its setting).
- **Extension prompts**: only what happens next. Restate wardrobe, light and camera in one sentence each; begin from the last pose.

## Gestures that match speech

From the transcript, mark for each clip: the emphasised words, any list ("first… second…"), any question, any pause. Give one gesture per marked beat and keep the hands at rest between them. Too many gestures look worse than too few.

## Avoid lists

Use the ones that apply; do not paste all of them.

- Identity: face drift, changed hairstyle, changed clothing
- Hands: extra or fused fingers, hands passing in front of the face or the logo
- Set: moving furniture, new objects, extra people
- Logo: altered lettering, redrawn or distorted logo
- Camera: zoom, pan, cut, shake
- Text: captions, subtitles, on-screen text
- Sound (Route 1): music, sound effects

## What a prompt cannot fix

- Exact lip sync to an external recording (see `audio-and-lipsync.md`).
- Pixel-accurate logos; use a start frame that contains the logo, or composite in post.
- A reference that was never attached; check `references_attached`.

Templates are in `assets/prompt-templates/`. Fill every bracket; delete any line that does not apply rather than leaving it vague.
