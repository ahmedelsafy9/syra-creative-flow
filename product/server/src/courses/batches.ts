// Making a batch from the New batch screen (docs/03-bulk-production.md §3.1–3.2): every course folder is read again
// on the server (paths from the app are never trusted as they are), the confirmed lesson order is applied, the picks
// are checked (the theme's colour codes), and each course gets its folder under C:\SYRA\Courses.

import { copyFile, mkdir, stat } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { z } from "zod";
import { normalizeHex, type Batch, type Course, type CourseLesson, type CoursePicks, type NewBatchRequest } from "@syra-flow/shared";
import { safeFileName } from "./assemble.ts";
import { readScript, scanCourse, scanVoiceCourse, VOICE_EXT } from "./intake.ts";
import type { CourseStore } from "./store.ts";

export class BatchError extends Error {}

const Hex = z.string().refine((v) => !!normalizeHex(v), "Use a colour code like #F0468E.").transform((v) => normalizeHex(v)!);

/** The start screen's choices (look, voice, format, skills, direction), plus the course theme. */
export const PicksSchema = z.object({
  lookId: z.string().trim().min(1).max(120).default("auto"),
  lookName: z.string().max(120).optional(),
  voice: z.enum(["auto", "fish", "ai-studio", "own"]).default("auto"),
  aspect: z.enum(["16:9", "9:16", "1:1"]).default("16:9"),
  theme: z.object({ primary: Hex, secondary: Hex, name: z.string().max(60).optional() }),
  directionPrompt: z.string().trim().max(4000).optional(),
  skills: z.array(z.string().max(64)).max(60).optional(),
  listenFirst: z.boolean().optional(),
  saveFolder: z.string().trim().max(1000).optional(),
  realScenes: z.object({ budget: z.number().int().min(1, "Give the realistic scenes a credit budget.").max(20000) }).optional(),
});

export const NewBatchSchema = z.object({
  title: z.string().trim().max(100).optional(),
  courses: z
    .array(
      z.object({
        folder: z.string().trim().min(1).max(1000),
        title: z.string().trim().min(1, "Give every course a title.").max(120),
        lessonFiles: z.array(z.string().max(1000)).min(1, "A course needs at least one lesson.").max(80),
        source: z.enum(["scripts", "voiceovers"]).optional(),
        voiceFiles: z.record(z.string().max(1000), z.string().max(1000)).optional(),
        picks: PicksSchema.optional(),
      }),
    )
    .min(1, "Add at least one course folder.")
    .max(20),
  picks: PicksSchema.optional(),
});

export interface BatchDeps {
  courses: CourseStore;
  now?: () => Date;
}

/** Creates the batch and its courses; returns the batch. Nothing is spent and nothing runs yet. */
export async function createBatch(deps: BatchDeps, body: unknown): Promise<Batch> {
  const req = NewBatchSchema.parse(body) as NewBatchRequest;
  const now = (deps.now ?? (() => new Date()))();
  const stamp = now.toISOString().slice(0, 10).replace(/-/g, "");
  const batchId = `${stamp}-batch-${rand()}`;

  // Check everything before writing anything, so a bad course doesn't leave half a batch.
  const planned: { course: Course; texts: { lessons: string[]; overview?: string } }[] = [];
  for (const c of req.courses) {
    const picks = c.picks ?? req.picks;
    if (!picks) throw new BatchError(`Choose the look, voice and theme for "${c.title}".`);
    // The folder voices and videos are saved to: made now, so a folder that can't be written to is said at the start,
    // not found out overnight.
    if (picks.saveFolder) {
      try {
        await mkdir(join(picks.saveFolder, safeFileName(c.title)), { recursive: true });
      } catch (e) {
        throw new BatchError(`${c.title}: voices and videos can't be saved to ${picks.saveFolder} (${(e as NodeJS.ErrnoException).code ?? (e as Error).message}).`);
      }
    }
    // A voice-over course (no scripts): every lesson is one of the team's audio files, its text comes from transcription.
    if (c.source === "voiceovers") {
      planned.push(await voiceOverCourse(c, picks, batchId, stamp, now));
      continue;
    }
    const scan = await scanCourse(c.folder);
    if (scan.errors.length) throw new BatchError(`${c.title}: ${scan.errors[0]}`);
    const byFile = new Map(scan.lessons.map((l) => [l.file.toLowerCase(), l]));
    const lessons: CourseLesson[] = [];
    const texts: string[] = [];
    for (const file of c.lessonFiles) {
      const l = byFile.get(file.toLowerCase());
      if (!l) throw new BatchError(`${c.title}: ${basename(file)} isn't a lesson script in ${c.folder}.`);
      if (lessons.some((x) => x.sourceFile.toLowerCase() === l.file.toLowerCase())) throw new BatchError(`${c.title}: ${basename(file)} is listed twice.`);
      const n = lessons.length + 1;
      const code = `L${String(n).padStart(2, "0")}`;
      texts.push(await readScript(l.file));
      // The team's own voice-over: checked now, so a missing one is said before anything starts.
      let ownVoice: string | undefined;
      if (picks.voice === "own") {
        const given = Object.entries(c.voiceFiles ?? {}).find(([k]) => k.toLowerCase() === l.file.toLowerCase())?.[1];
        if (!given) throw new BatchError(`${c.title}: "${l.title}" has no voice-over. Add it to the voice-over folder, or leave the lesson out.`);
        const st = await stat(given).catch(() => null);
        if (!st?.isFile() || !VOICE_EXT.has(extname(given).toLowerCase())) throw new BatchError(`${c.title}: the voice-over for "${l.title}" isn't a .wav, .mp3 or .m4a file at ${given}.`);
        ownVoice = given;
      }
      lessons.push({ n, code, title: l.title, scriptFile: `scripts/${code}.txt`, sourceFile: l.file, words: l.words, language: l.language, state: "waiting", ...(ownVoice ? { ownVoice, voiceParts: [`lessons/${code}/own-voice${extname(ownVoice).toLowerCase()}`] } : {}) });
    }
    const overviewText = scan.overview ? await readScript(scan.overview.file).catch(() => undefined) : undefined;
    const id = `${stamp}-${slug(c.title)}-${rand()}`;
    const full: CoursePicks = picks;
    planned.push({
      course: {
        id,
        batchId,
        title: c.title,
        folder: scan.folder,
        language: scan.language,
        ...(scan.overview && overviewText !== undefined ? { overview: { file: scan.overview.file, words: scan.overview.words, textFile: "overview.txt" } } : {}),
        lessons,
        picks: full,
        ...(full.voice === "own" ? { voice: { provider: "own" as const, voice: "own", name: "Your own voice-overs", style: "" } } : {}),
        status: "queued",
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
      texts: { lessons: texts, overview: overviewText },
    });
  }

  for (const p of planned) {
    // The team's voice-overs are copied in before the course exists, so its first step finds them.
    for (const l of p.course.lessons) {
      if (!l.ownVoice || !l.voiceParts?.[0]) continue;
      const to = join(deps.courses.dir(p.course.id), l.voiceParts[0]);
      await mkdir(join(to, ".."), { recursive: true });
      await copyFile(l.ownVoice, to);
    }
    await deps.courses.create(p.course, p.texts);
  }
  const batch: Batch = {
    id: batchId,
    title: req.title?.trim() || (planned.length === 1 ? planned[0]!.course.title : `${planned.length} courses · ${now.toISOString().slice(0, 10)}`),
    courseIds: planned.map((p) => p.course.id),
    createdAt: now.toISOString(),
  };
  await deps.courses.addBatch(batch);
  return batch;
}

/**
 * A course made from the team's voice-overs only (owner, 2026-12-02). Each confirmed audio file is a lesson, used as it
 * is (copied in, never changed); nothing is recorded and nothing waits to be listened to. Its script starts empty and is
 * written from the lesson's transcription, before the course is planned.
 */
async function voiceOverCourse(c: NewBatchRequest["courses"][number], picks: CoursePicks, batchId: string, stamp: string, now: Date): Promise<{ course: Course; texts: { lessons: string[]; overview?: string } }> {
  const scan = await scanVoiceCourse(c.folder);
  if (scan.errors.length) throw new BatchError(`${c.title}: ${scan.errors[0]}`);
  const byFile = new Map(scan.lessons.map((l) => [l.file.toLowerCase(), l]));
  const lessons: CourseLesson[] = [];
  for (const file of c.lessonFiles) {
    const l = byFile.get(file.toLowerCase());
    if (!l) throw new BatchError(`${c.title}: ${basename(file)} isn't a voice-over in ${c.folder}.`);
    if (lessons.some((x) => x.sourceFile.toLowerCase() === l.file.toLowerCase())) throw new BatchError(`${c.title}: ${basename(file)} is listed twice.`);
    const n = lessons.length + 1;
    const code = `L${String(n).padStart(2, "0")}`;
    lessons.push({ n, code, title: l.title, scriptFile: `scripts/${code}.txt`, sourceFile: l.file, ownVoice: l.file, voiceParts: [`lessons/${code}/own-voice${extname(l.file).toLowerCase()}`], words: 0, language: l.language, state: "waiting" });
  }
  const overviewText = scan.overview ? await readScript(scan.overview.file).catch(() => undefined) : undefined;
  // The voice is the team's own; there is nothing to listen to before it goes into SYRA Studio.
  const full: CoursePicks = { ...picks, voice: "own", listenFirst: false };
  return {
    course: {
      id: `${stamp}-${slug(c.title)}-${rand()}`,
      batchId,
      title: c.title,
      folder: scan.folder,
      source: "voiceovers",
      language: scan.language,
      ...(scan.overview && overviewText !== undefined ? { overview: { file: scan.overview.file, words: scan.overview.words, textFile: "overview.txt" } } : {}),
      lessons,
      picks: full,
      voice: { provider: "own", voice: "own", name: "Your own voice-overs", style: "" },
      status: "queued",
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    },
    texts: { lessons: lessons.map(() => ""), overview: overviewText },
  };
}

function rand(): string {
  return Math.random().toString(36).slice(2, 6);
}

function slug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "course";
}
