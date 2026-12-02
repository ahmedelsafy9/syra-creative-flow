---
name: quality-control
description: Checking a whole video before the person sees it - frames, text, timing, sound and render rules - and writing findings that come with a fix. Use for the review task.
title: Quality control
category: quality
version: 1.1.0
applies_to: [review, preview_gate, render]
---

# Quality control

Watch the video as its viewer would, then as an editor would. Every finding is accurate, specific about where, and
comes with the fix you made or propose. Two rounds of fixing at most; then tell the person what is left.

## Checks

| Check | How (syra-studio) | Passes when |
|---|---|---|
| Render rules | `lint` | 0 errors (`blocksRender` false); warnings read and judged |
| Every scene | `contact_sheet` with one time per scene (the reveal moment) | one focal point; the look kept; nothing broken |
| Text | the same frames | inside the central 90%; readable on a phone; Arabic right-to-left, joined, no clipped letters |
| Timing | `get_project` (clip starts) vs the word timing | every scene starts on its word; no gaps or black frames |
| Truth | the narration | nothing on screen the narration doesn't support; numbers match |
| Sound | `get_mix` with `measure: true` | about −14 LUFS integrated, true peak below −1 dB; music under the voice |
| Promise | the direction | motion graphics stayed motion graphics; the payoff returns to the hook |
| Concept | the direction's concept against the contact sheet | the hook raises its question; each motif returns as planned and changed; no two neighbouring scenes look alike; the peaks land; nothing is decoration without a purpose |

## Writing findings

`{ severity, message, where, fixed }`: severity error = a viewer would notice something wrong; warning = it could be
better; info = a measurement worth knowing. Mark `fixed: true` only after the fix is in Studio and re-checked.
