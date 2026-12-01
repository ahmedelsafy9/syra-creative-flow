// The mechanical parts of a lesson (docs/03-bulk-production.md §3.5), done by the server with no Claude time:
// joining the voice parts, filling the frame's words for one lesson, and writing the lesson's page, the top-level
// composition SYRA Studio renders on its own (§3.6, spike §9).

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { aspectSize, type Course, type CourseFrame, type CourseLesson } from "@syra-flow/shared";

const run = promisify(execFile);

export class AssembleError extends Error {}

/** ffprobe beside ffmpeg (SYRA Studio ships both in one folder). */
function ffprobeFor(ffmpeg: string): string {
  return join(dirname(ffmpeg), process.platform === "win32" ? "ffprobe.exe" : "ffprobe");
}

/** A media file's length in seconds. */
export async function probeSeconds(ffmpeg: string, file: string): Promise<number> {
  const probe = ffprobeFor(ffmpeg);
  if (!existsSync(probe)) throw new AssembleError(`ffprobe isn't at ${probe}.`);
  const { stdout } = await run(probe, ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", file], { windowsHide: true });
  const sec = Number.parseFloat(stdout.trim());
  if (!Number.isFinite(sec) || sec <= 0) throw new AssembleError(`Couldn't read the length of ${file}.`);
  return sec;
}

/** Joins voice parts, in order, into one 48 kHz stereo WAV. Returns its length in seconds. */
export async function joinVoice(ffmpeg: string, parts: string[], out: string): Promise<number> {
  if (!parts.length) throw new AssembleError("There are no voice parts to join.");
  if (!existsSync(ffmpeg)) throw new AssembleError(`FFmpeg isn't at ${ffmpeg}. Is SYRA Studio installed?`);
  const inputs = parts.flatMap((p) => ["-i", p]);
  const chain = parts.map((_, i) => `[${i}:a]aresample=48000,aformat=sample_fmts=s16:channel_layouts=stereo[a${i}]`).join(";");
  const concat = `${parts.map((_, i) => `[a${i}]`).join("")}concat=n=${parts.length}:v=0:a=1[out]`;
  await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...inputs, "-filter_complex", `${chain};${concat}`, "-map", "[out]", "-c:a", "pcm_s16le", out], { windowsHide: true, maxBuffer: 8_000_000 });
  return probeSeconds(ffmpeg, out);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The words a lesson's frame shows (course-style.md fields), in the course's language (Western digits). */
export function lessonFields(course: Course, lesson: CourseLesson): Record<string, string> {
  const next = course.lessons.find((l) => l.n === lesson.n + 1);
  const count = course.lessons.length;
  const ar = course.language !== "en";
  return {
    course_title: course.title,
    lesson_label: ar ? `الدرس ${lesson.n} من ${count}` : `Lesson ${lesson.n} of ${count}`,
    lesson_number: String(lesson.n),
    lesson_count: String(count),
    lesson_title: lesson.title,
    next_label: next ? (ar ? "الدرس التالي" : "Next lesson") : ar ? "نهاية الكورس" : "Course complete",
    next_title: next ? next.title : course.title,
  };
}

/**
 * A frame template made for one lesson: every "frame-intro" (its composition id and its element-id prefix) becomes
 * "L03-intro", and every {{field}} becomes that lesson's words.
 */
export function fillFrame(template: string, piece: "intro" | "outro", lessonCode: string, fields: Record<string, string>): string {
  return template.replaceAll(`frame-${piece}`, `${lessonCode}-${piece}`).replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, k: string) => (k in fields ? esc(fields[k]!) : m));
}

export const tracksFor = (n: number) => n * 10;

/** Where a lesson's pieces sit on its own timeline. */
export function lessonTimes(frame: Pick<CourseFrame, "introSec" | "outroSec">, voiceSec: number) {
  const voiceAt = frame.introSec;
  const outroAt = voiceAt + voiceSec;
  return { voiceAt, outroAt, total: Math.round((outroAt + frame.outroSec) * 1000) / 1000 };
}

/**
 * The lesson's page: a full HTML document beside index.html, so SYRA Studio renders it alone. Layers, back to front:
 * the course background, the scenes, the intro and outro, the logo overlay; the narration starts when the intro ends.
 * Each lesson has its own track numbers (n×10 …), since Studio's lint counts tracks across the project.
 */
export function lessonPage(lesson: CourseLesson, frame: Pick<CourseFrame, "introSec" | "outroSec">, aspect?: Course["picks"]["aspect"]): string {
  const { width: W, height: H } = aspectSize(aspect);
  if (!lesson.voiceSec || !lesson.voiceMedia) throw new AssembleError(`${lesson.code} has no narration in SYRA Studio yet.`);
  const scenes = lesson.scenes ?? [];
  if (!scenes.length || scenes.some((s) => !s.file)) throw new AssembleError(`${lesson.code} has scenes that aren't built yet.`);
  const { voiceAt, outroAt, total } = lessonTimes(frame, lesson.voiceSec);
  const id = `lesson-${String(lesson.n).padStart(2, "0")}`;
  const T = tracksFor(lesson.n);
  const r = (x: number) => Math.round(x * 1000) / 1000;
  const comp = (cid: string, src: string, start: number, duration: number, track: number, z: number) =>
    `  <div class="clip" id="${lesson.code}-${cid}" data-composition-src="${src}" data-composition-id="${cid}" data-start="${r(start)}" data-duration="${r(duration)}" data-playback-start="0" data-track-index="${track}" data-width="${W}" data-height="${H}" style="position: absolute; left: 0px; top: 0px; width: ${W}px; height: ${H}px; z-index: ${z}"></div>`;
  const clips = [
    comp("frame-background", "compositions/frame-background.html", 0, total, T, 1),
    ...scenes.map((s) => comp(`${lesson.code}-s${String(s.n).padStart(2, "0")}`, s.file!, voiceAt + s.start, Math.max(0.5, s.end - s.start), T + 1, 2)),
    comp(`${lesson.code}-intro`, `compositions/${lesson.code}-intro.html`, 0, frame.introSec, T + 2, 3),
    comp(`${lesson.code}-outro`, `compositions/${lesson.code}-outro.html`, outroAt, frame.outroSec, T + 2, 3),
    comp("frame-overlay", "compositions/frame-overlay.html", 0, total, T + 3, 9),
    `  <audio class="clip" id="${lesson.code}-voice" src="${lesson.voiceMedia}" data-start="${r(voiceAt)}" data-duration="${r(lesson.voiceSec)}" data-track-index="${T + 4}" data-volume="1"></audio>`,
  ];
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(`${lesson.code} ${lesson.title}`)}</title>
<style>
html, body { margin: 0; background: #000; }
#stage { position: relative; width: ${W}px; height: ${H}px; overflow: hidden; background: #000; }
</style>
</head>
<body>
<div id="stage" data-composition-id="${id}" data-start="0" data-duration="${total}" data-fps="30" data-width="${W}" data-height="${H}">
${clips.join("\n")}
</div>
<script src="vendor/gsap.min.js"></script>
<script>
window.__timelines = window.__timelines || {};
const tl = gsap.timeline({ paused: true });
window.__timelines["${id}"] = tl;
</script>
</body>
</html>
`;
}

/** The sample's length: a real 3-second moment of lesson 1 (docs/04 §3). */
export const SAMPLE_SEC = 3;

/**
 * The sample's page: the course background, the master's sample scene, the logo overlay, and lesson 1's narration
 * from `start` for 3 seconds, rendered alone like a lesson. Tracks 1–4: lessons use 10 and up.
 */
export function samplePage(lesson: CourseLesson, start: number, aspect?: Course["picks"]["aspect"]): string {
  const { width: W, height: H } = aspectSize(aspect);
  if (!lesson.voiceMedia) throw new AssembleError(`${lesson.code} has no narration in SYRA Studio yet.`);
  const D = SAMPLE_SEC;
  const comp = (cid: string, src: string, track: number, z: number) =>
    `  <div class="clip" id="sample-${cid}" data-composition-src="${src}" data-composition-id="${cid}" data-start="0" data-duration="${D}" data-playback-start="0" data-track-index="${track}" data-width="${W}" data-height="${H}" style="position: absolute; left: 0px; top: 0px; width: ${W}px; height: ${H}px; z-index: ${z}"></div>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(`Sample · ${lesson.code} ${lesson.title}`)}</title>
<style>
html, body { margin: 0; background: #000; }
#stage { position: relative; width: ${W}px; height: ${H}px; overflow: hidden; background: #000; }
</style>
</head>
<body>
<div id="stage" data-composition-id="sample" data-start="0" data-duration="${D}" data-fps="30" data-width="${W}" data-height="${H}">
${comp("frame-background", "compositions/frame-background.html", 1, 1)}
${comp("sample-scene", "compositions/sample-scene.html", 2, 2)}
${comp("frame-overlay", "compositions/frame-overlay.html", 3, 9)}
  <audio class="clip" id="sample-voice" src="${lesson.voiceMedia}" data-start="0" data-duration="${D}" data-media-start="${Math.round(start * 1000) / 1000}" data-track-index="4" data-volume="1"></audio>
</div>
<script src="vendor/gsap.min.js"></script>
<script>
window.__timelines = window.__timelines || {};
const tl = gsap.timeline({ paused: true });
window.__timelines["sample"] = tl;
</script>
</body>
</html>
`;
}

/** A file name safe on Windows, keeping Arabic and spaces. */
export function safeFileName(s: string): string {
  return s.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "").slice(0, 120) || "lesson";
}
