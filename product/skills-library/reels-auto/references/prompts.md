# Prompts for the AI inserts

The human runs the generator named in `config.json → generator` (default **Gemini Omni Flash 1.1**:
text→video or image→video, 9:16, clips of 4, 6, 8 or 10 s). You write prompts they can paste
without thinking, and a purpose they can judge the result against. `brief.py` lints every prompt.

## What every video prompt carries

1. **The frame:** start with `Vertical 9:16, in a single continuous shot.` The model cuts between shots
   unless told otherwise.
2. **What and where:** the subject (usually a person, described specifically: age, look, clothes; or a place, object or detail), the place, the time of day. Only for a recurring cast member: their description
   word for word.
3. **One action** that fits the clip length, described as it unfolds. Small and believable beats big
   and dramatic.
4. **The camera:** in film words (a slow push in, a locked-off frame, a gentle tilt up, a handheld drift).
   No lens or exposure numbers: they hurt coherence.
5. **The light and mood:** plain words (cool window light, a warm lamp far behind, deep shadows, shallow
   depth of field).
6. **If people appear, they're silent:** `She stays silent.` / `lips closed`. Our voiceover is the only voice.
7. **The sound:** the model generates audio with the picture. Say what it is (quiet room ambience, one
   soft click). The edit replaces it, but describing it keeps the model from inventing speech or music.

Keep it to roughly 30–120 words.

## What the model handles badly, and how to write around it

| problem | write instead |
|---|---|
| readable text, screens, interfaces, logos come out as garbage | keep screens turned away, blurred or a soft glow; put the readable thing in motion graphics |
| quoted words get printed into the frame | describe, never quote |
| there is no negative prompt; "no X" often summons X | say what is there: "a plain wall", "a locked-off tripod shot", "she stays silent" |
| hands, fingers and fast motion break | one slow hand action, close and simple, or keep hands out of frame |
| identity drifts between shots | i2v from a still made with the cast description, and the same words in every prompt |
| the first fraction of a second settles in | the edit skips about 0.5 s (`shot.in`). Size `length` for it |

## t2v or i2v: choose per shot

Both are first-class. Decide for each shot.

**Text → video (t2v):** the model invents the whole shot, so it has its full range of composition and
motion, and it's the natural fit when nothing has to match anything else. Omni 1.1 Flash ranks at or near
the top for text→video. The cost: you only see the result after paying for it.

**Image → video (i2v):** a free still is drawn first, then animated. Choose it when the opening frame must
be exact:
- a specific composition carries the meaning
- a screen must stay unreadable
- a detail must be right
- the same person must appear again

It also gives a **free preview**: a bad still is redrawn for nothing, instead of paying for a bad clip.
The cost: the motion is bound to the still, and big camera moves away from it can drift.

**Rules of thumb:**
- Open, atmospheric or motion-led shots → **t2v**.
- Shots where the first frame has to be right, or where a wrong guess would be expensive → **i2v**.
- With i2v, the video prompt describes only what happens next (action, camera, sound). The still already
  defines the subject and look.

## The purpose and the checks

- `purpose` tells the human, in one or two plain sentences, what the shot must make the viewer feel or
  understand. That's how they judge a take.
- `check` lists what to verify before sending it back: the action happens, nobody speaks, nothing
  readable appears, the camera move is smooth, the clip doesn't cut. Make it specific to this shot.

## The house grade

Ask for natural colour. `ingest.py` grades every clip to the brand look (`brand.json → grade`, set by
`reel.json → light`), so prompts can stay neutral about colour treatment.

## In Google Flow (the autopilot)

`autopilot.py` sends your prompts to Flow through flow-mcp. Four things follow from how Flow works:

- **Characters are rare.** Most reels have no cast at all. When a person must recur and a text→video shot
  shows them, the autopilot makes a Flow character from `cast[].description`, and flow-mcp quotes that
  description word for word, as a "character lock", in
  every scene that references them. Write it complete and visual: age, face, hair, build, clothes and
  their colours, and the level of realism ("photoreal"). Don't put a scene, a pose or light in it.
- **A still is the clip's first frame.** For an i2v shot, `image_prompt` is drawn (free) with the cast
  attached, and the video starts on exactly that picture. So the still must be the opening moment of
  the shot: framing, pose, light, everything. Check it closely: it is the cheapest place to fix a shot.
- **First frame or references, never both.** Flow can't hold a start frame and an attached character in
  one clip, so for i2v the look comes from the still, and the video prompt only describes what happens
  next: action, camera and sound. A t2v shot with a recurring cast member gets them attached as a reference.
- **Never reveal an unseen face mid-shot.** If the still shows only hands or a back, a move that ends on
  a face makes the model invent one, and it won't be your cast. Frame the still on the person you will
  end on, or keep the shot on what the still shows.
- **Cost:** stills are free. Omni 1.1 Flash costs about 7 credits for 4 s and 12 for 8 s at 720p
  (`config.json → flow.credits`). Prefer the shortest length that holds the beat plus about 0.5 s of
  settle-in.
