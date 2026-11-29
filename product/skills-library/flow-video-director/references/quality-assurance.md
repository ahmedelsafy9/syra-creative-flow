# Quality assurance

Every generated clip gets a report before the next clip is prepared. Verdicts: **PASS**, **NEEDS REVIEW**, **FAIL**.

- PASS: checked, and it meets the brief.
- NEEDS REVIEW: could not be judged from the evidence available, or borderline. The user decides.
- FAIL: checked, and it does not meet the brief. Say where (timecode) and why.

A criterion nobody looked at is NEEDS REVIEW, never PASS.

## Making the report

```
python scripts/inspect_video.py renders/clip03.mp4 --json qa/clip03.inspect.json
python scripts/extract_frames.py renders/clip03.mp4 --out frames --count 5
python scripts/compare_frames.py frames/clip02_last.png frames/clip03_first.png
python scripts/qa_report.py renders/clip03.mp4 --clip-id clip03 --expected-duration 14 ^
       --reference assets/character_front.png --previous renders/clip02.mp4 --out qa/clip03.md
```

`qa_report.py` fills in what can be measured (container, size, frame rate, length against the plan, audio stream, seam difference, difference from the reference frame) and leaves every visual judgement as NEEDS REVIEW for you to complete after looking at the frames and the clip.

Look at the extracted frames yourself (first, last and the in-between samples) and, where you can, play the clip. Fill in each line with what you saw.

## Criteria

| # | Criterion | Look for | Typical FAIL |
|---|---|---|---|
| 1 | Character identity | Same person as the reference in every sampled frame | Face changes mid-clip |
| 2 | Face and proportions | Eyes, nose, mouth, jaw, head size | Asymmetry, melting, wrong age |
| 3 | Hair and clothing | Cut, colour, garments, accessories | Sweater changes colour or texture |
| 4 | Hands and gestures | Finger count, joints, gestures fit the words | Extra fingers, hands through objects |
| 5 | Lip sync | Mouth against the audio that will be delivered | Mouth closed on speech, visibly off |
| 6 | Dialogue and expression | Expression fits the meaning and tone | Smiling through a serious line |
| 7 | Logo | Lettering, shape, colour, position, legibility | Any altered letter |
| 8 | Office / background | Furniture, objects, wall, no new items or people | Laptop moves or vanishes |
| 9 | Camera | Height, framing, no unintended move | Drift, zoom, cut |
| 10 | Audio | Clean, no clipping; for Route 1 the delivered audio is the original | Generated music under speech |
| 11 | Transitions | Pose, light, framing across the cut into this clip | Visible jump |

Technical checks (measured): duration within tolerance of the plan, expected resolution and ratio, a video stream present, frame rate consistent with the other clips.

## Lip sync specifically

- Route 1 (original audio over the picture): default NEEDS REVIEW. PASS only after watching the clip with the original audio laid over it. `assemble_video.ps1` can build a single-clip preview for this.
- Route 2 (generated voice): judge against the clip's own audio.
- Matching durations or waveforms are not evidence.

## After the verdict

- All PASS: go on to the next clip.
- Any NEEDS REVIEW: show the user the frames and the specific question. Wait.
- Any FAIL: report it with the evidence and propose one of: regenerate with a changed prompt, change the reference, edit in Flow, fix in post, or accept. **Never regenerate automatically.** A regeneration is a new dry run, a new approval message and a new token.

## Final video

Run QA once more on the assembled file: total duration against the audio, audio/video length difference, every seam, the logo at three points, and a full watch-through if possible. Report the measured numbers.
