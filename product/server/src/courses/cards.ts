// The cards a Claude worker gets in bulk production (docs/03-bulk-production.md §3.4), and the output each one must
// hand in. A worker never asks and never waits: it decides inside the course's choices and keeps going. It has no
// shell, no files and no SYRA Studio tools of its own: Flow's tools write to Studio for it and show it frames.

import { z } from "zod";
import { AI_STUDIO_VOICES, aspectSize, sessionFor, themeTokens, type Course, type CourseLesson, type CourseTask, type LessonScene } from "@syra-flow/shared";
import { lessonFields, SAMPLE_SEC } from "./assemble.ts";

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
  /** The style library's cards, when the team let the Director choose the look. */
  looks?: string;
  /** Where Chrome saves downloads (AI Studio narrations). */
  downloads?: string;
  /** Word timings: [index, start, end, text]. */
  words?: [number, number, number, string][];
  skills: CardSkill[];
  /** Realistic scenes: how many this lesson may mark (lesson_scenes), and where Flow saves clips (scene_clip). */
  clips?: { allowed: number; left: number; budget: number; dir: string };
  /** This session already had a card of this kind (with the skills in full) in its current conversation. */
  brief?: boolean;
}

/** Footage is an add-on inside the course's design, never the whole look (owner's rule). */
const FOOTAGE_RULE = `Footage is an add-on inside the course's look, never the look itself: the clip sits in a frame, shape or window of the design, graded toward the course theme, with the course's type and motion graphics over it, and its own sound muted.`;

const RULES = `How bulk work goes: every course is made by its own agent sessions, unattended: one master session (the course plan, the voice, the frame, a 3-second sample, and the final check of every lesson side by side) and one session per lesson (its narration, its scene plan, every one of its scenes and its review). You are the session named on this card and take only its work. You keep this conversation from task to task: the app stops you when you have nothing to do and starts you again with it. Never ask a question and never wait for a person: decide inside the course's choices (style, voice, theme, plan), record a real choice with flow_work_decide, and keep going. Hand in with flow_work_submit (taskId + lease from this card); a wrong output is refused with the reason: fix it and submit again. A scene or the course frame can be tried first with flow_work_try (same output): it is written into SYRA Studio, checked, and you get a frame back to judge. If a task really can't be done, flow_work_fail with the reason (forTeam: true when only the team can fix it, e.g. out of credits or signed out; don't try it again yourself). Skills below may name tools you don't have here (syra-studio, flow_submit, flow_ask…): Flow does those steps for you; follow the skills' design guidance.`;

/** The composition contract SYRA Studio accepted in the spike (§9). */
export function compositionRules(id: string, duration: number, aspect?: Course["picks"]["aspect"]): string {
  const { width: w, height: h } = aspectSize(aspect);
  return `Write the HTML of one composition, exactly in this shape (SYRA Studio checks it and refuses anything else):
<template id="${id}-template">
<div data-composition-id="${id}" data-width="${w}" data-height="${h}" data-duration="${duration}" style="position: relative; width: ${w}px; height: ${h}px; overflow: hidden;">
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
Rules: plain tl.to / tl.fromTo lines (no helper functions, no @keyframes, no CSS transitions); positions in seconds from the composition's start; animate x, y, scale, rotation, opacity, and colours (never left/top/fontSize/letterSpacing/margins); build shapes from positioned HTML elements or whole <svg> elements and animate those (transforms on SVG <g> groups render displaced); no remote URLs (pictures are files in the project's media folder, written "../media/<file>"); fonts only from the course's fonts; colours only from the course theme below; nothing off the ${w}×${h} frame; keep the top-right corner (300×160 px) free for the logo.`;
}

function themeBlock(c: Course, lookDesign?: string): string {
  const t = themeTokens(c.picks.theme);
  const look = c.look?.name ?? (c.picks.lookId === "auto" ? "chosen in the course plan" : (c.picks.lookName ?? c.picks.lookId));
  return `The course's look: "${look}" from SYRA Studio's style library. Take its materials, drawing language, composition, motion and sound character; never its own colours or logo.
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

function skillsBlock(skills: CardSkill[], brief?: boolean): string {
  if (brief && skills.length) return `\n\nSkills: the same as on your first card of this kind in this conversation (${skills.map((s) => s.title).join(", ")}); follow them as before.`;
  return skills.map((s) => `\n\n## Skill: ${s.title}  (id ${s.id})\n${s.dir ? `Its folder: ${s.dir}\n\n` : ""}${s.body}`).join("");
}

function head(i: CardInput, lease: string): string {
  const l = i.lesson;
  const session = sessionFor(i.course.id, i.task);
  const who = i.task.kind === "lesson_voice" && i.course.voice?.provider === "ai-studio" ? "any agent session with a browser" : session.endsWith(".master") ? `the course's master session (worker "${session}")` : `the session of lesson ${i.task.lesson} (worker "${session}")`;
  return `## ${i.task.title}\nfor ${who}\ncourse "${i.course.title}" (${i.course.language === "ar" ? "Arabic" : i.course.language === "mixed" ? "Arabic and English" : "English"}, ${i.course.lessons.length} lessons)${l ? ` · lesson ${l.n} of ${i.course.lessons.length}: "${l.title}"` : ""}\ntaskId: ${i.task.id}\nlease: ${lease}\n\n${RULES}${i.course.source === "voiceovers" ? `\n\nThis course was made from the team's own voice-overs, with no scripts: each lesson's text below is what SYRA Studio heard in its recording, so a name, number or term may be misheard. The recording is the truth: never change it, and show names and terms as the speaker says them.` : ""}${i.task.note ? `\n\nNote for this attempt: ${i.task.note}` : ""}`;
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
${i.looks ? `- lookId: the team let you choose the course's look ("Director chooses"): pick the one look from SYRA Studio's library below that suits this course, its learners and a narration of minutes (clear and calm over a long lesson beats a promo look). It is the course's look for every lesson.
` : ""}Submit: { arc, devices: [{ name, principle, example }], lessons: [{ n, point, moments: [..], reserved: [..] }]${i.looks ? ", lookId" : ""} }${direction}${i.looks ? `

SYRA Studio's style library (id: name · family · look · suits):
${i.looks}` : ""}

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

${compositionRules("frame-intro", 5, c.picks.aspect)}

${themeBlock(c, i.lookDesign)}${planBlock(c)}${skillsBlock(i.skills)}`;
    }

    case "course_voice": {
      const route = c.picks.voice;
      const fishHow = `Fish Audio (the "fish" connector): search_voices (language "${c.language === "en" ? "en" : "ar"}"; query words for the feel you want), prefer voices with many uses; the voice is its id.`;
      const aiHow = `Google AI Studio's speech voices: the voice is its name exactly as AI Studio shows it, and name is that same name. AI Studio has 2,000+ voices: the standard ones (${AI_STUDIO_VOICES.map(([n, d]) => `${n}: ${d}`).join(", ")}) and newer ones such as Rami (warm and approachable, low pitch). If the team's direction names a voice, use exactly that one.`;
      return `${head(i, lease)}

Choose the one narrator for every lesson of this course, as a production's creative direction would: a voice that suits the topic, the learners and the course's language, and that stays pleasant over many lessons. Every lesson is read with this voice and this delivery line, so the course sounds like one series.
${route === "fish" ? `The team chose Fish Audio. ${fishHow}` : route === "ai-studio" ? `The team chose Google AI Studio. ${aiHow}` : `The team let you choose (Director chooses): either ${fishHow} Or ${aiHow}`}
- style: one line of delivery direction (pace, warmth, energy), used for every lesson.
Submit: { provider: "fish" | "ai-studio", voice, name, style }${direction}
${i.overview ? `\n### Course overview\n${i.overview.slice(0, 6000)}` : ""}
### Lesson 1 (to hear the course's tone)
${i.scripts[0]?.text.slice(0, 4000) ?? ""}`;
    }

    case "lesson_voice": {
      const v = c.voice!;
      if (v.provider === "ai-studio") {
        return `${head(i, lease)}

Record this lesson's narration in Google AI Studio, in your browser (your agent's built-in browser or a Chrome extension). Exactly the script below, with the course's voice "${v.voice}" and the style line "${v.style}": every lesson of the course uses these.
1. Use a tab on https://aistudio.google.com/generate-speech (open one if none is open; reuse it if it is). If the page asks to sign in, or says a quota or limit is reached, don't try to fix it: flow_work_fail with forTeam true and what the page says. Never sign in for the team.
2. Single-speaker audio: choose the voice "${v.voice}", put the style line in the style instructions, paste the script (for a long script, parts of about 1,500–2,000 characters at sentence ends, one part at a time, in order), Run, and wait until the audio is ready.
3. Download the audio (the page's download button) once per part, in order. The app picks the files up from ${i.downloads ?? "the Downloads folder"}.
Submit: { parts: [{ text }] }: the exact text of each part you downloaded, in order. The parts together must cover the whole script.

### Script
${i.scripts[0]?.text ?? ""}`;
      }
      return `${head(i, lease)}

Record this lesson's narration with Fish Audio (the "fish" connector): the script below, exactly these words, in order, with voice_id "${v.voice}" (${v.name}; delivery: ${v.style}) and model "s2.1-pro". Every lesson of the course uses this voice and these settings.
Split the script into parts of about 1,500–2,000 characters, only at sentence ends, and call text_to_speech once per part, in order. A long part may answer status=running with a task_id: collect it with get_speech. If a call times out, never call it again for the same text: find it with list_speech_history. Out of credits: flow_work_fail with forTeam true.
Submit: { parts: [{ url, text }] }: every part's audio URL (https) and the exact text it speaks, in order. The parts together must cover the whole script.

### Script
${i.scripts[0]?.text ?? ""}`;
    }

    case "lesson_scenes":
      return `${head(i, lease)}

Plan this lesson's scenes on its narration. The narration is ${l!.voiceSec!.toFixed(2)} s long; the course intro plays before it and the outro after it (not yours). Every moment of the narration has a designed scene; there is no person on screen.
- Design for the idea, not the sentence: a process that builds, two ways side by side, a figure that grows, a checklist that ticks.
- Each scene starts on the word that introduces it (use the word timings: index@seconds word), lasts at least 1.5 s, and scenes meet edge to edge from about 0 to the end of the narration (no gap over 1 s). Past ~8 s, the scene reveals something new.
- Use the series devices where this lesson makes those moves, and your reserved ideas; end with the course's recap device.
${i.clips?.allowed ? `- Realistic scenes are on for this course (Google Flow; ${i.clips.left} of ${i.clips.budget} credits left, shared by all its lessons): you may mark up to ${i.clips.allowed} scene(s) of this lesson with clip = a one-line shot (who or what, the action, the place, the camera; no one speaking, no readable text). Choose moments where real footage says more than graphics: a real place, a person doing something, a texture. ${FOOTAGE_RULE} Every other scene is motion graphics.` : "- No realistic scenes in this lesson: every scene is motion graphics (no clip)."}
Submit: { scenes: [{ n, start, end, says, idea, onScreen: [key words, ≤ 6 per line], device?, clip? }] } with times in seconds of the narration.${direction}${planBlock(c, l!.n)}${styleBlock(c)}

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
On screen: ${s.onScreen.join(" · ")}${s.device ? `\nSeries device: ${s.device}` : ""}${s.clipMedia ? `\nRealistic clip: this scene is built around footage already in the project: <video id="${id}-clip" src="../${s.clipMedia}" muted playsinline> (it starts with the scene; scale and place it with CSS, animate its frame, never its sound). ${FOOTAGE_RULE}` : s.clipSkipped ? `\nThe realistic clip planned here wasn't made (${s.clipSkipped}): build the scene as motion graphics.` : ""}
Every key word, number and element appears as it is said: put its tween at the word's time below (already counted from the scene's start). Give it the effort of a hero shot: layered, alive, precise, and clearly this course.
Try it with flow_work_try({ html }): SYRA Studio checks it (lint errors come back with the reason) and you get the scene's middle frame. Judge it against the course's style and the skill's self-review; fix and try again until it is right, then flow_work_submit.
Submit: { html }${direction}

${compositionRules(id, dur, c.picks.aspect)}

### Words in this scene (index@seconds from the scene's start)
${wordsText(inScene, s.start)}${styleBlock(c)}${planBlock(c, l!.n)}${skillsBlock(i.skills, i.brief)}`;
    }

    case "scene_clip": {
      const s = l!.scenes!.find((x) => x.n === t.scene)!;
      return `${head(i, lease)}

Make the realistic clip for scene ${s.n} of this lesson in Google Flow (the google-flow tools). It is footage for a moment inside the course's design, not a video of its own.
Shot: ${s.clip}
The scene says: "${s.says}" · its idea: ${s.idea} · it lasts ${(s.end - s.start).toFixed(1)} s.
1. flow_status: Google Flow must be signed in, with a project open. If it is signed out, flow_work_fail with forTeam: true ("Google Flow is signed out: sign in in Flow's Chrome window"). With no project, flow_project_open one named "${c.title}".
2. Price it: flow_generate_video(prompt = the shot, written for a camera: subject, action, place, light, lens; graded toward the course theme; no one speaking, no text, model "omni-1.2-flash", ratio "${c.picks.aspect === "9:16" ? "9:16" : "16:9"}", duration about ${Math.min(8, Math.max(4, Math.ceil(s.end - s.start)))}, count 1, project_url = the open project, output_dir "${i.clips?.dir ?? ""}", auto_confirm false). It returns credit_estimate and an approval_token.
3. Book it: flow_work_spend(credits = credit_estimate, what = "${l!.code} scene ${s.n}: <the shot in a few words>"). ${i.clips ? `${i.clips.left} of ${i.clips.budget} credits are left for the course.` : ""} If it is refused, the budget is used up: flow_work_submit { skipped: "the course's Google Flow credits are used up" } and stop.
4. Only after the booking: flow_generate_video(the same request, auto_confirm true, approval_token). Never spend Flow credits any other way, and never make a second take: one booking, one clip.
5. Look at what came back (flow_screenshot if you need to see it). If it shows the wrong thing, garbled text, broken hands or someone speaking, flow_work_submit { skipped: "<what was wrong>" }: the scene becomes motion graphics. Otherwise flow_work_submit { path: <the downloaded file's full path> }: SYRA Creative Flow brings it into the course's SYRA Studio project, and the scene is built around it.
Submit: { path } or { skipped }`;
    }

    case "lesson_review":
      return `${head(i, lease)}

Check this lesson as a viewer would, from the contact sheet attached (the intro, every scene in the middle, the outro). Look for: text off the frame or clipped, unreadable text, the logo corner covered, colours or type outside the course's, an empty or flat scene, a scene that doesn't show what is said, Arabic broken or reversed, a scene that looks like a copy of another.
Pass it when it is right. Otherwise list the scenes to build again, each with what to change (one round; the lesson renders after it).
Submit: { passed, redo: [{ scene, why }] }

Scenes: ${(l!.scenes ?? []).map((s) => `${s.n} (${s.start.toFixed(1)}–${s.end.toFixed(1)} s): ${s.idea}`).join(" | ")}${styleBlock(c)}${skillsBlock(i.skills, i.brief)}`;

    case "course_sample": {
      const words = i.words ?? [];
      return `${head(i, lease)}

Make the course's 3-second sample: a real moment of lesson ${l!.n} ("${l!.title}"), made exactly as every lesson's scenes will be made. The team plays it in the app before any lesson is designed and answers "This is the course" or gives notes, so it sets the bar for every lesson: give it the effort of a hero shot.
1. Pick ${SAMPLE_SEC} seconds of the narration where something lands (a key term, a number, the start of a list, a do/don't): start = the time of the word that opens it (word timings below; the moment ends ${SAMPLE_SEC} s later, within the narration).
2. Build that moment as one composition, id "${SAMPLE_ID}", duration ${SAMPLE_SEC}, in the course frame's language (style.md below), with the series device it uses, and at least one secondary (support) colour in it so the team sees both colours at work. The course background and logo overlay are put under and over it for you.
3. Try it with flow_work_try (same output): it goes into SYRA Studio, is checked, and you get its middle frame with the background and logo. Fix and try until it is right, then submit. It renders, and the team watches it.
- styleMd (optional): the course's style.md again, sharpened by what the sample taught you (real sizes, eases, how a device looks): every lesson session reads it.
Submit: { start, html, styleMd? }${direction}

${compositionRules(SAMPLE_ID, SAMPLE_SEC, c.picks.aspect)}

### Lesson ${l!.n}'s narration (index@seconds)
${wordsText(words)}${styleBlock(c)}${planBlock(c, l!.n)}${skillsBlock(i.skills, i.brief)}`;
    }

    case "course_check":
      return `${head(i, lease)}

Every lesson of the course is rendered. Check the whole course the way a learner who watches lesson 1 and lesson ${c.lessons.length} would: the contact sheets attached, one per lesson in order (each: the intro, its scenes in the middle, the outro).
They must read as one course: the same frame, colours, type, logo and series devices used the same way, and no lesson that looks like a different hand made it. Look also for a lesson whose body is thin, flat or repetitive next to the others, a scene that copies another lesson's idea, text off the frame, Arabic broken or reversed.
Pass the course when it holds together. Otherwise name, per lesson, the scenes to change and exactly what to change: those lessons' sessions rebuild them and the lessons render again. One round: be precise, and send only real problems.
Submit: { passed, fixes: [{ lesson, scenes: [{ scene, why }] }] }

${c.lessons.map((x) => `L${String(x.n).padStart(2, "0")} "${x.title}": ${(x.scenes ?? []).map((s) => `${s.n} ${s.idea}`).join(" | ")}`).join("\n")}${styleBlock(c)}${planBlock(c)}${skillsBlock(i.skills, i.brief)}`;

    default:
      return `${head(i, lease)}\n\nThis is the server's own work.`;
  }
}

/** The sample's scene composition (docs/04 §3). */
export const SAMPLE_ID = "sample-scene";

export const sceneId = (l: CourseLesson, s: Pick<LessonScene, "n">) => `${l.code}-s${String(s.n).padStart(2, "0")}`;

// ---------------------------------------------------------------- outputs

const html = z.string().min(80, "The HTML is missing.").max(3_500_000, "The HTML is too large (keep a composition under 3.5 MB).");

export const PlanOutput = z.object({
  lookId: z.string().trim().min(1).max(120).optional(),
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
  // Fish Audio parts carry their URL; Google AI Studio parts are downloaded in Chrome and picked up by the app.
  parts: z.array(z.object({ url: z.string().url().startsWith("https://", "Each part's URL is https.").optional(), text: z.string().min(1).max(20_000) })).min(1).max(80),
});

export const CourseVoiceOutput = z.object({
  provider: z.enum(["fish", "ai-studio"]),
  voice: z.string().trim().min(2).max(80),
  name: z.string().trim().min(2).max(80),
  style: z.string().trim().min(3).max(400),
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
        /** A realistic scene: the shot to make in Google Flow (only when the course has realistic scenes on). */
        clip: z.string().trim().min(5).max(300).optional(),
      }),
    )
    .min(1)
    .max(60),
});

/** A realistic-scene clip: the file Google Flow saved, or why it wasn't made (the scene becomes motion graphics). */
export const ClipOutput = z.union([z.object({ path: z.string().trim().min(3).max(1000) }), z.object({ skipped: z.string().trim().min(3).max(500) })]);

export const SceneOutput = z.object({ html });

export const SampleOutput = z.object({
  start: z.number().min(0),
  html,
  styleMd: z.string().trim().min(200).max(20_000).optional(),
});

export const CheckOutput = z.object({
  passed: z.boolean(),
  fixes: z
    .array(z.object({ lesson: z.number().int().min(1), scenes: z.array(z.object({ scene: z.number().int().min(1), why: z.string().trim().min(3).max(600) })).min(1).max(30) }))
    .max(80)
    .default([]),
});

export const ReviewOutput = z.object({
  passed: z.boolean(),
  redo: z.array(z.object({ scene: z.number().int().min(1), why: z.string().trim().min(3).max(600) })).max(30).default([]),
});
