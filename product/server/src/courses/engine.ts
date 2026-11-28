// The bulk production engine (docs/03-bulk-production.md §3.3–3.6). Every running course's work is one list of tasks:
// Claude's creative ones, handed to workers by lease (flow_work), and the server's own mechanical ones, run here.
// Courses start as soon as they are queued. Nothing here asks the team anything: a task that fails twice stops its
// lesson ("needs you") while every other lesson goes on.

import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type { Course, CourseLesson, CourseTask, CourseTaskKind, LessonState, SavedVoice, TaskKind } from "@syra-flow/shared";
import type { Paths } from "../config/paths.ts";
import type { Settings } from "../config/settings.ts";
import type { SkillCatalog } from "../skills/catalog.ts";
import { StudioError, type StudioClient, type StudioResult } from "../studio/client.ts";
import type { StudioWriter } from "../studio/writer.ts";
import { fillFrame, lessonFields, lessonPage, lessonTimes, safeFileName } from "./assemble.ts";
import { courseCard, FrameOutput, PlanOutput, ReviewOutput, SceneOutput, sceneId, ScenesOutput, VoiceOutput, type CardSkill } from "./cards.ts";
import type { CourseStore } from "./store.ts";

/** A refusal the worker should read and act on (shown to Claude as is). */
export class WorkError extends Error {}

export interface EngineDeps {
  courses: CourseStore;
  studio: StudioClient;
  writer: StudioWriter;
  skills: SkillCatalog;
  settings: () => Settings;
  paths: Paths;
  /** Joins voice parts into one WAV; returns its seconds. */
  joinVoice: (parts: string[], out: string) => Promise<number>;
  /** A media file's seconds. */
  probe: (file: string) => Promise<number>;
  /** Downloads an https file to `stem` + its extension; returns the extension. */
  download: (url: string, stem: string) => Promise<string>;
  /** The SYRA mark shown on every lesson. */
  logoFile: string;
}

export interface Image {
  data: string;
  mimeType: string;
}

export type WorkResult =
  | { kind: "card"; taskId: string; lease: string; card: string; images: Image[] }
  | { kind: "idle"; message: string; running: number };

const LEASE_MS = 20 * 60_000;
const SERVER_RETRIES = 2;
const CLAUDE_RETRIES = 3;
const TICK_MS = 3_000;

const RANK: Partial<Record<CourseTaskKind, number>> = { course_plan: 0, course_frame: 1, lesson_voice: 2, lesson_review: 3, scene_build: 4, lesson_scenes: 5 };
const SKILL_KIND: Partial<Record<CourseTaskKind, TaskKind>> = { course_plan: "analyze_script", course_frame: "creative_direction", lesson_scenes: "plan_scenes", scene_build: "build_scene", lesson_review: "review" };

const code = (n: number) => `L${String(n).padStart(2, "0")}`;

export class CourseEngine {
  private timer: NodeJS.Timeout | null = null;
  /** Server tasks running in this process. */
  private readonly running = new Set<string>();
  /** Only one transcription and one render at a time for the whole PC (Studio's GPU and render queue). */
  private busy = { transcribe: false, render: false };
  /** The task each worker did last: it gets the same lesson next (it already has it in mind). */
  private readonly lastLesson = new Map<string, string>();
  private readonly waiters = new Set<() => void>();
  /** Studio isn't answering: server tasks wait for it. */
  studioMissing = false;

  constructor(private readonly d: EngineDeps) {}

  // ---------------------------------------------------------------- lifecycle

  async start(): Promise<void> {
    for (const c of this.d.courses.all()) {
      if (c.status === "done" || c.status === "failed") continue;
      // Work in flight when the server stopped starts again.
      await this.mutate(c.id, "engine.resumed", (x) => {
        for (const t of x.tasks ?? []) if (t.status === "running") t.status = "ready";
      });
    }
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    void this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Something changed: run what became ready, and wake workers waiting for a card. */
  kick(): void {
    void this.tick();
    for (const w of [...this.waiters]) w();
  }

  // ---------------------------------------------------------------- the task list

  private initialTasks(c: Course): CourseTask[] {
    const t = (id: string, kind: CourseTaskKind, by: CourseTask["by"], title: string, deps: string[], extra: Partial<CourseTask> = {}): CourseTask => ({
      id: `${c.id}:${id}`,
      kind,
      by,
      title,
      deps: deps.map((x) => `${c.id}:${x}`),
      status: "waiting",
      attempts: 0,
      ...extra,
    });
    const tasks = [
      t("setup", "studio_setup", "server", "Set up the course in SYRA Studio", []),
      t("plan", "course_plan", "claude", "Plan the course", []),
      t("frame", "course_frame", "claude", "Design the course frame", ["setup", "plan"]),
    ];
    for (const l of c.lessons) {
      const L = code(l.n);
      tasks.push(
        t(`${L}-voice`, "lesson_voice", "claude", `${L}: record the narration`, [], { lesson: l.n }),
        t(`${L}-join`, "voice_join", "server", `${L}: join the narration`, [`${L}-voice`], { lesson: l.n }),
        t(`${L}-transcribe`, "lesson_transcribe", "server", `${L}: time every word`, [`${L}-join`, "setup"], { lesson: l.n }),
        t(`${L}-scenes`, "lesson_scenes", "claude", `${L}: plan the scenes`, [`${L}-transcribe`, "frame"], { lesson: l.n }),
        t(`${L}-assemble`, "lesson_assemble", "server", `${L}: put the lesson together`, [`${L}-scenes`], { lesson: l.n }),
        t(`${L}-review`, "lesson_review", "claude", `${L}: check the lesson`, [`${L}-assemble`], { lesson: l.n }),
        t(`${L}-render`, "lesson_render", "server", `${L}: render the video`, [`${L}-review`], { lesson: l.n }),
      );
    }
    return tasks;
  }

  /** Changes a course and saves it: `fn` edits a copy in place. Readiness, lesson states and status follow. */
  private async mutate(id: string, type: string, fn: (c: Course) => void, data?: unknown): Promise<Course> {
    const next = await this.d.courses.update(
      id,
      type,
      (c) => {
        const x = structuredClone(c);
        fn(x);
        settle(x);
        return x;
      },
      data,
    );
    this.kick();
    return next;
  }

  private course(id: string): Course {
    const c = this.d.courses.get(id);
    if (!c) throw new WorkError(`There is no course ${id}.`);
    return c;
  }

  private find(taskId: string): { course: Course; task: CourseTask } {
    const courseId = taskId.split(":")[0]!;
    const course = this.course(courseId);
    const task = course.tasks?.find((t) => t.id === taskId);
    if (!task) throw new WorkError(`There is no task ${taskId}.`);
    return { course, task };
  }

  private lesson(c: Course, n: number | undefined): CourseLesson {
    const l = c.lessons.find((x) => x.n === n);
    if (!l) throw new WorkError(`Course ${c.title} has no lesson ${n}.`);
    return l;
  }

  // ---------------------------------------------------------------- workers (flow_work)

  /** The next card for a worker, waiting up to `waitSec` for one. */
  async work(worker: string, waitSec = 40): Promise<WorkResult> {
    const end = Date.now() + Math.max(0, Math.min(waitSec, 50)) * 1000;
    for (;;) {
      await this.expireLeases();
      const mine = this.leasedBy(worker);
      if (mine) return this.issue(mine.course, mine.task, worker, mine.task.lease!.token);
      const pick = this.pick(worker);
      if (pick) {
        const token = randomUUID().slice(0, 8);
        const until = new Date(Date.now() + LEASE_MS).toISOString();
        await this.mutate(pick.course.id, "task.leased", (c) => {
          const t = c.tasks!.find((x) => x.id === pick.task.id)!;
          t.status = "leased";
          t.lease = { worker, token, until };
          t.startedAt ??= new Date().toISOString();
        }, { task: pick.task.id, worker });
        const fresh = this.find(pick.task.id);
        return this.issue(fresh.course, fresh.task, worker, token);
      }
      const running = this.d.courses.all().filter((c) => c.status === "running" || c.status === "queued").length;
      if (Date.now() >= end || !running) {
        return {
          kind: "idle",
          running,
          message: running
            ? "Nothing for Claude right now (the server or SYRA Studio is working, or tasks wait on others). Call flow_work again."
            : "No course is running. You can stop.",
        };
      }
      await new Promise<void>((ok) => {
        const w = () => (this.waiters.delete(w), ok());
        this.waiters.add(w);
        setTimeout(w, Math.min(5_000, Math.max(50, end - Date.now())));
      });
    }
  }

  private leasedBy(worker: string): { course: Course; task: CourseTask } | undefined {
    for (const course of this.d.courses.all()) for (const task of course.tasks ?? []) if (task.status === "leased" && task.lease?.worker === worker) return { course, task };
    return undefined;
  }

  private pick(worker: string): { course: Course; task: CourseTask } | undefined {
    const last = this.lastLesson.get(worker);
    const all: { course: Course; task: CourseTask }[] = [];
    for (const course of this.d.courses.all()) {
      if (course.status !== "running") continue;
      for (const task of course.tasks ?? []) if (task.by === "claude" && task.status === "ready") all.push({ course, task });
    }
    const key = (x: { course: Course; task: CourseTask }) => [
      last && `${x.course.id}:${x.task.lesson}` === last ? 0 : 1,
      RANK[x.task.kind] ?? 9,
      x.task.lesson ?? 0,
      x.task.scene ?? 0,
      x.course.createdAt,
    ];
    all.sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return String(ka[i]).localeCompare(String(kb[i]), "en", { numeric: true });
      return 0;
    });
    return all[0];
  }

  private async expireLeases(): Promise<void> {
    const now = Date.now();
    for (const c of this.d.courses.all()) {
      const stale = (c.tasks ?? []).filter((t) => t.status === "leased" && t.lease && Date.parse(t.lease.until) < now);
      if (!stale.length) continue;
      await this.mutate(c.id, "task.lease_expired", (x) => {
        for (const s of stale) {
          const t = x.tasks!.find((y) => y.id === s.id)!;
          t.attempts += 1;
          t.lease = undefined;
          if (t.attempts >= CLAUDE_RETRIES) (t.status = "failed"), (t.error = "No worker finished it in time, three times.");
          else t.status = "ready";
        }
      });
    }
  }

  /** Checks a worker's lease and extends it. */
  private async hold(taskId: string, lease: string): Promise<{ course: Course; task: CourseTask }> {
    const f = this.find(taskId);
    if (f.task.status === "done") throw new WorkError("That task is already done. Call flow_work for the next one.");
    if (f.task.status !== "leased" || f.task.lease?.token !== lease) throw new WorkError("That lease is no longer yours (it expired or the task was given again). Call flow_work for a task.");
    const until = new Date(Date.now() + LEASE_MS).toISOString();
    await this.d.courses.update(f.course.id, "task.held", (c) => {
      const x = structuredClone(c);
      x.tasks!.find((t) => t.id === taskId)!.lease!.until = until;
      return x;
    });
    return this.find(taskId);
  }

  private async issue(course: Course, task: CourseTask, worker: string, lease: string): Promise<WorkResult> {
    if (task.lesson) this.lastLesson.set(worker, `${course.id}:${task.lesson}`);
    const lesson = task.lesson ? this.lesson(course, task.lesson) : undefined;
    const scripts = await this.scripts(course, task.kind === "course_plan" ? undefined : task.lesson);
    const overview = task.kind === "course_plan" && course.overview ? await readFile(join(this.d.courses.dir(course.id), course.overview.textFile), "utf8").catch(() => undefined) : undefined;
    const lookDesign = task.kind === "course_frame" && course.lookFile ? await readFile(join(this.d.courses.dir(course.id), course.lookFile), "utf8").catch(() => undefined) : undefined;
    const words = lesson?.wordsFile && (task.kind === "lesson_scenes" || task.kind === "scene_build") ? (JSON.parse(await readFile(join(this.d.courses.dir(course.id), lesson.wordsFile), "utf8")) as [number, number, number, string][]) : undefined;
    const voice = task.kind === "lesson_voice" ? this.voice(course) : undefined;
    const card = courseCard({ course, task, lesson, scripts, overview, lookDesign, voice, words, skills: this.cardSkills(course, task.kind) }, lease);
    const images: Image[] = [];
    if (task.kind === "lesson_review" && lesson?.page && course.studio?.projectId) {
      const img = await this.contactSheet(course, lesson).catch(() => undefined);
      if (img) images.push(img);
    }
    return { kind: "card", taskId: task.id, lease, card, images };
  }

  private voice(c: Course): SavedVoice {
    const v = this.d.settings().voices.find((x) => x.id === c.picks.voiceId);
    if (!v) throw new WorkError(`The course's voice "${c.picks.voiceName ?? c.picks.voiceId}" isn't in the voice list any more.`);
    return v;
  }

  private async scripts(c: Course, n?: number) {
    const list = n ? c.lessons.filter((l) => l.n === n) : c.lessons;
    return Promise.all(list.map(async (l) => ({ n: l.n, title: l.title, text: await this.d.courses.lessonText(c.id, l.n) })));
  }

  private cardSkills(c: Course, kind: CourseTaskKind): CardSkill[] {
    const sk = SKILL_KIND[kind];
    if (!sk) return [];
    const chosen = [...this.d.skills.defaultIds(), ...(c.picks.skills ?? [])];
    return this.d.skills
      .forKind(sk, chosen)
      .filter((s) => !s.always)
      .map((s) => ({ id: s.id, title: s.title, body: s.body, ...(s.source !== "built-in" && s.hasFiles ? { dir: s.dir } : {}) }));
  }

  // ---------------------------------------------------------------- what workers hand in

  /** A worker hands in a task's output. Returns what was accepted, any images to look at, and the next card. */
  async submit(taskId: string, lease: string, output: unknown, worker: string): Promise<{ accepted: string; images: Image[]; next: WorkResult }> {
    const { course, task } = await this.hold(taskId, lease);
    const r = await this.accept(course, task, output);
    await this.mutate(course.id, "task.done", (c) => {
      r.apply(c);
      const t = c.tasks!.find((x) => x.id === taskId)!;
      t.status = "done";
      t.doneAt = new Date().toISOString();
      t.lease = undefined;
      t.error = undefined;
    }, { task: taskId });
    return { accepted: r.message, images: r.images ?? [], next: await this.work(worker, 0) };
  }

  /**
   * Tries a scene or the course frame without handing it in: written into SYRA Studio and checked, with a frame to look
   * at. The worker fixes what it sees, then submits.
   */
  async preview(taskId: string, lease: string, output: unknown): Promise<{ checked: string; images: Image[] }> {
    const { course, task } = await this.hold(taskId, lease);
    if (task.kind !== "scene_build" && task.kind !== "course_frame") throw new WorkError("Only a scene or the course frame can be tried before handing it in.");
    const r = await this.accept(course, task, output);
    return { checked: "Written into SYRA Studio and checked: no errors. Look at the frame; submit when it is right (submitting writes it again as it is then).", images: r.images ?? [] };
  }

  async fail(taskId: string, lease: string, message: string): Promise<string> {
    const { course } = await this.hold(taskId, lease);
    await this.mutate(course.id, "task.failed_by_worker", (c) => {
      const t = c.tasks!.find((x) => x.id === taskId)!;
      t.attempts += 1;
      t.lease = undefined;
      t.error = message;
      t.status = t.attempts >= CLAUDE_RETRIES ? "failed" : "ready";
    }, { task: taskId, message });
    return "Recorded. Call flow_work for the next task.";
  }

  async decide(taskId: string, lease: string, d: { topic: string; choice: string; reason: string }): Promise<string> {
    const { course } = await this.hold(taskId, lease);
    await this.d.courses.update(course.id, "decision", (c) => c, { task: taskId, ...d });
    return "Recorded.";
  }

  /** Adds a Google Font to the course's Studio project (the frame designer chooses the course's type). */
  async addFont(taskId: string, lease: string, family: string): Promise<string> {
    const { course } = await this.hold(taskId, lease);
    const pid = course.studio?.projectId;
    if (!pid) throw new WorkError("The course's SYRA Studio project isn't ready yet.");
    const r = await this.d.writer.edit(pid, `Font ${family}`, (s) => s.call("add_font", { family }, 120_000));
    // Studio writes the font's @font-face rules into the project's index.html. Every composition needs them too (its
    // check refuses a font without one), so the server keeps them and puts them into each scene and frame piece.
    const faces = await readFile(join(course.studio!.dir!, "index.html"), "utf8")
      .then((html) => (html.match(/@font-face\s*\{[^}]*\}/g) ?? []).map((f) => f.replace(/url\(\s*["']?fonts\//g, 'url("../fonts/').replace(/\.woff2["']?\s*\)/g, '.woff2")')).join("\n"))
      .catch(() => "");
    await this.mutate(course.id, "course.font_added", (c) => {
      c.fontFamilies = [...new Set([...(c.fontFamilies ?? []), family])];
      if (faces) c.fontFaces = faces;
    }, { family });
    return `${family} is in the course's SYRA Studio project. Its @font-face rules are added to every composition you hand in: just use font-family "${family}".`;
  }

  /** Puts the course's @font-face rules into a composition's first <style>, unless it already has them. */
  private withFonts(c: Course, html: string): string {
    if (!c.fontFaces || /@font-face/.test(html)) return html;
    if (/<style[^>]*>/.test(html)) return html.replace(/<style([^>]*)>/, `<style$1>\n${c.fontFaces}\n`);
    // No <style> yet: one goes in first thing inside the composition's root element.
    return html.replace(/(<div[^>]*data-composition-id="[^"]+"[^>]*>)/, `$1\n<style>\n${c.fontFaces}\n</style>`);
  }

  /** A frame of the task's composition (a scene, the intro) or lesson page, at `time` seconds. */
  async frame(taskId: string, lease: string, time: number): Promise<Image> {
    const { course, task } = await this.hold(taskId, lease);
    const pid = course.studio?.projectId;
    if (!pid) throw new WorkError("The course's SYRA Studio project isn't ready yet.");
    const lesson = task.lesson ? this.lesson(course, task.lesson) : course.lessons[0]!;
    const composition =
      task.kind === "scene_build" ? `compositions/${sceneId(lesson, { n: task.scene! })}.html` : task.kind === "course_frame" ? `compositions/${lesson.code}-intro.html` : (lesson.page ?? undefined);
    if (!composition) throw new WorkError("There is nothing to look at for this task yet.");
    return this.renderFrame(pid, composition, time);
  }

  private async renderFrame(projectId: string, composition: string, time: number): Promise<Image> {
    const r = await this.d.writer.read(projectId, "render_frame", { time, composition }, 300_000);
    const img = r.images[0];
    if (!img) throw new WorkError(`SYRA Studio returned no frame: ${r.text.slice(0, 200)}`);
    return img;
  }

  private async contactSheet(c: Course, l: CourseLesson): Promise<Image | undefined> {
    const { voiceAt, outroAt } = lessonTimes(c.frame!, l.voiceSec!);
    const times = [Math.min(c.frame!.introSec * 0.7, c.frame!.introSec - 0.2), ...(l.scenes ?? []).slice(0, 8).map((s) => voiceAt + (s.start + s.end) / 2), outroAt + c.frame!.outroSec * 0.6].map((t) => Math.round(t * 100) / 100);
    const r = await this.d.writer.read(c.studio!.projectId!, "contact_sheet", { times: times.slice(0, 10), composition: l.page }, 300_000);
    return r.images[0];
  }

  /** Checks an output and says how it changes the course; refuses with a reason the worker can act on. */
  private async accept(course: Course, task: CourseTask, output: unknown): Promise<{ message: string; images?: Image[]; apply: (c: Course) => void }> {
    const dir = this.d.courses.dir(course.id);
    switch (task.kind) {
      case "course_plan": {
        const o = parse(PlanOutput, output);
        const missing = course.lessons.filter((l) => !o.lessons.some((x) => x.n === l.n)).map((l) => l.n);
        if (missing.length) throw new WorkError(`The plan has no section for lesson${missing.length > 1 ? "s" : ""} ${missing.join(", ")}.`);
        return { message: "Course plan saved.", apply: (c) => void (c.plan = { arc: o.arc, devices: o.devices, lessons: o.lessons.filter((x) => c.lessons.some((l) => l.n === x.n)) }) };
      }

      case "course_frame": {
        const raw = parse(FrameOutput, output);
        const o = { ...raw, background: this.withFonts(course, raw.background), intro: this.withFonts(course, raw.intro), outro: this.withFonts(course, raw.outro), overlay: this.withFonts(course, raw.overlay) };
        for (const [piece, html] of [["background", o.background], ["intro", o.intro], ["outro", o.outro], ["overlay", o.overlay]] as const) {
          if (!html.includes(`data-composition-id="frame-${piece}"`)) throw new WorkError(`The ${piece} must be the composition "frame-${piece}" (data-composition-id="frame-${piece}").`);
          if (!/<template[\s>]/.test(html)) throw new WorkError(`The ${piece} must be wrapped in <template id="frame-${piece}-template">.`);
        }
        const pid = this.projectOf(course);
        const first = course.lessons[0]!;
        const fields = lessonFields(course, first);
        // Written into Studio now: background and overlay as they are, intro and outro filled for lesson 1 as a check.
        await this.d.writer.edit(pid, "Course frame", async (s) => {
          await writeChecked(s, "compositions/frame-background.html", o.background, "Course background");
          await writeChecked(s, "compositions/frame-overlay.html", o.overlay, "Course logo overlay");
          await writeChecked(s, `compositions/${first.code}-intro.html`, fillFrame(o.intro, "intro", first.code, fields), `${first.code} intro`);
          await writeChecked(s, `compositions/${first.code}-outro.html`, fillFrame(o.outro, "outro", first.code, fields), `${first.code} outro`);
        });
        await mkdir(join(dir, "style"), { recursive: true });
        const files = { background: "style/frame-background.html", intro: "style/frame-intro.html", outro: "style/frame-outro.html", overlay: "style/frame-overlay.html" };
        await writeFile(join(dir, files.background), o.background);
        await writeFile(join(dir, files.intro), o.intro);
        await writeFile(join(dir, files.outro), o.outro);
        await writeFile(join(dir, files.overlay), o.overlay);
        await writeFile(join(dir, "style", "style.md"), o.styleMd);
        const img = await this.renderFrame(pid, `compositions/${first.code}-intro.html`, Math.max(0.5, o.introSec * 0.7)).catch(() => undefined);
        return {
          message: "Course frame saved and checked in SYRA Studio. The frame of lesson 1's intro is attached.",
          images: img ? [img] : [],
          apply: (c) => void (c.frame = { introSec: o.introSec, outroSec: o.outroSec, styleMd: o.styleMd, soundMap: o.soundMap, files }),
        };
      }

      case "lesson_voice": {
        const o = parse(VoiceOutput, output);
        const lesson = this.lesson(course, task.lesson);
        const script = await this.d.courses.lessonText(course.id, lesson.n);
        const norm = (s: string) => s.replace(/[\s\p{P}\p{S}]+/gu, "").length;
        const got = norm(o.parts.map((p) => p.text).join(" "));
        const want = norm(script);
        if (got < want * 0.9) throw new WorkError(`The parts cover only ${Math.round((got / want) * 100)} % of the script. Record every sentence.`);
        if (got > want * 1.2) throw new WorkError("The parts hold more text than the script: record the script once, exactly.");
        const ldir = join(dir, "lessons", lesson.code);
        await mkdir(ldir, { recursive: true });
        const parts: string[] = [];
        for (const [i, p] of o.parts.entries()) {
          const stem = join(ldir, `voice-${String(i + 1).padStart(2, "0")}`);
          let ext: string;
          try {
            ext = await this.d.download(p.url, stem);
          } catch (e) {
            throw new WorkError(`Part ${i + 1} couldn't be downloaded (${(e as Error).message}). Check its URL (get_speech gives it for a long part).`);
          }
          parts.push(`lessons/${lesson.code}/voice-${String(i + 1).padStart(2, "0")}${ext}`);
        }
        return { message: `${parts.length} voice part${parts.length === 1 ? "" : "s"} saved.`, apply: (c) => void (this.lesson(c, lesson.n).voiceParts = parts) };
      }

      case "lesson_scenes": {
        const o = parse(ScenesOutput, output);
        const lesson = this.lesson(course, task.lesson);
        const dur = lesson.voiceSec!;
        const s = [...o.scenes].sort((a, b) => a.start - b.start);
        const problems: string[] = [];
        if (s[0]!.start > 1.0) problems.push(`the first scene starts at ${s[0]!.start} s: start at 0`);
        if (s.at(-1)!.end < dur - 1.0) problems.push(`the last scene ends at ${s.at(-1)!.end} s but the narration runs to ${dur.toFixed(2)} s`);
        for (const [i, x] of s.entries()) {
          if (x.start > dur - 1.0) problems.push(`scene ${x.n} starts at ${x.start} s, but the narration ends at ${dur.toFixed(2)} s: every scene, the recap included, plays during the narration (the outro follows it)`);
          if (Math.min(x.end, dur) - x.start < 1.0) problems.push(`scene ${x.n} lasts under a second within the narration`);
          const next = s[i + 1];
          if (next && next.start - x.end > 1.0) problems.push(`nothing on screen between ${x.end} s and ${next.start} s`);
          if (next && x.end - next.start > 0.5) problems.push(`scenes ${x.n} and ${next.n} overlap`);
        }
        if (problems.length) throw new WorkError(`The scenes don't fit the narration: ${problems.slice(0, 5).join("; ")}.`);
        // Numbered in order, edge to edge, the last one held to the narration's end.
        const scenes = s.map((x, i) => ({ ...x, n: i + 1, start: i === 0 ? 0 : x.start, end: i === s.length - 1 ? dur : Math.max(x.end, s[i + 1]!.start) }));
        for (let i = 0; i < scenes.length - 1; i++) scenes[i]!.end = scenes[i + 1]!.start;
        return {
          message: `${scenes.length} scenes planned.`,
          apply: (c) => {
            const l = this.lesson(c, lesson.n);
            l.scenes = scenes.map((x) => ({ n: x.n, start: r3(x.start), end: r3(x.end), says: x.says, idea: x.idea, onScreen: x.onScreen, ...(x.device ? { device: x.device } : {}) }));
            const L = lesson.code;
            const ids = scenes.map((x) => `${c.id}:${L}-s${String(x.n).padStart(2, "0")}`);
            c.tasks = c.tasks!.filter((t) => !(t.kind === "scene_build" && t.lesson === lesson.n));
            const at = c.tasks.findIndex((t) => t.id === `${c.id}:${L}-assemble`);
            c.tasks.splice(
              at,
              0,
              ...scenes.map((x, i): CourseTask => ({ id: ids[i]!, kind: "scene_build", by: "claude", title: `${L}: build scene ${x.n}`, lesson: lesson.n, scene: x.n, deps: [`${c.id}:${L}-scenes`], status: "waiting", attempts: 0 })),
            );
            c.tasks.find((t) => t.id === `${c.id}:${L}-assemble`)!.deps = [`${c.id}:${L}-scenes`, ...ids];
          },
        };
      }

      case "scene_build": {
        const raw = parse(SceneOutput, output);
        const o = { html: this.withFonts(course, raw.html) };
        const lesson = this.lesson(course, task.lesson);
        const scene = lesson.scenes?.find((x) => x.n === task.scene);
        if (!scene) throw new WorkError("That scene isn't in the lesson's plan.");
        const id = sceneId(lesson, scene);
        if (!o.html.includes(`data-composition-id="${id}"`)) throw new WorkError(`The scene must be the composition "${id}" (data-composition-id="${id}").`);
        if (!/<template[\s>]/.test(o.html)) throw new WorkError(`Wrap the scene in <template id="${id}-template">.`);
        const pid = this.projectOf(course);
        const file = `compositions/${id}.html`;
        await this.d.writer.edit(pid, `${lesson.code} scene ${scene.n}`, (s) => writeChecked(s, file, o.html, `${lesson.code} scene ${scene.n}`));
        const img = await this.renderFrame(pid, file, Math.max(0.2, (scene.end - scene.start) / 2)).catch(() => undefined);
        return {
          message: `Scene ${scene.n} is in SYRA Studio and checked; its middle frame is attached.`,
          images: img ? [img] : [],
          apply: (c) => {
            const sc = this.lesson(c, lesson.n).scenes!.find((x) => x.n === scene.n)!;
            sc.file = file;
            sc.redo = undefined;
          },
        };
      }

      case "lesson_review": {
        const o = parse(ReviewOutput, output);
        const lesson = this.lesson(course, task.lesson);
        const rounds = lesson.reviewRounds ?? 0;
        const redo = o.passed ? [] : o.redo.filter((x) => lesson.scenes?.some((s) => s.n === x.scene));
        if (!o.passed && !redo.length) throw new WorkError("Not passed but no scene to redo: list the scenes (and why), or pass it.");
        if (!redo.length || rounds >= 1) return { message: redo.length ? "The lesson had its round of fixes; it renders now." : "Passed: the lesson renders now.", apply: () => {} };
        return {
          message: `${redo.length} scene${redo.length === 1 ? "" : "s"} go back to be built again; the lesson is checked once more after.`,
          // Accepting a review with fixes reopens the scenes, then the lesson is put together and checked again.
          apply: (c) => {
            const l = this.lesson(c, lesson.n);
            l.reviewRounds = rounds + 1;
            for (const x of redo) {
              const sc = l.scenes!.find((s) => s.n === x.scene)!;
              sc.redo = x.why;
              const t = c.tasks!.find((y) => y.id === `${c.id}:${l.code}-s${String(x.scene).padStart(2, "0")}`)!;
              Object.assign(t, { status: "ready", note: `The lesson's review asked: ${x.why}`, lease: undefined, doneAt: undefined });
            }
            for (const k of ["assemble", "review"]) Object.assign(c.tasks!.find((y) => y.id === `${c.id}:${l.code}-${k}`)!, { status: "waiting", doneAt: undefined });
            c.tasks!.find((y) => y.id === `${c.id}:${l.code}-render`)!.status = "waiting";
          },
        };
      }

      default:
        throw new WorkError("That task is the server's own.");
    }
  }

  private projectOf(c: Course): string {
    const pid = c.studio?.projectId;
    if (!pid) throw new WorkError("The course's SYRA Studio project isn't ready yet.");
    return pid;
  }

  // ---------------------------------------------------------------- the server's own work

  private ticking = false;

  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      // Queued courses start at once (§1: "start mass production immediately").
      for (const c of this.d.courses.all()) {
        if (c.status === "queued") {
          await this.mutate(c.id, "course.started", (x) => {
            x.status = "running";
            x.tasks ??= this.initialTasks(x);
          });
        }
      }
      await this.expireLeases();
      const ready: { course: Course; task: CourseTask }[] = [];
      for (const course of this.d.courses.all()) {
        if (course.status !== "running") continue;
        for (const task of course.tasks ?? []) if (task.by === "server" && task.status === "ready" && !this.running.has(task.id)) ready.push({ course, task });
      }
      if (!ready.length) return;
      if (ready.some((r) => r.task.kind !== "voice_join")) {
        const st = await this.d.studio.connect();
        this.studioMissing = st !== "connected";
      }
      for (const r of ready) {
        if (r.task.kind !== "voice_join" && this.studioMissing) continue;
        if (r.task.kind === "lesson_transcribe") {
          if (this.busy.transcribe) continue;
          this.busy.transcribe = true;
        }
        if (r.task.kind === "lesson_render") {
          if (this.busy.render) continue;
          this.busy.render = true;
        }
        this.running.add(r.task.id);
        void this.runServerTask(r.course.id, r.task.id).finally(() => {
          this.running.delete(r.task.id);
          if (r.task.kind === "lesson_transcribe") this.busy.transcribe = false;
          if (r.task.kind === "lesson_render") this.busy.render = false;
          this.kick();
        });
      }
    } catch (e) {
      console.error("[courses] tick failed", e);
    } finally {
      this.ticking = false;
    }
  }

  private async runServerTask(courseId: string, taskId: string): Promise<void> {
    await this.mutate(courseId, "task.running", (c) => {
      const t = c.tasks!.find((x) => x.id === taskId)!;
      t.status = "running";
      t.startedAt ??= new Date().toISOString();
    });
    try {
      const apply = await this.serverWork(courseId, taskId);
      await this.mutate(courseId, "task.done", (c) => {
        apply(c);
        const t = c.tasks!.find((x) => x.id === taskId)!;
        Object.assign(t, { status: "done", doneAt: new Date().toISOString(), error: undefined });
      }, { task: taskId });
    } catch (e) {
      const lost = e instanceof StudioError && (e.code === "not_running" || e.code === "connection_lost");
      const message = (e as Error).message || String(e);
      if (!(e instanceof WorkError) && !lost) console.error(`[courses] ${taskId} failed`, e);
      await this.mutate(courseId, "task.error", (c) => {
        const t = c.tasks!.find((x) => x.id === taskId)!;
        if (lost) {
          // SYRA Studio closed or restarted: wait for it, without counting it against the task.
          Object.assign(t, { status: "ready", error: "Waiting for SYRA Studio" });
          return;
        }
        t.attempts += 1;
        Object.assign(t, { status: t.attempts >= SERVER_RETRIES ? "failed" : "ready", error: message.slice(0, 500) });
      }, { task: taskId, message });
      if (lost) this.studioMissing = true;
    }
  }

  /** Does one server task; returns how it changes the course. */
  private async serverWork(courseId: string, taskId: string): Promise<(c: Course) => void> {
    const { course, task } = this.find(taskId);
    const dir = this.d.courses.dir(courseId);
    switch (task.kind) {
      case "studio_setup": {
        let pid = course.studio?.projectId;
        let pdir = course.studio?.dir;
        if (pid && pdir) {
          const open = await this.d.studio.call("list_open_projects", {});
          const list: any[] = open.json?.projects ?? [];
          if (!list.some((p) => String(p.dir).toLowerCase() === pdir!.toLowerCase())) await this.d.studio.call("open_project", { path: pdir }, 180_000);
        } else {
          const title = safeFileName(`${course.title} · course ${course.id.slice(-4)}`);
          const r = await this.d.studio.call("create_project", { title, format: "landscape", fps: 30 }, 180_000);
          pid = String(r.json?.projectId ?? title);
          pdir = String(r.json?.dir ?? "");
        }
        const logo = await this.d.writer.edit(pid, "SYRA logo", (s) => s.call("import_media", { paths: [this.d.logoFile] }, 180_000));
        const logoMedia = String(logo.json?.imported?.[0]?.path ?? "media/logo.png");
        let lookFile: string | undefined;
        try {
          const g = await this.d.studio.call("get_style", { id: course.picks.lookId }, 60_000);
          if (typeof g.json?.design === "string") {
            await mkdir(join(dir, "style"), { recursive: true });
            await writeFile(join(dir, "style", "look.md"), g.json.design);
            lookFile = "style/look.md";
          }
        } catch {
          /* the frame card says the look by name; its DESIGN.md is a help, not a must */
        }
        return (c) => {
          c.studio = { projectId: pid, dir: pdir, logoMedia };
          if (lookFile) c.lookFile = lookFile;
        };
      }

      case "voice_join": {
        const lesson = this.lesson(course, task.lesson);
        if (!lesson.voiceParts?.length) throw new WorkError("No voice parts were handed in.");
        const out = `lessons/${lesson.code}/${lesson.code}-voice.wav`;
        const sec = await this.d.joinVoice(lesson.voiceParts.map((p) => join(dir, p)), join(dir, out));
        return (c) => {
          const l = this.lesson(c, lesson.n);
          l.voiceFile = out;
          l.voiceSec = r3(sec);
        };
      }

      case "lesson_transcribe": {
        const lesson = this.lesson(course, task.lesson);
        const pid = this.projectOf(course);
        const imp = await this.d.writer.edit(pid, `${lesson.code} narration`, (s) => s.call("import_media", { paths: [join(dir, lesson.voiceFile!)] }, 180_000));
        const media = String(imp.json?.imported?.[0]?.path ?? "");
        if (!media) throw new WorkError(`SYRA Studio didn't import the narration: ${imp.text.slice(0, 200)}`);
        const s = this.d.writer.session(pid);
        const tr = await s.call("transcribe", { mediaId: media }, 120_000);
        if (tr.json?.job) {
          const done = await s.followJob(String(tr.json.job), () => {}, undefined, 3_000);
          if (done.status !== "complete") throw new WorkError(`Timing the words failed: ${done.error ?? done.status}`);
        }
        const got = await s.call("get_transcript", { mediaId: media }, 60_000);
        const words: [number, number, number, string][] = (got.json?.words ?? []).map((w: any, i: number) => [i, r3(Number(w.start)), r3(Number(w.end)), String(w.text)]);
        if (!words.length) throw new WorkError("SYRA Studio found no words in the narration.");
        const wordsFile = `lessons/${lesson.code}/words.json`;
        await writeFile(join(dir, wordsFile), JSON.stringify(words));
        return (c) => {
          const l = this.lesson(c, lesson.n);
          l.voiceMedia = media;
          l.wordsFile = wordsFile;
          l.wordCount = words.length;
        };
      }

      case "lesson_assemble": {
        const lesson = this.lesson(course, task.lesson);
        const frame = course.frame;
        if (!frame) throw new WorkError("The course frame isn't designed yet.");
        const pid = this.projectOf(course);
        const fields = lessonFields(course, lesson);
        const intro = fillFrame(await readFile(join(dir, frame.files.intro), "utf8"), "intro", lesson.code, fields);
        const outro = fillFrame(await readFile(join(dir, frame.files.outro), "utf8"), "outro", lesson.code, fields);
        const page = `lesson-${String(lesson.n).padStart(2, "0")}.html`;
        const html = lessonPage(lesson, frame);
        await this.d.writer.edit(pid, `${lesson.code} put together`, async (s) => {
          await writeChecked(s, `compositions/${lesson.code}-intro.html`, intro, `${lesson.code} intro`);
          await writeChecked(s, `compositions/${lesson.code}-outro.html`, outro, `${lesson.code} outro`);
          await writeChecked(s, page, html, `${lesson.code} lesson`);
        });
        const { total } = lessonTimes(frame, lesson.voiceSec!);
        return (c) => {
          const l = this.lesson(c, lesson.n);
          l.page = page;
          l.totalSec = total;
        };
      }

      case "lesson_render": {
        const lesson = this.lesson(course, task.lesson);
        const pid = this.projectOf(course);
        const s = this.d.writer.session(pid);
        const r = await s.call("render", { preset: "high", composition: lesson.page }, 120_000);
        if (r.json?.status === "refused_lint_errors") throw new WorkError(`SYRA Studio's check refused the render: ${(r.json.errors ?? []).map((e: any) => e.message).slice(0, 3).join(" | ")}`);
        if (!r.json?.job) throw new WorkError(`SYRA Studio didn't start the render: ${r.text.slice(0, 200)}`);
        const done = await s.followJob(String(r.json.job), () => {}, undefined, 4_000);
        if (done.status !== "complete" || !done.file?.path) throw new WorkError(`The render failed: ${done.error ?? done.status}`);
        const from = isAbsolute(done.file.path) ? done.file.path : join(course.studio!.dir!, done.file.path);
        const outDir = join(dir, "output");
        await mkdir(outDir, { recursive: true });
        const to = join(outDir, `${lesson.code} ${safeFileName(lesson.title)}.mp4`);
        await copyFile(from, to);
        const sec = await this.d.probe(to);
        if (lesson.totalSec && Math.abs(sec - lesson.totalSec) > 0.6) throw new WorkError(`The video is ${sec.toFixed(2)} s long but the lesson is ${lesson.totalSec.toFixed(2)} s.`);
        return (c) => void (this.lesson(c, lesson.n).videoFile = to);
      }

      default:
        throw new WorkError(`${task.kind} is Claude's task.`);
    }
  }
}

/** Writes a file in Studio and refuses it when Studio's own checks find errors (the worker gets Studio's words). */
async function writeChecked(s: { call: (n: string, a: Record<string, unknown>, t?: number) => Promise<StudioResult> }, path: string, content: string, label: string): Promise<void> {
  const r = await s.call("write_file", { path, content, label }, 120_000);
  const j = r.json ?? {};
  const findings = [...(j.lint?.findings ?? []), ...(j.checks?.problems ?? [])].filter((f: any) => (f.severity ?? "error") === "error");
  if ((j.lint?.errors ?? 0) > 0 || (j.checks?.errors ?? 0) > 0 || findings.length) {
    throw new WorkError(`SYRA Studio's check found problems in ${path}: ${findings.map((f: any) => `${f.message}${f.fixHint ? ` (fix: ${f.fixHint})` : ""}`).slice(0, 4).join(" | ") || j.summary || "see its lint"}`);
  }
}

function parse<T>(schema: { safeParse: (x: unknown) => { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } } }, output: unknown): T {
  const r = schema.safeParse(output);
  if (!r.success) throw new WorkError(`The output isn't right: ${r.error.issues.slice(0, 4).map((i) => `${i.path.join(".") || "output"}: ${i.message}`).join("; ")}`);
  return r.data;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** Readiness, lesson states and the course status, from the tasks. */
export function settle(c: Course): void {
  const tasks = c.tasks ?? [];
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (const t of tasks) if (t.status === "waiting" && t.deps.every((d) => byId.get(d)?.status === "done")) t.status = "ready";
  for (const l of c.lessons) {
    const mine = tasks.filter((t) => t.lesson === l.n);
    const st = (kind: CourseTaskKind) => mine.find((t) => t.kind === kind)?.status;
    const active = (k: CourseTaskKind[]) => mine.some((t) => k.includes(t.kind) && t.status !== "waiting");
    const failed = mine.find((t) => t.status === "failed") ?? tasks.find((t) => !t.lesson && t.status === "failed");
    let state: LessonState = "waiting";
    if (failed) state = "needs_you";
    else if (st("lesson_render") === "done") state = "done";
    else if (st("lesson_render") === "running" || st("lesson_render") === "ready") state = "rendering";
    else if (active(["lesson_assemble", "lesson_review"])) state = "in_studio";
    else if (active(["lesson_scenes", "scene_build"])) state = "designing";
    else if (active(["lesson_voice", "voice_join", "lesson_transcribe"])) state = "voice";
    l.state = state;
    l.note = failed ? `${failed.title}: ${failed.error ?? "failed"}` : mine.find((t) => t.error === "Waiting for SYRA Studio") ? "Waiting for SYRA Studio" : undefined;
  }
  if (c.status === "running" && c.lessons.length && c.lessons.every((l) => l.state === "done")) c.status = "done";
}
