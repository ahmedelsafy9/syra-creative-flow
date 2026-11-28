// Courses on disk (docs/03-bulk-production.md §3.2), beside the productions:
//   <coursesFolder>\<course-id>\course.json    the course as it is now (rewritten atomically on every change)
//                               events.jsonl    what happened, append-only (for the record and for support)
//                               scripts\L01.txt the lesson texts, extracted once from the team's files
//                               overview.txt    the course overview, when there is one
//   <coursesFolder>\batches.json                 the batches (courses started together)
// Changes to one course are serialised; listeners hear every change (the app's live list).

import { appendFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Batch, Course, CourseSummary } from "@syra-flow/shared";
import { writeJsonAtomic } from "../store/atomic.ts";

type Listener = (c: Course) => void;

interface Entry {
  course: Course;
  queue: Promise<unknown>;
}

export class CourseStore {
  private readonly courses = new Map<string, Entry>();
  private batches: Batch[] = [];
  private readonly listeners = new Set<Listener>();

  constructor(private readonly root: () => string) {}

  dir(id: string): string {
    return join(this.root(), id);
  }

  async loadAll(): Promise<void> {
    this.courses.clear();
    await mkdir(this.root(), { recursive: true });
    for (const d of await readdir(this.root(), { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      try {
        const course = JSON.parse(await readFile(join(this.dir(d.name), "course.json"), "utf8")) as Course;
        this.courses.set(course.id, { course, queue: Promise.resolve() });
      } catch {
        /* not a course folder */
      }
    }
    try {
      this.batches = JSON.parse(await readFile(join(this.root(), "batches.json"), "utf8")) as Batch[];
    } catch {
      this.batches = [];
    }
  }

  get(id: string): Course | undefined {
    return this.courses.get(id)?.course;
  }

  all(): Course[] {
    return [...this.courses.values()].map((e) => e.course).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.title.localeCompare(b.title));
  }

  /** What happened to a course, oldest first (its events.jsonl; a damaged line is skipped). */
  async events(id: string): Promise<{ at: string; type: string; data?: any }[]> {
    const text = await readFile(join(this.dir(id), "events.jsonl"), "utf8").catch(() => "");
    const out: { at: string; type: string; data?: any }[] = [];
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        out.push(JSON.parse(line));
      } catch {
        /* a line cut short by a crash */
      }
    }
    return out;
  }

  batch(id: string): Batch | undefined {
    return this.batches.find((b) => b.id === id);
  }

  allBatches(): Batch[] {
    return [...this.batches].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  summaries(): CourseSummary[] {
    return this.all().map((c) => ({
      id: c.id,
      batchId: c.batchId,
      title: c.title,
      status: c.status,
      language: c.language,
      lessons: c.lessons.map((l) => ({
        n: l.n,
        code: l.code,
        title: l.title,
        state: l.state,
        ...(l.note ? { note: l.note } : {}),
        ...(l.videoFile ? { videoFile: l.videoFile } : {}),
        ...(l.voiceFile && l.voiceSec ? { voiceSec: l.voiceSec } : {}),
        ...(l.voiceRedo ? { voiceRedo: l.voiceRedo } : {}),
        ...(l.voiceFile && c.tasks?.find((t) => t.kind === "voice_join" && t.lesson === l.n)?.doneAt ? { voiceAt: c.tasks.find((t) => t.kind === "voice_join" && t.lesson === l.n)!.doneAt } : {}),
      })),
      picks: c.picks,
      ...(c.look ? { look: c.look } : {}),
      ...(c.voice ? { voice: c.voice } : {}),
      ...(c.tasks ? { progress: { done: c.tasks.filter((t) => t.status === "done").length, total: c.tasks.length } } : {}),
      updatedAt: c.updatedAt,
    }));
  }

  /** Writes a new course: its folder, its lesson texts and overview, course.json, the first log line. */
  async create(course: Course, texts: { lessons: string[]; overview?: string }): Promise<Course> {
    if (this.courses.has(course.id)) throw new Error(`course ${course.id} exists`);
    const dir = this.dir(course.id);
    await mkdir(join(dir, "scripts"), { recursive: true });
    for (const [i, l] of course.lessons.entries()) await writeFile(join(dir, l.scriptFile), texts.lessons[i] ?? "", "utf8");
    if (course.overview && texts.overview !== undefined) await writeFile(join(dir, course.overview.textFile), texts.overview, "utf8");
    this.courses.set(course.id, { course, queue: Promise.resolve() });
    await this.save(course, "course.created", { lessons: course.lessons.length, folder: course.folder });
    return course;
  }

  /** Changes a course: `change` gets the current course and returns the next; saved and announced. */
  update(id: string, type: string, change: (c: Course) => Course, data?: unknown): Promise<Course> {
    const entry = this.courses.get(id);
    if (!entry) return Promise.reject(new Error(`no course ${id}`));
    const run = entry.queue.then(async () => {
      const next = { ...change(entry.course), updatedAt: new Date().toISOString() };
      entry.course = next;
      await this.save(next, type, data);
      return next;
    });
    entry.queue = run.catch(() => undefined);
    return run;
  }

  async addBatch(batch: Batch): Promise<void> {
    this.batches.push(batch);
    await writeJsonAtomic(join(this.root(), "batches.json"), this.batches);
  }

  /** A lesson's text, as extracted when the course was made. */
  lessonText(id: string, n: number): Promise<string> {
    const c = this.get(id);
    const l = c?.lessons.find((x) => x.n === n);
    if (!c || !l) return Promise.reject(new Error(`no lesson ${n} in course ${id}`));
    return readFile(join(this.dir(id), l.scriptFile), "utf8");
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private async save(course: Course, type: string, data?: unknown): Promise<void> {
    const dir = this.dir(course.id);
    await writeJsonAtomic(join(dir, "course.json"), course);
    await appendFile(join(dir, "events.jsonl"), JSON.stringify({ at: new Date().toISOString(), type, ...(data === undefined ? {} : { data }) }) + "\n");
    for (const l of this.listeners) {
      try {
        l(course);
      } catch (e) {
        console.error("[courses] listener failed", e);
      }
    }
  }
}
