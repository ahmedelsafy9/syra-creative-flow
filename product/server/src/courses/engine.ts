// The bulk production engine (docs/03-bulk-production.md §3.3–3.6). Every running course's work is one list of tasks:
// Claude's creative ones, handed to workers by lease (flow_work), and the server's own mechanical ones, run here.
// Courses start as soon as they are queued. Nothing here asks the team anything: a task that fails twice stops its
// lesson ("needs you") while every other lesson goes on.

import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdir, open, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { extname, isAbsolute, join } from "node:path";
import { homedir } from "node:os";
import { AI_STUDIO_VOICES, aspectSize, type Course, type CourseLesson, type CourseTask, type CourseTaskKind, type LessonState, type TaskKind } from "@syra-flow/shared";
import type { Paths } from "../config/paths.ts";
import type { Settings } from "../config/settings.ts";
import type { SkillCatalog } from "../skills/catalog.ts";
import { StudioError, type StudioClient, type StudioResult } from "../studio/client.ts";
import type { StudioWriter } from "../studio/writer.ts";
import { fillFrame, lessonFields, lessonPage, lessonTimes, safeFileName } from "./assemble.ts";
import { ClipOutput, CourseVoiceOutput, courseCard, FrameOutput, PlanOutput, ReviewOutput, SceneOutput, sceneId, ScenesOutput, VoiceOutput, type CardSkill } from "./cards.ts";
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

const RANK: Partial<Record<CourseTaskKind, number>> = { course_plan: 0, course_voice: 0, course_frame: 1, lesson_voice: 2, lesson_review: 3, scene_clip: 3, scene_build: 4, lesson_scenes: 5 };
/** Credits a realistic-scene clip is planned at (Omni Flash takes about 7-15): how many clips a budget allows. */
const CREDITS_PER_CLIP = 12;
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
    const own = c.picks.voice === "own";
    const tasks = [
      t("setup", "studio_setup", "server", "Set up the course in SYRA Studio", []),
      // With "Director chooses" for the look, the plan picks it from SYRA Studio's library: it waits for the setup.
      t("plan", "course_plan", "claude", "Plan the course", c.picks.lookId === "auto" ? ["setup"] : []),
      // The team's own voice-overs (voice "own"): no voice to choose and nothing to record.
      ...(own ? [] : [t("voice", "course_voice", "claude", "Choose the course's voice", [])]),
      t("frame", "course_frame", "claude", "Design the course frame", ["setup", "plan"]),
    ];
    // The team listens to each narration before anything of the lesson goes into SYRA Studio (unless they turned it off).
    const listen = c.picks.listenFirst !== false;
    for (const l of c.lessons) {
      const L = code(l.n);
      tasks.push(
        ...(own ? [] : [t(`${L}-voice`, "lesson_voice", "claude", `${L}: record the narration`, ["voice"], { lesson: l.n })]),
        t(`${L}-join`, "voice_join", "server", own ? `${L}: prepare your voice-over` : `${L}: join the narration`, own ? [] : [`${L}-voice`], { lesson: l.n }),
        ...(listen ? [t(`${L}-listen`, "voice_listen", "team", `${L}: listen to the narration`, [`${L}-join`], { lesson: l.n })] : []),
        t(`${L}-transcribe`, "lesson_transcribe", "server", `${L}: time every word`, [listen ? `${L}-listen` : `${L}-join`, "setup"], { lesson: l.n }),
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

  /** What each worker said it can do: a browser (AI Studio narrations), or only narrations. */
  private readonly caps = new Map<string, { browser?: boolean; only?: "voice" }>();

  /**
   * The next card for a worker, waiting up to `waitSec` for one. A worker with a browser (a Claude session in the app,
   * with its built-in browser or Chrome) says so: only it gets Google AI Studio narrations.
   */
  async work(worker: string, waitSec = 40, caps?: { browser?: boolean; only?: "voice" }): Promise<WorkResult> {
    // Every call says what the worker can do now: a background worker that reuses a name an app session once used
    // with only "voice" must not inherit it (live run, 2026-11-28: w2 got no work for an hour with 19 tasks waiting).
    this.caps.set(worker, caps ?? {});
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
          t.lease = { worker, token, until, since: new Date().toISOString() };
          t.startedAt ??= new Date().toISOString();
        }, { task: pick.task.id, worker });
        const fresh = this.find(pick.task.id);
        return this.issue(fresh.course, fresh.task, worker, token);
      }
      const running = this.d.courses.all().filter((c) => c.status === "running" || c.status === "queued").length;
      if (Date.now() >= end || !running) {
        // An idle worker stops, so it holds no memory while the server or SYRA Studio works; the app starts a worker
        // again as soon as there is creative work (WorkerManager).
        return {
          kind: "idle",
          running,
          message: running ? "Nothing for you right now: stop now. The app starts a worker again when there is work." : "No course is running: stop now.",
        };
      }
      await new Promise<void>((ok) => {
        const w = () => (this.waiters.delete(w), ok());
        this.waiters.add(w);
        setTimeout(w, Math.min(5_000, Math.max(50, end - Date.now())));
      });
    }
  }

  /**
   * Creative work waiting (ready) and in hand (leased), over every running course: how many background workers are
   * useful. AI Studio narrations are counted apart: only a worker with a browser can make them.
   */
  demand(): { ready: number; browserReady: number; leased: { worker: string; title: string; course: string }[] } {
    let ready = 0;
    let browserReady = 0;
    const leased: { worker: string; title: string; course: string }[] = [];
    for (const c of this.d.courses.all()) {
      for (const t of c.tasks ?? []) {
        if (t.by !== "claude") continue;
        if (t.status === "ready" && c.status === "running" && t.kind === "lesson_voice" && c.voice?.provider === "ai-studio") browserReady++;
        else if (t.status === "ready" && c.status === "running") ready++;
        if (t.status === "leased" && t.lease) leased.push({ worker: t.lease.worker, title: t.title, course: c.title });
      }
    }
    return { ready, browserReady, leased };
  }

  /** Pause: no new work starts on the course (work already in hand finishes). */
  async pause(courseId: string): Promise<void> {
    const c = this.course(courseId);
    if (c.status === "running" || c.status === "queued") await this.mutate(courseId, "course.paused", (x) => void (x.status = "paused"));
  }

  async resume(courseId: string): Promise<void> {
    if (this.course(courseId).status === "paused") await this.mutate(courseId, "course.resumed", (x) => void (x.status = "running"));
  }

  /** Try again: every failed step of the course goes back to the queue with fresh attempts. */
  async retry(courseId: string): Promise<number> {
    const failed = (this.course(courseId).tasks ?? []).filter((t) => t.status === "failed").length;
    if (!failed) return 0;
    await this.mutate(courseId, "course.retried", (x) => {
      for (const t of x.tasks ?? []) if (t.status === "failed") Object.assign(t, { status: "ready", attempts: 0, error: undefined, lease: undefined });
      if (x.status === "failed" || x.status === "done") x.status = "running";
    });
    return failed;
  }

  /**
   * "Sounds good": the team listened, and the lesson goes on into SYRA Studio. Without `n`, every narration of the
   * course that waits to be listened to. Returns how many were approved.
   */
  async approveVoice(courseId: string, n?: number): Promise<number> {
    const waiting = (this.course(courseId).tasks ?? []).filter((t) => t.kind === "voice_listen" && t.status === "ready" && (n === undefined || t.lesson === n));
    if (n !== undefined && !waiting.length) throw new WorkError(`Lesson ${n}'s narration isn't waiting to be listened to.`);
    if (!waiting.length) return 0;
    const ids = new Set(waiting.map((t) => t.id));
    await this.mutate(courseId, "voice.approved", (c) => {
      for (const t of c.tasks ?? []) if (ids.has(t.id)) Object.assign(t, { status: "done", doneAt: new Date().toISOString() });
      for (const l of c.lessons) if (waiting.some((t) => t.lesson === l.n)) l.voiceRedo = undefined;
    }, { lessons: waiting.map((t) => t.lesson) });
    return waiting.length;
  }

  /** "Record it again": the narration is made again with the team's note, then waits to be listened to again. */
  async redoVoice(courseId: string, n: number, note: string): Promise<void> {
    const c = this.course(courseId);
    const L = code(n);
    const listen = c.tasks?.find((t) => t.id === `${courseId}:${L}-listen`);
    if (listen?.status !== "ready") throw new WorkError(`Lesson ${n}'s narration isn't waiting to be listened to.`);
    const text = note.trim();
    if (!text) throw new WorkError("Say what to change, so the narration can be made better.");
    await this.mutate(courseId, "voice.redo", (x) => {
      for (const t of x.tasks ?? []) {
        if (t.id === `${courseId}:${L}-voice`) {
          Object.assign(t, {
            status: "ready",
            attempts: 0,
            lease: undefined,
            error: undefined,
            doneAt: undefined,
            note: `The team listened to this lesson's narration and asked for it again: "${text.slice(0, 1000)}". Record the whole narration again with that in mind, in the course's voice, and register the new parts.`,
          });
        }
        if (t.id === `${courseId}:${L}-join` || t.id === `${courseId}:${L}-listen`) Object.assign(t, { status: "waiting", attempts: 0, error: undefined, doneAt: undefined });
      }
      const l = this.lesson(x, n);
      l.voiceParts = undefined;
      l.voiceFile = undefined;
      l.voiceSec = undefined;
      l.voiceRedo = text.slice(0, 1000);
    }, { lesson: n, note: text });
  }

  /**
   * How many realistic scenes a lesson may plan: the course's clips still affordable (credits left, less the clips
   * planned but not made yet), shared by the lessons still to plan.
   */
  private clipAllowance(c: Course, n: number): number {
    const rs = c.picks.realScenes;
    if (!rs) return 0;
    const pending = (c.tasks ?? []).filter((t) => t.kind === "scene_clip" && t.status !== "done" && t.lesson !== n).length;
    const clipsLeft = Math.floor((rs.budget - (c.flowCredits?.spent ?? 0)) / CREDITS_PER_CLIP) - pending;
    if (clipsLeft <= 0) return 0;
    const toPlan = c.lessons.filter((l) => (c.tasks ?? []).find((t) => t.kind === "lesson_scenes" && t.lesson === l.n)?.status !== "done").length || 1;
    return Math.max(1, Math.floor(clipsLeft / toPlan));
  }

  /** Books Google Flow credits for a realistic-scene clip, inside the course's approved budget. */
  async spend(taskId: string, lease: string, credits: number, what: string): Promise<string> {
    const { course, task } = await this.hold(taskId, lease);
    if (task.kind !== "scene_clip") throw new WorkError("Google Flow credits are booked only for a realistic-scene clip.");
    const budget = course.picks.realScenes?.budget ?? 0;
    if (!budget) throw new WorkError("Realistic scenes are off for this course: no Google Flow credits may be spent.");
    const spent = course.flowCredits?.spent ?? 0;
    if (spent + credits > budget) throw new WorkError(`Not booked: that needs ${credits} credits and ${budget - spent} of the course's ${budget} are left. Submit { skipped: "the course's Google Flow credits are used up" }: the scene becomes motion graphics.`);
    await this.mutate(course.id, "credits.booked", (c) => void (c.flowCredits = { spent: (c.flowCredits?.spent ?? 0) + credits }), { task: taskId, credits, what });
    return `Booked ${credits} credits for ${what}: ${budget - spent - credits} of ${budget} left. Generate it now with exactly the request you priced.`;
  }

  /** A realistic clip is being made somewhere: Google Flow runs in one Chrome, so one at a time for the PC. */
  private flowBusy(): boolean {
    return this.d.courses.all().some((c) => (c.tasks ?? []).some((t) => t.kind === "scene_clip" && t.status === "leased"));
  }

  private leasedBy(worker: string): { course: Course; task: CourseTask } | undefined {
    for (const course of this.d.courses.all()) for (const task of course.tasks ?? []) if (task.status === "leased" && task.lease?.worker === worker) return { course, task };
    return undefined;
  }

  private pick(worker: string): { course: Course; task: CourseTask } | undefined {
    const last = this.lastLesson.get(worker);
    const caps = this.caps.get(worker) ?? {};
    const all: { course: Course; task: CourseTask }[] = [];
    for (const course of this.d.courses.all()) {
      if (course.status !== "running") continue;
      for (const task of course.tasks ?? []) if (task.by === "claude" && task.status === "ready") all.push({ course, task });
    }
    // AI Studio narrations are made in the team's one Chrome: one at a time, for every course.
    const browserVoice = (x: { course: Course; task: CourseTask }) => x.task.kind === "lesson_voice" && x.course.voice?.provider === "ai-studio";
    for (let i = all.length - 1; i >= 0; i--) {
      const x = all[i]!;
      // AI Studio narrations need a browser, and there is one browser: one at a time.
      const drop = browserVoice(x) ? !caps.browser || this.aiStudioBusy() : caps.only === "voice" || (x.task.kind === "scene_clip" && this.flowBusy());
      if (drop) all.splice(i, 1);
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
    const looks = task.kind === "course_plan" && course.picks.lookId === "auto" ? await this.lookCards() : undefined;
    const clips = course.picks.realScenes && (task.kind === "lesson_scenes" || task.kind === "scene_clip") ? { allowed: lesson && task.kind === "lesson_scenes" ? this.clipAllowance(course, lesson.n) : 0, left: course.picks.realScenes.budget - (course.flowCredits?.spent ?? 0), budget: course.picks.realScenes.budget, dir: join(this.d.courses.dir(course.id), "clips") } : undefined;
    const card = courseCard({ course, task, lesson, scripts, overview, lookDesign, words, looks, downloads: this.downloadsDir(), skills: this.cardSkills(course, task.kind), ...(clips ? { clips } : {}) }, lease);
    const images: Image[] = [];
    if (task.kind === "lesson_review" && lesson?.page && course.studio?.projectId) {
      const img = await this.contactSheet(course, lesson).catch(() => undefined);
      if (img) images.push(img);
    }
    return { kind: "card", taskId: task.id, lease, card, images };
  }

  /** An AI Studio narration is being made now (in the one Chrome). */
  private aiStudioBusy(): boolean {
    return this.d.courses.all().some((c) => c.voice?.provider === "ai-studio" && (c.tasks ?? []).some((t) => t.kind === "lesson_voice" && t.status === "leased"));
  }

  /** Where Chrome saves downloads (AI Studio narrations are picked up there). */
  downloadsDir(): string {
    return this.d.settings().downloadsFolder || join(homedir(), "Downloads");
  }

  /** The style library's info cards, for a plan that chooses the look ("Director chooses"). */
  private async lookCards(): Promise<string> {
    const r = await this.d.studio.call("list_styles", {}, 60_000);
    const list: any[] = Array.isArray(r.json) ? r.json : (r.json?.styles ?? r.json?.cards ?? []);
    return list.map((s) => `- ${s.id}: ${s.name} · ${s.family ?? ""} · ${s.look ?? ""} · suits: ${s.suits ?? ""}`).join("\n");
  }

  /** Saves a look's DESIGN.md in the course (style/look.md). */
  private async saveLook(courseId: string, lookId: string): Promise<{ name: string; file?: string }> {
    const g = await this.d.studio.call("get_style", { id: lookId }, 60_000);
    if (!g.json?.design && !g.json?.name) throw new WorkError(`SYRA Studio's library has no look "${lookId}". Choose one of the ids listed in the card.`);
    if (typeof g.json?.design !== "string") return { name: String(g.json?.name ?? lookId) };
    const dir = join(this.d.courses.dir(courseId), "style");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "look.md"), g.json.design);
    return { name: String(g.json.name ?? lookId), file: "style/look.md" };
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
      const t = c.tasks!.find((x) => x.id === taskId)!;
      t.status = "done";
      t.doneAt = new Date().toISOString();
      t.lease = undefined;
      t.error = undefined;
      // The answer applies after: a review that sends scenes back puts itself (and the render) back to waiting, so the
      // lesson is checked again before it renders (live run, 2026-11-28: L06 rendered with the scenes it sent back).
      r.apply(c);
    }, { task: taskId });
    // The next card usually follows within seconds (the server's own step in between is quick): wait a little for it
    // rather than stop a worker that would have to start again.
    return { accepted: r.message, images: r.images ?? [], next: await this.work(worker, 25, this.caps.get(worker)) };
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

  /** A worker can't do a task. `forTeam`: only the team can fix it (credits, a sign-in), so it stops at once. */
  async fail(taskId: string, lease: string, message: string, forTeam = false): Promise<string> {
    const { course } = await this.hold(taskId, lease);
    await this.mutate(course.id, "task.failed_by_worker", (c) => {
      const t = c.tasks!.find((x) => x.id === taskId)!;
      t.attempts += 1;
      t.lease = undefined;
      t.error = message;
      t.status = forTeam || t.attempts >= CLAUDE_RETRIES ? "failed" : "ready";
    }, { task: taskId, message, forTeam });
    return forTeam ? "Recorded: the team sees it and will try again after fixing it. Call flow_work for other work." : "Recorded. Call flow_work for the next task.";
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
        let look: { id: string; name: string; file?: string } | undefined;
        if (course.picks.lookId === "auto") {
          if (!o.lookId) throw new WorkError("The team let you choose the look: add lookId, one of the looks listed in the card.");
          look = { id: o.lookId, ...(await this.saveLook(course.id, o.lookId)) };
        }
        return {
          message: `Course plan saved.${look ? ` Look: ${look.name}.` : ""}`,
          apply: (c) => {
            c.plan = { arc: o.arc, devices: o.devices, lessons: o.lessons.filter((x) => c.lessons.some((l) => l.n === x.n)) };
            if (look) {
              c.look = { id: look.id, name: look.name };
              if (look.file) c.lookFile = look.file;
            }
          },
        };
      }

      case "course_voice": {
        const o = parse(CourseVoiceOutput, output);
        const want = course.picks.voice;
        if (want !== "auto" && o.provider !== want) throw new WorkError(`The team chose ${want === "fish" ? "Fish Audio" : "Google AI Studio"} for the voice: choose one there.`);
        let voice = o.voice.trim();
        if (o.provider === "fish") {
          const id = voice.match(/[0-9a-f]{32}/i)?.[0];
          if (!id) throw new WorkError("A Fish Audio voice is its 32-character id (from search_voices).");
          voice = id.toLowerCase();
        } else {
          // An AI Studio voice is its name: the name and the voice must be the same (a live run mixed "Rami" and "Iapetus").
          if (o.name.trim().toLowerCase() !== voice.toLowerCase()) throw new WorkError(`For Google AI Studio, voice and name are the same: the voice's name as AI Studio shows it (you gave voice "${voice}" and name "${o.name}").`);
          // AI Studio has its standard voices and many more (2,000+): any name it shows is fine.
          if (!/^[\p{L}][\p{L}\p{N} '._-]{1,59}$/u.test(voice)) throw new WorkError(`"${voice}" doesn't look like an AI Studio voice name (e.g. ${AI_STUDIO_VOICES.slice(0, 4).map(([n]) => n).join(", ")}, or the team's own voice as AI Studio names it).`);
          voice = AI_STUDIO_VOICES.find(([n]) => n.toLowerCase() === voice.toLowerCase())?.[0] ?? voice;
        }
        return { message: `The course's voice: ${o.name} (${o.provider === "fish" ? "Fish Audio" : "Google AI Studio"}). Every lesson uses it.`, apply: (c) => void (c.voice = { provider: o.provider, voice, name: o.name, style: o.style }) };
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
        if (!course.voice) throw new WorkError("The course's voice isn't chosen yet.");
        const script = await this.d.courses.lessonText(course.id, lesson.n);
        const norm = (s: string) => s.replace(/[\s\p{P}\p{S}]+/gu, "").length;
        const got = norm(o.parts.map((p) => p.text).join(" "));
        const want = norm(script);
        if (got < want * 0.9) throw new WorkError(`The parts cover only ${Math.round((got / want) * 100)} % of the script. Record every sentence.`);
        if (got > want * 1.2) throw new WorkError("The parts hold more text than the script: record the script once, exactly.");
        const ldir = join(dir, "lessons", lesson.code);
        await mkdir(ldir, { recursive: true });
        const parts: string[] = [];
        if (course.voice.provider === "ai-studio") {
          // Made in the team's Chrome and downloaded: the newest audio files in Downloads since this task was handed out.
          const since = Date.parse(task.lease?.since ?? task.startedAt ?? new Date(0).toISOString()) - 2_000;
          const dl = this.downloadsDir();
          // A narration already used by any lesson is never taken again, even under another name: a waiting .tmp can
          // later be saved as a .wav with a fresh time (live run, 2026-11-28).
          const used = new Set(this.d.courses.all().flatMap((c) => c.lessons.flatMap((l) => l.voiceSources ?? [])));
          const found: { file: string; at: number; print: string }[] = [];
          for (const name of await readdir(dl).catch(() => [] as string[])) {
            const audio = /\.(wav|mp3|m4a|ogg|flac|aac)$/i.test(name);
            // The Claude app's built-in browser keeps a download as <id>.tmp until someone clicks Save: a .tmp that is a
            // complete WAV (its RIFF size matches the file) is the narration all the same (live run, 2026-11-28).
            if (!audio && !/\.tmp$/i.test(name)) continue;
            const st = await stat(join(dl, name)).catch(() => null);
            if (!st?.isFile() || st.mtimeMs < since || st.size <= 1000) continue;
            if (!audio && !(await completeWav(join(dl, name), st.size))) continue;
            const print = await fingerprint(join(dl, name), st.size);
            if (used.has(print) || found.some((f) => f.print === print)) continue;
            found.push({ file: join(dl, name), at: st.mtimeMs, print });
          }
          found.sort((a, b) => a.at - b.at);
          if (found.length < o.parts.length) throw new WorkError(`Found ${found.length} narration download${found.length === 1 ? "" : "s"} in ${dl} since this task started, but you handed in ${o.parts.length} part${o.parts.length === 1 ? "" : "s"}. Download each part once (AI Studio's download button), then submit again.`);
          const taken = found.slice(-o.parts.length);
          for (const [i, f] of taken.entries()) {
            const ext = /\.tmp$/i.test(f.file) ? ".wav" : extname(f.file).toLowerCase();
            const name = `voice-${String(i + 1).padStart(2, "0")}${ext}`;
            await copyFile(f.file, join(ldir, name));
            parts.push(`lessons/${lesson.code}/${name}`);
          }
          return {
            message: `${parts.length} narration part${parts.length === 1 ? "" : "s"} picked up from Downloads.`,
            apply: (c) => {
              const l = this.lesson(c, lesson.n);
              l.voiceParts = parts;
              l.voiceSources = taken.map((f) => f.print);
            },
          };
        }
        for (const [i, p] of o.parts.entries()) {
          if (!p.url) throw new WorkError(`Part ${i + 1} needs its audio URL (https) from Fish Audio.`);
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
        // Realistic scenes: only when the course has them on, and no more than this lesson's share of the credits.
        const clipped = s.filter((x) => x.clip).length;
        if (clipped) {
          const allowed = this.clipAllowance(course, lesson.n);
          if (!course.picks.realScenes) throw new WorkError("Realistic scenes are off for this course: leave out clip and plan every scene as motion graphics.");
          if (clipped > allowed) throw new WorkError(allowed ? `Mark at most ${allowed} scene(s) of this lesson as a clip: the course's Google Flow credits are shared by its lessons.` : "No realistic scenes in this lesson: the course's Google Flow credits are used up or kept for its other lessons. Leave out clip.");
          if (clipped > Math.max(1, Math.floor(s.length / 3))) throw new WorkError(`At most a third of the scenes can be realistic (${Math.max(1, Math.floor(s.length / 3))} here): the course's motion graphics carry the lesson.`);
        }
        // Numbered in order, edge to edge, the last one held to the narration's end.
        const scenes = s.map((x, i) => ({ ...x, n: i + 1, start: i === 0 ? 0 : x.start, end: i === s.length - 1 ? dur : Math.max(x.end, s[i + 1]!.start) }));
        for (let i = 0; i < scenes.length - 1; i++) scenes[i]!.end = scenes[i + 1]!.start;
        return {
          message: `${scenes.length} scenes planned.`,
          apply: (c) => {
            const l = this.lesson(c, lesson.n);
            l.scenes = scenes.map((x) => ({ n: x.n, start: r3(x.start), end: r3(x.end), says: x.says, idea: x.idea, onScreen: x.onScreen, ...(x.device ? { device: x.device } : {}), ...(x.clip ? { clip: x.clip } : {}) }));
            const L = lesson.code;
            const nn = (n: number) => String(n).padStart(2, "0");
            const ids = scenes.map((x) => `${c.id}:${L}-s${nn(x.n)}`);
            c.tasks = c.tasks!.filter((t) => !((t.kind === "scene_build" || t.kind === "scene_clip") && t.lesson === lesson.n));
            const at = c.tasks.findIndex((t) => t.id === `${c.id}:${L}-assemble`);
            // A realistic scene's clip is made first (one at a time for the PC: one Chrome runs Google Flow).
            const clipTasks = scenes.filter((x) => x.clip).map((x): CourseTask => ({ id: `${c.id}:${L}-c${nn(x.n)}`, kind: "scene_clip", by: "claude", title: `${L}: make the clip for scene ${x.n}`, lesson: lesson.n, scene: x.n, deps: [`${c.id}:${L}-scenes`], status: "waiting", attempts: 0 }));
            c.tasks.splice(
              at,
              0,
              ...clipTasks,
              ...scenes.map((x, i): CourseTask => ({ id: ids[i]!, kind: "scene_build", by: "claude", title: `${L}: build scene ${x.n}`, lesson: lesson.n, scene: x.n, deps: [`${c.id}:${L}-scenes`, ...(x.clip ? [`${c.id}:${L}-c${nn(x.n)}`] : [])], status: "waiting", attempts: 0 })),
            );
            c.tasks.find((t) => t.id === `${c.id}:${L}-assemble`)!.deps = [`${c.id}:${L}-scenes`, ...ids];
          },
        };
      }

      case "scene_clip": {
        const o = parse(ClipOutput, output);
        const lesson = this.lesson(course, task.lesson);
        const scene = lesson.scenes?.find((x) => x.n === task.scene);
        if (!scene) throw new WorkError("That scene isn't in the lesson's plan.");
        if ("skipped" in o) {
          return {
            message: `Scene ${scene.n} will be motion graphics.`,
            apply: (c) => {
              const sc = this.lesson(c, lesson.n).scenes!.find((x) => x.n === scene.n)!;
              Object.assign(sc, { clipSkipped: o.skipped, clipMedia: undefined });
            },
          };
        }
        if (!isAbsolute(o.path) || !/\.(mp4|mov|m4v|webm)$/i.test(o.path)) throw new WorkError("Give the full path of the clip Google Flow saved (an .mp4).");
        const st = await stat(o.path).catch(() => null);
        if (!st?.isFile() || st.size < 1000) throw new WorkError(`There is no clip at ${o.path}.`);
        const pid = this.projectOf(course);
        const imp = await this.d.writer.edit(pid, `${lesson.code} scene ${scene.n} clip`, (s) => s.call("import_media", { paths: [o.path] }, 300_000));
        const media = String(imp.json?.imported?.[0]?.path ?? "");
        if (!media) throw new WorkError(`SYRA Studio didn't bring the clip in: ${imp.text.slice(0, 200)}`);
        return {
          message: `The clip is in SYRA Studio (${media}); the scene is built around it next.`,
          apply: (c) => {
            const sc = this.lesson(c, lesson.n).scenes!.find((x) => x.n === scene.n)!;
            Object.assign(sc, { clipMedia: media, clipSkipped: undefined });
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

  /** A copy in the folder the team chose (picks.saveFolder), under the course's name. Nothing to do without one. */
  private async saveCopy(c: Course, file: string, sub: string, name: string): Promise<void> {
    if (!c.picks.saveFolder) return;
    const dest = join(c.picks.saveFolder, safeFileName(c.title), sub);
    try {
      await mkdir(dest, { recursive: true });
      await copyFile(file, join(dest, name));
    } catch (e) {
      throw new WorkError(`Couldn't save ${name} to ${dest}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}. Check the folder, then press Try again.`);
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
          try {
            const r = await this.d.studio.call("create_project", { title, format: aspectSize(course.picks.aspect).studio, fps: 30 }, 180_000);
            pid = String(r.json?.projectId ?? title);
            pdir = String(r.json?.dir ?? "");
          } catch (e) {
            // The setup ran before and Studio made the project, but its answer was lost (live run, 2026-11-28):
            // open that project rather than stop the course.
            const where = existingProjectsFolder((e as Error).message);
            if (!where) throw e;
            const opened = await this.d.studio.call("open_project", { path: join(where, title) }, 180_000);
            pid = String(opened.json?.projectId ?? title);
            pdir = String(opened.json?.dir ?? join(where, title));
          }
        }
        const logo = await this.d.writer.edit(pid, "SYRA logo", (s) => s.call("import_media", { paths: [this.d.logoFile] }, 180_000));
        const logoMedia = String(logo.json?.imported?.[0]?.path ?? "media/logo.png");
        // The team's look (with "Director chooses", the course plan picks it).
        let look: { id: string; name: string; file?: string } | undefined;
        if (course.picks.lookId !== "auto") {
          try {
            look = { id: course.picks.lookId, ...(await this.saveLook(course.id, course.picks.lookId)) };
          } catch {
            look = { id: course.picks.lookId, name: course.picks.lookName ?? course.picks.lookId }; // its DESIGN.md is a help, not a must
          }
        }
        return (c) => {
          c.studio = { projectId: pid, dir: pdir, logoMedia };
          if (look) {
            c.look = { id: look.id, name: look.name };
            if (look.file) c.lookFile = look.file;
          }
        };
      }

      case "voice_join": {
        const lesson = this.lesson(course, task.lesson);
        if (!lesson.voiceParts?.length) throw new WorkError("No voice parts were handed in.");
        const out = `lessons/${lesson.code}/${lesson.code}-voice.wav`;
        const sec = await this.d.joinVoice(lesson.voiceParts.map((p) => join(dir, p)), join(dir, out));
        await this.saveCopy(course, join(dir, out), "Voices", `${lesson.code} ${safeFileName(lesson.title)}.wav`);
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
        const html = lessonPage(lesson, frame, course.picks.aspect);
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
        await this.d.writer.ensureOpen(pid);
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
        await this.saveCopy(course, to, "", `${lesson.code} ${safeFileName(lesson.title)}.mp4`);
        return (c) => void (this.lesson(c, lesson.n).videoFile = to);
      }

      default:
        throw new WorkError(`${task.kind} is Claude's task.`);
    }
  }
}

/** A file's identity by content: its size and a hash of its first 64 KB (the same narration under any name). */
async function fingerprint(file: string, size: number): Promise<string> {
  const fh = await open(file, "r");
  try {
    const buf = Buffer.alloc(Math.min(size, 65_536));
    await fh.read(buf, 0, buf.length, 0);
    return `${size}:${createHash("sha1").update(buf).digest("hex").slice(0, 16)}`;
  } finally {
    await fh.close();
  }
}

/** A complete WAV: "RIFF", and the size in its header matches the file (a download still being written doesn't). */
async function completeWav(file: string, size: number): Promise<boolean> {
  const fh = await open(file, "r").catch(() => null);
  if (!fh) return false;
  try {
    const head = Buffer.alloc(12);
    await fh.read(head, 0, 12, 0);
    return head.toString("ascii", 0, 4) === "RIFF" && head.toString("ascii", 8, 12) === "WAVE" && head.readUInt32LE(4) + 8 === size;
  } finally {
    await fh.close();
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
/** From Studio's "A folder called "X" already exists in C:\SYRA\Projects. Pick another name…": that folder; else undefined. */
export function existingProjectsFolder(message: string): string | undefined {
  return message.match(/already exists in (.+?)\.?\s*(?:Pick|$)/)?.[1]?.trim() || undefined;
}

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
    else if (active(["lesson_scenes", "scene_clip", "scene_build"])) state = "designing";
    else if (st("voice_listen") === "ready") state = "listen";
    // Once the team approved the voice, the lesson goes on into SYRA Studio (import, word timings): not "voice" again.
    else if (st("voice_listen") === "done") state = "in_studio";
    // The team's own voice-over (nothing recorded): once it's prepared, the lesson goes on into SYRA Studio.
    else if (!mine.some((t) => t.kind === "lesson_voice") && st("voice_join") === "done" && !mine.some((t) => t.kind === "voice_listen")) state = "in_studio";
    else if (active(["lesson_voice", "voice_join", "lesson_transcribe"])) state = "voice";
    l.state = state;
    l.note = failed ? `${failed.title}: ${failed.error ?? "failed"}` : mine.find((t) => t.error === "Waiting for SYRA Studio") ? "Waiting for SYRA Studio" : undefined;
  }
  if (c.status === "running" && c.lessons.length && c.lessons.every((l) => l.state === "done")) c.status = "done";
}
