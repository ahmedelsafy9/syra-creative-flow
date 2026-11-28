// The cards a Claude worker gets in bulk production (docs/03-bulk-production.md §3.4), and the output each one must
// hand in. A worker never asks and never waits: it decides inside the course's choices and keeps going. It has no
// shell, no files and no SYRA Studio tools of its own: Flow's tools write to Studio for it and show it frames.

import { z } from "zod";
import { themeTokens, type Course, type CourseLesson, type CourseTask, type LessonScene, type SavedVoice } from "@syra-flow/shared";
import { lessonFields } from "./assemble.ts";

export interface CardSkill {
  id: string;
  title: string;
  body: string;
  dir?: string;
}

export interface CardInput {
  course: Course;
  task: CourseTask;
  lesson?: CourseLesson;
  /** The lesson's script (or, for the course plan, every lesson's). */
  scripts: { n: number; title: string; text: string }[];
  overview?: string;
  lookDesign?: string;
  voice?: SavedVoice;
  /** Word timings: [index, start, end, text]. */
  words?: [number, number, number, string][];
  skills: CardSkill[];
}

const RULES = `How bulk work goes: you are one of several workers making whole courses unattended. Never ask a question and never wait for a person: decide inside the course's choices (style, voice, theme, plan), record a real choice with flow_work_decide, and keep going. Hand in with flow_work_submit (taskId + lease from this card); a wrong output is refused with the reason: fix it and submit again. A scene or the course frame can be tried first with flow_work_try (same output): it is written into SYRA Studio, checked, and you get a frame back to judge. If a task really can't be done, flow_work_fail with the reason. Skills below may name tools you don't have here (syra-studio, flow_submit, flow_ask…): Flow does those steps for you; follow the skills' design guidance.`;

/** The composition contract SYRA Studio accepted in the spike (§9). */
export function compositionRules(id: string, duration: number): string {
  return `Write the HTML of one composition, exactly in this shape (SYRA Studio checks it and refuses anything else):
<template id="${id}-template">
<div data-composition-id="${id}" data-width="1920" data-height="1080" data-duration="${duration}" style="position: relative; width: 1920px; height: 1080px; overflow: hidden;">
  <style>
    [data-composition-id="${id}"] .title { … }   /* every rule scoped like this */
  </style>
  <div class="title" id="${id}-title">…</div>   <!-- every animated element has an id starting with "${id}-" -->
  <script>
    window.__timelines = window.__timelines || {};
    const tl = gsap.timeline({ paused: true });
    tl.fromTo("#${id}-title", { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.5, ease: "power2.out" }, 0.2);
    window.__timelines["${id}"] = tl;
  </script>
</div>
</template>
Rules: plain tl.to / tl.fromTo lines (no helper functions, no @keyframes, no CSS transitions); positions in seconds from the composition's start; animate x, y, scale, rotation, opacity, and colours (never left/top/fontSize/letterSpacing/margins); build shapes from positioned HTML elements or whole <svg> elements and animate those (transforms on SVG <g> groups render displaced); no remote URLs (pictures are files in the project's media folder, written "../media/<file>"); fonts only from the course's fonts; colours only from the course theme below; nothing off the 1920×1080 frame; keep the top-right corner (300×160 px) free for the logo.`;
}

function themeBlock(c: Course, lookDesign?: string): string {
  const t = themeTokens(c.picks.theme);
  return `The course's look: "${c.picks.lookName ?? c.picks.lookId}" from SYRA Studio's style library. Take its materials, drawing language, composition, motion and sound character; never its own colours or logo.
Theme (the team's choice; it replaces the look's colours): primary ${t.accent[0]} (hero: titles, the frame's accent, the one thing a scene is about; steps ${t.accent.slice(1).join(", ")}), secondary ${t.support[0]} (support only: diagram parts, icons, highlights, secondary cards; steps ${t.support.slice(1).join(", ")}; card fill on dark ${t.supportSurface.dark}, on light ${t.supportSurface.light}). Ground, text and neutrals come from the look.${lookDesign ? `\n\nThe look's DESIGN.md:\n${lookDesign.slice(0, 14_000)}` : ""}`;
}

function styleBlock(c: Course): string {
  if (!c.frame) return "";
  const fonts = c.fontFamilies?.length ? `\n\nThe course's fonts: ${c.fontFamilies.map((f) => `"${f}"`).join(", ")}. Use only these; their @font-face rules are added to your composition for you.` : "";
  return `\n\nThe course's visual language (style.md, approved for every lesson; follow it exactly):\n${c.frame.styleMd}${c.frame.soundMap ? `\n\nSound map:\n${c.frame.soundMap}` : ""}${fonts}`;
}

function planBlock(c: Course, n?: number): string {
  if (!c.plan) return "";
  const devices = c.plan.devices.map((d) => `- ${d.name}: ${d.principle} (e.g. ${d.example})`).join("\n");
  const mine = n ? c.plan.lessons.find((l) => l.n === n) : undefined;
  const others = n ? c.plan.lessons.filter((l) => l.n !== n).flatMap((l) => l.reserved.map((r) => `L${String(l.n).padStart(2, "0")}: ${r}`)) : [];
  return `\n\nThe course plan. Arc: ${c.plan.arc}\nSeries devices (every lesson makes these moves the same way):\n${devices}${
    mine ? `\n\nThis lesson: ${mine.point}\nBig moments: ${mine.moments.join(" · ")}\nIdeas reserved for this lesson: ${mine.reserved.join(" · ")}` : ""
  }${others.length ? `\nIdeas reserved for other lessons (don't use them here): ${others.join(" · ")}` : ""}`;
}

function skillsBlock(skills: CardSkill[]): string {
  return skills.map((s) => `\n\n## Skill: ${s.title}  (id ${s.id})\n${s.dir ? `Its folder: ${s.dir}\n\n` : ""}${s.body}`).join("");
}

function head(i: CardInput, lease: string): string {
  const l = i.lesson;
  return `## ${i.task.title}\ncourse "${i.course.title}" (${i.course.language === "ar" ? "Arabic" : i.course.language === "mixed" ? "Arabic and English" : "English"}, ${i.course.lessons.length} lessons)${l ? ` · lesson ${l.n} of ${i.course.lessons.length}: "${l.title}"` : ""}\ntaskId: ${i.task.id}\nlease: ${lease}\n\n${RULES}${i.task.note ? `\n\nNote for this attempt: ${i.task.note}` : ""}`;
}

const wordsText = (w: [number, number, number, string][], offset = 0) => w.map(([i, s, , t]) => `${i}@${(s - offset).toFixed(2)} ${t}`).join(" ");

/** The card text for a Claude task. */
export function courseCard(i: CardInput, lease: string): string {
  const c = i.course;
  const l = i.lesson;
  const t = i.task;
  const direction = c.picks.directionPrompt ? `\n\nThe team's direction for every lesson (it outranks your own taste and a skill's defaults): ${c.picks.directionPrompt}` : "";
  switch (t.kind) {
    case "course_plan":
      return `${head(i, lease)}

Write the course plan, from every script at once: it keeps lessons made in parallel one series.
- arc: what the course promises and how it builds, in 2–4 sentences, with the words the course uses for its key ideas.
- devices: 5–8 series devices, the moves every lesson makes the same way (how a lesson opens after the intro, how a key term is set, how a do/don't or a right/wrong pair is shown, how steps build, how a number lands, how a lesson recaps 2–4 takeaways before the outro). Each a principle and an example, never a fixed layout.
- lessons: for every lesson (n = 1…${c.lessons.length}): its one-sentence point; 3–6 big moments (the script's words that carry them); 1–3 visual ideas reserved for it, so no two lessons share a hero idea.
Submit: { arc, devices: [{ name, principle, example }], lessons: [{ n, point, moments: [..], reserved: [..] }] }${direction}

${themeBlock(c)}
${i.overview ? `\n\nThe course overview:\n${i.overview.slice(0, 30_000)}` : ""}

${i.scripts.map((s) => `### Lesson ${s.n}: ${s.title}\n${s.text}`).join("\n\n")}${skillsBlock(i.skills)}`;

    case "course_frame": {
      const sample = lessonFields(c, c.lessons[0]!);
      const longest = [...c.lessons].sort((a, b) => b.title.length - a.title.length)[0]!;
      return `${head(i, lease)}

Design the course frame: what every lesson shares, in the picked look and the team's theme. A learner sees it in every lesson; make it worth it.
- background: under every scene for the whole lesson: the ground with a quiet texture, grid or light that never competes with a scene. Composition id "frame-background", any duration (it is stretched).
- intro (3–8 s): the course's signature doorway: the course title small, "{{lesson_label}}" and "{{lesson_title}}" big, built with the motion the body will use. Composition id "frame-intro", duration = introSec.
- outro (3–8 s): closes the lesson and points forward: "{{next_label}}" and "{{next_title}}". Composition id "frame-outro", duration = outroSec.
- overlay: the SYRA logo, always on, in the top-right corner: <img src="../${c.studio?.logoMedia ?? "media/syra-mark.png"}"> about 64–80 px tall, 40 px from the edges, nothing else but at most one small quiet element. Never recolour or crop it. Composition id "frame-overlay".
The intro and outro use these placeholders, filled per lesson: {{course_title}} {{lesson_label}} {{lesson_title}} {{next_label}} {{next_title}} (lesson 1 reads: ${JSON.stringify(sample)}). The longest title must fit: "${longest.title}".
Fonts: choose 1–2 Google Fonts that suit teaching (readable at 36 px; ${c.language === "en" ? "" : "with an Arabic font when the course has Arabic; "}call flow_work_add_font for each before you try anything; their @font-face rules are then added to every composition for you) and use only those.
- styleMd: the course's visual language for every lesson's scenes, concrete enough that many workers design one series: the feel in a paragraph; colour roles (which theme colour does what, what is never text); type (fonts, the size scale: headings 64–120 px, body 36–48 px, labels ≥ 28 px); composition (margins, how much at once, the logo corner kept free); motion (eases, speeds, how scenes enter and leave, what stays alive); how this course shows a key term, steps, a do/don't, a comparison, a number, a person; how each series device looks.
- soundMap: one line per recurring event (scene change, a term lands, a step builds, the recap) saying what kind of sound and how loud, for later.
Try the whole frame with flow_work_try (same output as the submit): each piece is checked in SYRA Studio (lint errors come back with the reason) and you get a frame of lesson 1's intro. Fix and try again until it is right, then submit.
Submit: { introSec, outroSec, background, intro, outro, overlay, styleMd, soundMap }${direction}

${compositionRules("frame-intro", 5)}

${themeBlock(c, i.lookDesign)}${planBlock(c)}${skillsBlock(i.skills)}`;
    }

    case "lesson_voice": {
      const v = i.voice!;
      return `${head(i, lease)}

Record this lesson's narration with Fish Audio (the "fish" connector): the script below, exactly these words, in order, with voice_id "${v.fishVoiceId}" (${v.name}${v.note ? `: ${v.note}` : ""}) and model "s2.1-pro". Every lesson of the course uses this voice and these settings.
Split the script into parts of about 1,500–2,000 characters, only at sentence ends, and call text_to_speech once per part, in order. A long part may answer status=running with a task_id: collect it with get_speech. If a call times out, never call it again for the same text: find it with list_speech_history.
Submit: { parts: [{ url, text }] } — every part's audio URL (https) and the exact text it speaks, in order. The parts together must cover the whole script.

### Script
${i.scripts[0]?.text ?? ""}`;
    }

    case "lesson_scenes":
      return `${head(i, lease)}

Plan this lesson's scenes on its narration. The narration is ${l!.voiceSec!.toFixed(2)} s long; the course intro plays before it and the outro after it (not yours). Every moment of the narration has a designed scene; there is no person on screen.
- Design for the idea, not the sentence: a process that builds, two ways side by side, a figure that grows, a checklist that ticks.
- Each scene starts on the word that introduces it (use the word timings: index@seconds word), lasts at least 1.5 s, and scenes meet edge to edge from about 0 to the end of the narration (no gap over 1 s). Past ~8 s, the scene reveals something new.
- Use the series devices where this lesson makes those moves, and your reserved ideas; end with the course's recap device.
Submit: { scenes: [{ n, start, end, says, idea, onScreen: [key words, ≤ 6 per line], device? }] } with times in seconds of the narration.${direction}${planBlock(c, l!.n)}${styleBlock(c)}

### Script
${i.scripts[0]?.text ?? ""}

### Word timings
${wordsText(i.words ?? [])}${skillsBlock(i.skills)}`;

    case "scene_build": {
      const s = l!.scenes!.find((x) => x.n === t.scene)!;
      const id = sceneId(l!, s);
      const dur = Math.max(0.5, Math.round((s.end - s.start) * 1000) / 1000);
      const inScene = (i.words ?? []).filter(([, ws, we]) => we > s.start - 0.05 && ws < s.end + 0.05);
      return `${head(i, lease)}

Build scene ${s.n} of this lesson as one composition. It plays from ${s.start.toFixed(2)} s to ${s.end.toFixed(2)} s of the narration (${dur} s long; times inside it start at 0).
Idea: ${s.idea}
Says: "${s.says}"
On screen: ${s.onScreen.join(" · ")}${s.device ? `\nSeries device: ${s.device}` : ""}
Every key word, number and element appears as it is said: put its tween at the word's time below (already counted from the scene's start). Give it the effort of a hero shot: layered, alive, precise, and clearly this course.
Try it with flow_work_try({ html }): SYRA Studio checks it (lint errors come back with the reason) and you get the scene's middle frame. Judge it against the course's style and the skill's self-review; fix and try again until it is right, then flow_work_submit.
Submit: { html }${direction}

${compositionRules(id, dur)}

### Words in this scene (index@seconds from the scene's start)
${wordsText(inScene, s.start)}${styleBlock(c)}${planBlock(c, l!.n)}${skillsBlock(i.skills)}`;
    }

    case "lesson_review":
      return `${head(i, lease)}

Check this lesson as a viewer would, from the contact sheet attached (the intro, every scene in the middle, the outro). Look for: text off the frame or clipped, unreadable text, the logo corner covered, colours or type outside the course's, an empty or flat scene, a scene that doesn't show what is said, Arabic broken or reversed, a scene that looks like a copy of another.
Pass it when it is right. Otherwise list the scenes to build again, each with what to change (one round; the lesson renders after it).
Submit: { passed, redo: [{ scene, why }] }

Scenes: ${(l!.scenes ?? []).map((s) => `${s.n} (${s.start.toFixed(1)}–${s.end.toFixed(1)} s): ${s.idea}`).join(" | ")}${styleBlock(c)}${skillsBlock(i.skills)}`;

    default:
      return `${head(i, lease)}\n\nThis is the server's own work.`;
  }
}

export const sceneId = (l: CourseLesson, s: Pick<LessonScene, "n">) => `${l.code}-s${String(s.n).padStart(2, "0")}`;

// ---------------------------------------------------------------- outputs

const html = z.string().min(80, "The HTML is missing.").max(3_500_000, "The HTML is too large (keep a composition under 3.5 MB).");

export const PlanOutput = z.object({
  arc: z.string().trim().min(20).max(3000),
  devices: z.array(z.object({ name: z.string().trim().min(2).max(80), principle: z.string().trim().min(5).max(600), example: z.string().trim().min(3).max(600) })).min(3).max(10),
  lessons: z.array(z.object({ n: z.number().int().min(1), point: z.string().trim().min(5).max(600), moments: z.array(z.string().max(300)).min(1).max(8), reserved: z.array(z.string().max(300)).min(1).max(4) })),
});

export const FrameOutput = z.object({
  introSec: z.number().min(3).max(8),
  outroSec: z.number().min(3).max(8),
  background: html,
  intro: html,
  outro: html,
  overlay: html,
  styleMd: z.string().trim().min(200, "styleMd is too thin: describe the course's visual language.").max(20_000),
  soundMap: z.string().trim().max(5000).optional(),
});

export const VoiceOutput = z.object({
  parts: z.array(z.object({ url: z.string().url().startsWith("https://", "Each part needs its https audio URL."), text: z.string().min(1).max(20_000) })).min(1).max(80),
});

export const ScenesOutput = z.object({
  scenes: z
    .array(
      z.object({
        n: z.number().int().min(1),
        start: z.number().min(0),
        end: z.number().min(0),
        says: z.string().trim().min(1).max(2000),
        idea: z.string().trim().min(3).max(600),
        onScreen: z.array(z.string().max(200)).max(12),
        device: z.string().max(80).optional(),
      }),
    )
    .min(1)
    .max(60),
});

export const SceneOutput = z.object({ html });

export const ReviewOutput = z.object({
  passed: z.boolean(),
  redo: z.array(z.object({ scene: z.number().int().min(1), why: z.string().trim().min(3).max(600) })).max(30).default([]),
});
