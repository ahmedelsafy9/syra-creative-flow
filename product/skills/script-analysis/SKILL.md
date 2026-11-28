---
name: script-analysis
description: Reading a script to find its central idea, audience, structure, length and risks, and planning the production from it. Use for the first task of every production.
title: Script analysis
category: story
version: 1.2.0
applies_to: [analyze_script]
---

# Script analysis

Read the whole script twice before deciding anything.

## What to find

1. **The central idea** in one sentence a 14-year-old would understand.
2. **The audience**: who is watching, where (phone feed, YouTube, a class), and what they already know.
3. **The beats**: the script's natural steps. A beat is one new thing for the viewer. Note the hook (first line) and
   the payoff (last line).
4. **Length**: count the words. Calm narration with pauses runs about 1.6 words per second in Egyptian Arabic and
   about 2.3 in English. Round to the nearest second.
5. **Register and language**: Egyptian colloquial, Modern Standard Arabic, English or mixed. Note words a voice might
   misread (names, numbers, abbreviations) and how they should be said.
6. **Risks**: facts that look wrong or outdated, claims that need care (health, money, law), lines too long to show on
   screen, missing context.
7. **What it wants to look like**: the topic's own world (money → coins, receipts, markets; internet → towers, cables).
   Is it abstract (diagrams, motion graphics) or concrete (scenes, characters)?

## Planning the production

Plan only the work this script needs. Use these task kinds:

| kind | what (you do every one; the card names the tools) |
|---|---|
| `creative_direction` | look, tone, voice, pacing |
| `voice` | the narration from the script's words (Fish Audio connector, AI Studio, or the person's recording) |
| `voice_review` | the person listens to the whole narration (added after `voice` by itself: don't plan it) |
| `studio_setup` | create the SYRA Studio project, bring the narration in |
| `transcribe_voice` | time every word of the narration in SYRA Studio |
| `plan_scenes` | split into scenes anchored to words |
| `image` | stills or clips from Google Flow, only when scenes need them |
| `build_scene` | one per scene, in SYRA Studio |
| `assemble` | sound bed, ducking, final timing |
| `review` | quality check of the whole video |
| `preview_gate` | the person watches in SYRA Studio before rendering |
| `render` | the final video, rendered by SYRA Studio |

A typical explainer: `creative_direction` → `voice` → `studio_setup` → `transcribe_voice` → `plan_scenes` →
`build_scene` × scenes → `assemble` → `review` → `preview_gate` → `render`. Dependencies use the planner ids you give;
the analysis itself is `analyze`. Keep 3–8 scenes for 30–60 seconds;
one scene per beat, merging beats shorter than 4 seconds.
