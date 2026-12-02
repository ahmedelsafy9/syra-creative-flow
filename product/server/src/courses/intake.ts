// Reading the team's course folders (docs/03-bulk-production.md §3.1). Only reads: the team's files are never moved,
// renamed or changed. A folder with scripts in it is a course; a folder whose subfolders hold scripts is several.

import { readdir, readFile, stat } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import type { CourseLanguage, CourseScan, ScannedLesson, VoiceScan } from "@syra-flow/shared";

const SCRIPT_EXT = new Set([".txt", ".md", ".markdown", ".docx"]);
/** The team's own voice-overs: one per lesson, matched to the scripts. */
export const VOICE_EXT = new Set([".wav", ".mp3", ".m4a"]);
/** Files we recognise as scripts but can't read yet: the team is told what to do. */
const UNREAD_EXT = new Map([
  [".pdf", "PDF isn't read yet: save it as .docx or .txt"],
  [".doc", "old Word (.doc) isn't read: save it as .docx"],
  [".rtf", "RTF isn't read: save it as .docx or .txt"],
]);
const OVERVIEW = /overview|outline|syllabus|about|summary|description|course[ _-]?(info|plan|map)|نظرة|وصف|خطة|ملخص|عن الكورس|مقدمة الكورس/i;
/** One production holds at most this much script (http.ts NewProduction). */
const MAX_SCRIPT_CHARS = 60_000;
const MAX_LESSONS = 80;

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export class IntakeError extends Error {}

/**
 * Reads every folder given. A folder that holds scripts itself is one course; one that doesn't, but whose subfolders
 * do, is a parent of several courses.
 */
export async function scanFolders(folders: string[]): Promise<CourseScan[]> {
  const out: CourseScan[] = [];
  const seen = new Set<string>();
  for (const raw of folders) {
    const folder = resolve(raw.trim().replace(/^"(.*)"$/, "$1"));
    if (seen.has(folder.toLowerCase())) continue;
    seen.add(folder.toLowerCase());
    let info;
    try {
      info = await stat(folder);
    } catch {
      out.push(empty(folder, `There is no folder at ${folder}.`));
      continue;
    }
    if (!info.isDirectory()) {
      out.push(empty(folder, `${folder} is a file, not a folder.`));
      continue;
    }
    const entries = await readdir(folder, { withFileTypes: true });
    const hasScripts = entries.some((e) => e.isFile() && isScriptLike(e.name));
    if (hasScripts) {
      out.push(await scanCourse(folder));
      continue;
    }
    const subs = entries.filter((e) => e.isDirectory() && !e.name.startsWith(".") && !e.name.startsWith("_")).sort((a, b) => collator.compare(a.name, b.name));
    const courses: CourseScan[] = [];
    for (const d of subs) {
      const sub = join(folder, d.name);
      const subEntries = await readdir(sub, { withFileTypes: true });
      if (subEntries.some((e) => e.isFile() && isScriptLike(e.name))) courses.push(await scanCourse(sub));
    }
    if (courses.length) {
      for (const c of courses) if (!seen.has(c.folder.toLowerCase())) (seen.add(c.folder.toLowerCase()), out.push(c));
    } else out.push(empty(folder, `No scripts in ${basename(folder)} or its subfolders (.txt, .md or .docx).`));
  }
  return out;
}

/** Measures an audio file's length in seconds (the app passes Studio's ffprobe; absent: lengths are left out). */
export type Probe = (file: string) => Promise<number>;

/**
 * Voice-over courses (owner, 2026-12-02: "providing VOs, no need for the scripts"). A folder of audio files is one
 * course, each file one lesson; a folder whose subfolders hold audio files is several courses.
 */
export async function scanVoiceFolders(folders: string[], probe?: Probe): Promise<CourseScan[]> {
  const out: CourseScan[] = [];
  const seen = new Set<string>();
  const hasVoices = async (dir: string) => (await readdir(dir, { withFileTypes: true })).some((e) => e.isFile() && isVoice(e.name));
  for (const raw of folders) {
    const folder = resolve(raw.trim().replace(/^"(.*)"$/, "$1"));
    if (seen.has(folder.toLowerCase())) continue;
    seen.add(folder.toLowerCase());
    const info = await stat(folder).catch(() => null);
    if (!info) {
      out.push(empty(folder, `There is no folder at ${folder}.`, "voiceovers"));
      continue;
    }
    if (!info.isDirectory()) {
      out.push(empty(folder, `${folder} is a file, not a folder.`, "voiceovers"));
      continue;
    }
    if (await hasVoices(folder)) {
      out.push(await scanVoiceCourse(folder, probe));
      continue;
    }
    const subs = (await readdir(folder, { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith(".") && !e.name.startsWith("_")).sort((a, b) => collator.compare(a.name, b.name));
    const courses: CourseScan[] = [];
    for (const d of subs) if (await hasVoices(join(folder, d.name))) courses.push(await scanVoiceCourse(join(folder, d.name), probe));
    if (courses.length) {
      for (const c of courses) if (!seen.has(c.folder.toLowerCase())) (seen.add(c.folder.toLowerCase()), out.push(c));
    } else out.push(empty(folder, `No voice-overs in ${basename(folder)} or its subfolders (.wav, .mp3 or .m4a).`, "voiceovers"));
  }
  return out;
}

/** One voice-over course: its audio files in lesson order (by number, then name), titled from their file names. */
export async function scanVoiceCourse(folder: string, probe?: Probe): Promise<CourseScan> {
  const entries = (await readdir(folder, { withFileTypes: true })).filter((e) => e.isFile());
  const warnings: string[] = [];
  const names = entries.map((e) => e.name).filter(isVoice).sort((a, b) => collator.compare(normalizeDigits(a), normalizeDigits(b)));
  // A course overview may sit beside the voice-overs: the course plan reads it. Scripts are not needed and not used.
  let overview: CourseScan["overview"];
  const docs = entries.map((e) => e.name).filter((n) => isScriptLike(n) && !UNREAD_EXT.has(extname(n).toLowerCase()));
  const ov = docs.find((n) => OVERVIEW.test(stem(n)));
  if (ov) overview = { file: join(folder, ov), words: countWords(await readScript(join(folder, ov)).catch(() => "")) };
  const left = entries.length - names.length - (ov ? 1 : 0);
  if (left > 0) warnings.push(`${left} other file${left === 1 ? "" : "s"} in the folder ${left === 1 ? "was" : "were"} left out (only voice-overs${ov ? " and the overview" : ""} are used; no scripts are needed).`);
  const lessons: ScannedLesson[] = [];
  for (const name of names.slice(0, MAX_LESSONS)) {
    const file = join(folder, name);
    const n = lessons.length + 1;
    const title = cleanTitle(stem(name));
    const durationSec = probe ? await probe(file).catch(() => undefined) : undefined;
    const lw: string[] = [];
    if (durationSec !== undefined && durationSec < 3) lw.push("This voice-over is almost empty.");
    lessons.push({
      n,
      code: `L${String(n).padStart(2, "0")}`,
      title: title && !/^(vo|voiceover|voice over|audio|narration|final|take)$/i.test(title) ? title.slice(0, 100) : `Lesson ${n}`,
      file,
      words: 0,
      characters: 0,
      // The real language comes from the transcription; the file name is a first guess.
      language: detectLanguage(title),
      warnings: lw,
      voiceFile: file,
      ...(durationSec !== undefined ? { durationSec: Math.round(durationSec * 10) / 10 } : {}),
    });
  }
  if (names.length > MAX_LESSONS) warnings.push(`Only the first ${MAX_LESSONS} voice-overs are used.`);
  return { folder, source: "voiceovers", title: cleanTitle(basename(folder)) || "Course", language: courseLanguage(lessons), lessons, overview, errors: lessons.length ? [] : ["No voice-overs in this folder (.wav, .mp3 or .m4a)."], warnings };
}

function isScriptLike(name: string): boolean {
  const ext = extname(name).toLowerCase();
  return !name.startsWith("~$") && !name.startsWith(".") && (SCRIPT_EXT.has(ext) || UNREAD_EXT.has(ext));
}

function empty(folder: string, error: string, source?: CourseScan["source"]): CourseScan {
  return { folder, ...(source ? { source } : {}), title: cleanTitle(basename(folder)) || "Course", language: "en", lessons: [], errors: [error], warnings: [] };
}

/** One course folder: its scripts in lesson order, its overview, its language. */
export async function scanCourse(folder: string): Promise<CourseScan> {
  const entries = (await readdir(folder, { withFileTypes: true })).filter((e) => e.isFile());
  const errors: string[] = [];
  const warnings: string[] = [];
  const files = entries.map((e) => e.name).filter(isScriptLike).sort((a, b) => collator.compare(normalizeDigits(a), normalizeDigits(b)));
  const voiceNames = entries.map((e) => e.name).filter(isVoice);
  const other = entries.filter((e) => !isScriptLike(e.name) && !isVoice(e.name) && !e.name.startsWith(".") && !e.name.startsWith("~$")).length;
  if (other) warnings.push(`${other} other file${other === 1 ? "" : "s"} in the folder ${other === 1 ? "was" : "were"} left out (only scripts are used).`);

  let overview: CourseScan["overview"];
  const lessonFiles: string[] = [];
  for (const name of files) {
    const ext = extname(name).toLowerCase();
    if (UNREAD_EXT.has(ext)) {
      warnings.push(`${name}: ${UNREAD_EXT.get(ext)}.`);
      continue;
    }
    if (!overview && OVERVIEW.test(stem(name))) {
      const text = await readScript(join(folder, name)).catch(() => "");
      overview = { file: join(folder, name), words: countWords(text) };
      continue;
    }
    lessonFiles.push(name);
  }

  const lessons: ScannedLesson[] = [];
  for (const name of lessonFiles.slice(0, MAX_LESSONS)) {
    const file = join(folder, name);
    const lw: string[] = [];
    let text = "";
    try {
      text = await readScript(file);
    } catch (e) {
      warnings.push(`${name} couldn't be read: ${(e as Error).message}`);
      continue;
    }
    const words = countWords(text);
    if (words < 20) lw.push("This script is almost empty.");
    if (text.length > MAX_SCRIPT_CHARS) lw.push(`This script is longer than one video takes (${MAX_SCRIPT_CHARS.toLocaleString("en")} characters).`);
    const n = lessons.length + 1;
    lessons.push({
      n,
      code: `L${String(n).padStart(2, "0")}`,
      title: lessonTitle(name, text, n),
      file,
      words,
      characters: text.length,
      language: detectLanguage(text),
      warnings: lw,
    });
  }
  if (lessonFiles.length > MAX_LESSONS) warnings.push(`Only the first ${MAX_LESSONS} scripts are used.`);
  if (!lessons.length) errors.push("No lesson scripts could be read in this folder.");

  // A lesson far longer than the others is often two lessons in one file, or the overview.
  const sorted = lessons.map((l) => l.words).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  for (const l of lessons) if (lessons.length >= 3 && median > 0 && l.words > median * 3) l.warnings.push("Much longer than the other lessons: is it two lessons, or the overview?");

  // Voice-overs beside the scripts are matched to the lessons by themselves.
  if (voiceNames.length && lessons.length) {
    const v = pairVoices(folder, voiceNames, lessons);
    for (const l of lessons) if (v.pairs[l.file]) l.voiceFile = v.pairs[l.file];
    const found = Object.keys(v.pairs).length;
    if (found) warnings.push(`${found} of ${lessons.length} lessons have a voice-over in this folder${v.unmatched.length ? `; ${v.unmatched.length} audio file${v.unmatched.length === 1 ? "" : "s"} matched no lesson (${v.unmatched.slice(0, 3).join(", ")})` : ""}.`);
    else warnings.push(`${v.unmatched.length} audio file${v.unmatched.length === 1 ? "" : "s"} not used: no lesson matches ${v.unmatched.length === 1 ? "its" : "their"} name (${v.unmatched.slice(0, 3).join(", ")}).`);
  }

  return { folder, title: cleanTitle(basename(folder)) || "Course", language: courseLanguage(lessons), lessons, overview, errors, warnings };
}

function isVoice(name: string): boolean {
  return !name.startsWith(".") && VOICE_EXT.has(extname(name).toLowerCase());
}

/** A file name's lesson number ("Lesson 03", "L3", "03 - …", "1.2", Arabic digits): "3", "1.2"; none: "". */
function lessonKey(name: string): string {
  const m = normalizeDigits(stem(name)).match(/(\d+(?:[.\-_]\d+)*)/);
  return m ? m[1]!.split(/[.\-_]/).map((x) => String(Number(x))).join(".") : "";
}

/** Lowercase letters and digits only: to match a voice-over to a lesson by its title. */
function plain(s: string): string {
  return cleanTitle(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/** Matches voice-over files to lessons: by lesson number, then by title, then (same count, no numbers) by order. */
function pairVoices(folder: string, voiceNames: string[], lessons: { file: string; title: string }[]): Omit<VoiceScan, "errors"> {
  const names = [...voiceNames].sort((a, b) => collator.compare(normalizeDigits(a), normalizeDigits(b)));
  const pairs: Record<string, string> = {};
  const used = new Set<string>();
  const take = (lessonFile: string, name: string) => {
    pairs[lessonFile] = join(folder, name);
    used.add(name);
  };
  // 1. The same lesson number, when it is unambiguous on both sides.
  const byKey = new Map<string, string[]>();
  for (const n of names) {
    const k = lessonKey(n);
    if (k) byKey.set(k, [...(byKey.get(k) ?? []), n]);
  }
  const lessonKeys = lessons.map((l) => lessonKey(basename(l.file)));
  for (const [i, l] of lessons.entries()) {
    const k = lessonKeys[i]!;
    const hits = k ? byKey.get(k) : undefined;
    if (hits?.length === 1 && lessonKeys.filter((x) => x === k).length === 1) take(l.file, hits[0]!);
  }
  // 2. The same title.
  for (const l of lessons) {
    if (pairs[l.file]) continue;
    const want = plain(l.title);
    const hit = want && names.find((n) => !used.has(n) && plain(stem(n)) === want);
    if (hit) take(l.file, hit);
  }
  // 3. Nothing matched at all, and as many voice-overs as lessons: in order.
  if (!used.size && names.length === lessons.length) for (const [i, l] of lessons.entries()) take(l.file, names[i]!);
  return { folder, pairs, unmatched: names.filter((n) => !used.has(n)), missing: lessons.filter((l) => !pairs[l.file]).map((l) => l.file) };
}

/** A folder of voice-overs (the team's own), matched to a course's lessons. Only reads. */
export async function scanVoices(raw: string, lessons: { file: string; title: string }[]): Promise<VoiceScan> {
  const folder = resolve(raw.trim().replace(/^"(.*)"$/, "$1"));
  const base: VoiceScan = { folder, pairs: {}, unmatched: [], missing: lessons.map((l) => l.file), errors: [] };
  const info = await stat(folder).catch(() => null);
  if (!info?.isDirectory()) return { ...base, errors: [`There is no folder at ${folder}.`] };
  const names = (await readdir(folder, { withFileTypes: true })).filter((e) => e.isFile() && isVoice(e.name)).map((e) => e.name);
  if (!names.length) return { ...base, errors: [`No voice-overs in ${basename(folder)} (.wav, .mp3 or .m4a).`] };
  return { ...pairVoices(folder, names, lessons), errors: [] };
}

/** A script's plain text: .txt / .md (UTF-8, UTF-16 or Windows Arabic), .docx (its paragraphs). */
export async function readScript(file: string): Promise<string> {
  const ext = extname(file).toLowerCase();
  const data = await readFile(file);
  if (ext === ".docx") return docxText(data);
  if (SCRIPT_EXT.has(ext)) return decodeText(data).replace(/\r\n?/g, "\n").trim();
  throw new IntakeError(`${ext || "this kind of"} file isn't read`);
}

export function decodeText(data: Uint8Array): string {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder("utf-16le").decode(data.subarray(2));
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder("utf-16be").decode(data.subarray(2));
  const utf8 = new TextDecoder("utf-8").decode(data).replace(/^﻿/, "");
  // Not UTF-8 (replacement characters): an Arabic Windows file is the usual case.
  if ((utf8.match(/�/g)?.length ?? 0) > 2) {
    try {
      return new TextDecoder("windows-1256").decode(data);
    } catch {
      /* keep UTF-8 */
    }
  }
  return utf8;
}

/** The text of a .docx: each paragraph on its own line, tabs and line breaks kept. */
export function docxText(data: Uint8Array): string {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data, { filter: (f) => f.name === "word/document.xml" });
  } catch {
    throw new IntakeError("it isn't a readable Word file");
  }
  const xml = files["word/document.xml"];
  if (!xml) throw new IntakeError("it has no document text");
  const paragraphs = strFromU8(xml)
    .split(/<\/w:p>/)
    .map((p) => {
      let line = "";
      for (const m of p.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:(?:br|cr)\/>/g)) {
        line += m[1] !== undefined ? decodeXml(m[1]) : m[0].startsWith("<w:tab") ? "\t" : "\n";
      }
      return line.replace(/[  ]+$/g, "");
    });
  return paragraphs.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&");
}

/** Arabic-Indic and Persian digits → 0–9, so "الدرس ٣" sorts with "Lesson 3". */
export function normalizeDigits(s: string): string {
  return s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function stem(name: string): string {
  return basename(name, extname(name));
}

/** "03 - Projection_without shouting" → "Projection without shouting"; "L03" alone → "". */
export function cleanTitle(s: string): string {
  return normalizeDigits(s)
    .replace(/[_]+/g, " ")
    .replace(/^\s*(lesson|lecture|video|episode|part|module|unit|درس|الدرس|محاضرة|فيديو|الحلقة|حلقة|الجزء|جزء)?\s*[lv]?\s*\d+([.\-_]\d+)*\s*[-–—:.)\]]?\s*/i, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function lessonTitle(fileName: string, text: string, n: number): string {
  const fromName = cleanTitle(stem(fileName));
  if (fromName && !/^(script|lesson|vo|voiceover|draft|final)$/i.test(fromName)) return fromName.slice(0, 100);
  const first = text.split("\n").map((l) => l.replace(/^#+\s*/, "").trim()).find(Boolean) ?? "";
  if (first && first.length <= 90) return first;
  return `Lesson ${n}`;
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

export function detectLanguage(text: string): CourseLanguage {
  const ar = text.match(/[؀-ۿ]/g)?.length ?? 0;
  const latin = text.match(/[A-Za-z]/g)?.length ?? 0;
  const total = ar + latin;
  if (!total) return "en";
  const share = ar / total;
  return share > 0.85 ? "ar" : share < 0.15 ? "en" : "mixed";
}

export function courseLanguage(lessons: { language: CourseLanguage }[]): CourseLanguage {
  const set = new Set(lessons.map((l) => l.language));
  if (set.size === 1) return [...set][0]!;
  return set.has("ar") || set.has("mixed") ? "mixed" : "en";
}
