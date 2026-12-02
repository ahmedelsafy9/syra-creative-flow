---
name: hyperframes-motion-design
description: Designing and building a scene as HyperFrames motion graphics inside SYRA Studio (HTML, CSS, SVG, GSAP), to a high craft bar and Studio's rules. Use for every build_scene task and any later change to a scene.
title: Motion design in SYRA Studio
category: motion
version: 1.1.0
applies_to: [build_scene, assemble, review]
---

# Motion design in SYRA Studio

Distilled from the team's `reels-auto` motion-craft brief and SYRA Studio's agent contract.

## The bar

Each scene is a short film made from one line of narration. Don't illustrate the line: find the one visual idea that
makes it *felt*, the image someone would describe to a friend. If your first idea is the obvious one, it is the one
every other video already had: find the second or third. Be bold with scale, space, rhythm, tension and release.

What made earlier work dull: layouts instead of images (tidy boxes, a centred title), everything at a cautious size,
one entrance then stillness, only fades, and the same construction scene after scene. Two scenes in one video should
never feel like the same idea twice.

The only fixed things: the direction's look (palette, type, motion character from its DESIGN.md), readable on a phone,
truth (nothing the narration doesn't support, no invented numbers), and motion that seeks (GSAP only).

When the direction has a concept, your scene is one beat of a film, not a standalone piece: build its purpose and
feeling, draw its motif exactly as the concept says it looks in this style (changed from its last appearance), use its
planned composition and camera move, follow the concept's camera and motion language, and end on its planned
transition so the next scene can pick it up.

## The composition (HyperFrames, as SYRA Studio writes it)

One file per scene: `compositions/scene-N.html`, made with `create_composition(name "scene-N", width, height,
duration)` and then written whole with `write_file(path, content, label)`:

```html
<template id="scene-2-template">
<div data-composition-id="scene-2" data-width="1920" data-height="1080" data-duration="6.5"
     style="position: relative; width: 1920px; height: 1080px; overflow: hidden; background: #F3F6F4;">
  <style>
    [data-composition-id="scene-2"] .headline { position: absolute; right: 160px; top: 380px; font-family: "IBM Plex Sans Arabic"; font-size: 96px; direction: rtl; }
  </style>
  <div class="headline" id="scene-2-headline">القيمة هي اللي اتغيّرت</div>
  <script>
    window.__timelines = window.__timelines || {};
    const tl = gsap.timeline({ paused: true });
    tl.from("#scene-2-headline", { y: 60, opacity: 0, duration: 0.7, ease: "power3.out" }, 0.4);
    window.__timelines["scene-2"] = tl;
  </script>
</div>
</template>
```

Then `add_clip(src "compositions/scene-N.html", start = the scene's start in seconds, track 1)` so it plays under the
narration (track 0). The scene's own timeline starts at 0 when the clip starts.

## Rules SYRA Studio enforces (lint errors otherwise)

- Animation is a paused GSAP timeline registered in `window.__timelines["<composition id>"]`. No CSS `@keyframes` or
  transitions: they don't seek.
- Write plain `tl.to / tl.from / tl.fromTo` lines, never through a helper function (Studio's animation tools only edit
  plain lines).
- Animate `x`, `y`, `scale`, `rotation`, `opacity`, `clipPath`, `filter`, colours, SVG attributes. Never animate
  `letterSpacing`, `wordSpacing`, `fontSize`, `left`, `top` or margins.
- Never put a CSS transform on an element GSAP moves: give the start state in the tween (`from`/`fromTo`).
- Scope CSS to the scene: `[data-composition-id="scene-N"] …`. Ids start with the scene id (`scene-2-…`) and are unique.
- No remote URLs (fonts, images, scripts). Fonts come with `add_font(family)` (SYRA Studio has IBM Plex Sans Arabic,
  Montserrat, JetBrains Mono) or `add_font(family, path)`; images come in with `import_media` first.
- Keep each file well under 4 MB (one scene per file does this).

## Arabic

- Arabic text sits in an element with `direction: rtl`; never split it into letters, never letter-space it.
- Headlines: key words only (≤ 6 per line, 2 lines), large. Right-aligned in landscape, centred in vertical.
- One numeral style per video (Arabic-Indic ١٢٣ for Arabic-first pieces).

## Timing

- A scene starts on the word that introduces it. Time the scene's main reveal to the word it leans on: from the word
  timing, (word start − scene start), minus about 0.1 s.
- Keep something changing while the scene is on screen, or make stillness clearly deliberate.

## Editable for the person

Give each headline its text as a control, so the person can change it in SYRA Studio without code: declare it on the
composition (`data-composition-variables`) and bind the element (`data-var-text`), as Studio's sample projects do;
then `set_control` changes it later. Keep the bound element's own animation off the property the control owns.

## Self-review (every scene, before submitting)

Capture a frame in the middle (`flow_capture_frame`) and answer honestly:
1. Can I describe its image in one sentence without reading its words?
2. Is it unlike the other scenes in this video, and does it still feel like the same film (look, motifs, motion language)?
3. Does it deliver the scene's planned purpose and feeling, and add something the narration doesn't say alone?
4. Would one frame stop someone scrolling?
5. Does the eye get something new while it plays?
6. Is all text inside the safe area and readable on a phone?
Any "no": redesign before submitting.
