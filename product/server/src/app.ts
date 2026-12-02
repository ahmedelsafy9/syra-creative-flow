// The Flow Server's parts, put together once. Claude is the Director (docs/02-claude-as-director.md): this server keeps
// productions, hands Claude task cards over MCP, shows everything live in the app, and holds no API keys.

import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { normalizeHex, parseSession, type AppUpdate, type CourseActivity, type NewProductionRequest, type SavedTheme } from "@syra-flow/shared";
import type { Paths } from "./config/paths.ts";
import { MAX_SESSIONS, SettingsSchema, SettingsStore, type Settings } from "./config/settings.ts";
import { studioFfmpeg } from "./config/paths.ts";
import { joinVoice, probeSeconds } from "./courses/assemble.ts";
import { BatchError, createBatch } from "./courses/batches.ts";
import { CourseEngine, WorkError, type EngineDeps } from "./courses/engine.ts";
import { scanFolders, scanVoiceFolders, scanVoices } from "./courses/intake.ts";
import { CourseStore } from "./courses/store.ts";
import { WorkerManager, type WorkerDeps } from "./courses/workers.ts";
import { download } from "./engine/tracker.ts";
import { StudioWriter } from "./studio/writer.ts";
import { Tracker } from "./engine/tracker.ts";
import { SAMPLE_SCRIPTS } from "./samples.ts";
import { SkillCatalog } from "./skills/catalog.ts";
import { installLibrary, type LibraryResult } from "./skills/library.ts";
import { findClaude, setupClaude, type ClaudeSetupResult } from "./setup/claude.ts";
import { SKILL_USES, SkillManager, UseList, useKeys } from "./skills/manage.ts";
import { StudioClient } from "./studio/client.ts";
import { ProductionStore } from "./store/productionStore.ts";

const UPLOAD_TYPES = /^(image\/(png|jpeg|webp)|audio\/(wav|x-wav|wave|vnd\.wave|mpeg|mp3|mp4|x-m4a|m4a|aac)|text\/plain)$/;
const AddSkill = z.object({
  from: z.literal("write").optional(),
  title: z.string().trim().min(2, "Give the skill a name.").max(80),
  description: z.string().trim().min(10, "Say in a sentence when the agent should use it.").max(600),
  instructions: z.string().trim().min(20, "Write the instructions the agent should follow.").max(100_000),
  use: UseList,
});

/** Claude counts as connected when it called within this long. */
const PRESENT_MS = 5 * 60_000;

const HexColor = z.string().refine((v) => !!normalizeHex(v), "Use a colour code like #F0468E.").transform((v) => normalizeHex(v)!);
const SaveTheme = z.object({ name: z.string().trim().min(1, "Give the theme a name.").max(60), primary: HexColor, secondary: HexColor });

export interface AppOptions {
  paths: Paths;
  studio?: StudioClient;
  /** The desktop app's native folder picker; absent in a browser-only run. */
  pickFolders?: () => Promise<string[]>;
  /** The desktop app's own updates (absent in a browser-only or development run). */
  updates?: AppUpdates;
  /**
   * The installed app sets up the user's Claude on every start (runSetup): the skills it ships, and the MCP servers
   * (this app, and Google Flow started this way). Absent in development runs and tests.
   */
  setup?: { googleFlow?: { command: string; args: string[]; env?: Record<string, string> } };
  /** Tests replace the engine's file work (joining voice, probing, downloading). */
  engine?: Partial<Pick<EngineDeps, "joinVoice" | "probe" | "download" | "logoFile">>;
  /** Tests replace starting real Claude workers. */
  workers?: Partial<Pick<WorkerDeps, "spawn" | "fishPrefix">>;
}

/** What the desktop app gives the server about its own updates. */
export interface AppUpdates {
  status(): AppUpdate;
  /** Restart now into the downloaded version. */
  install(): void;
  /** Look for a new version now. */
  check(): void;
}

export class App {
  readonly paths: Paths;
  readonly settings: SettingsStore;
  readonly store: ProductionStore;
  readonly studio: StudioClient;
  readonly skills: SkillCatalog;
  readonly skillManager: SkillManager;
  readonly tracker: Tracker;
  readonly courses: CourseStore;
  readonly writer: StudioWriter;
  readonly engine: CourseEngine;
  readonly workers: WorkerManager;
  readonly pickFolders?: () => Promise<string[]>;
  readonly updates?: AppUpdates;
  readonly setupOptions?: AppOptions["setup"];
  /** What the last start-up setup did (Skill Center and Settings show it). */
  setupResult: { at: string; skills?: LibraryResult; claude?: ClaudeSetupResult } | null = null;
  /** The port the server listens on (set by run.ts; workers connect to it). */
  serverPort = 0;
  /** A media file's length in seconds (SYRA Studio's ffprobe). */
  private readonly probe: (file: string) => Promise<number>;
  private mcpToken = "";

  constructor(o: AppOptions) {
    this.paths = o.paths;
    this.pickFolders = o.pickFolders;
    this.updates = o.updates;
    this.setupOptions = o.setup;
    this.settings = new SettingsStore(o.paths.dataDir);
    this.store = new ProductionStore(() => this.settings.get().productionsFolder);
    this.courses = new CourseStore(() => this.settings.get().coursesFolder);
    this.studio = o.studio ?? new StudioClient(o.paths.studioTokenFile);
    this.skills = new SkillCatalog([o.paths.skillsDir, o.paths.userSkillsDir, o.paths.claudeSkillsDir], () => ({ disabled: this.settings.get().disabledSkills, enabled: this.settings.get().enabledSkills }));
    this.skillManager = new SkillManager(this.skills);
    this.tracker = new Tracker({ store: this.store, skills: this.skills, studio: this.studio, settings: () => this.settings.get(), paths: this.paths });
    this.writer = new StudioWriter(this.studio, (pid) => this.courses.all().find((c) => c.studio?.projectId?.toLowerCase() === pid.toLowerCase())?.studio?.dir);
    const ffmpeg = o.paths.ffmpeg ?? studioFfmpeg(o.paths.studioExe);
    this.probe = o.engine?.probe ?? ((file) => probeSeconds(ffmpeg, file));
    // The SYRA mark on every lesson: the app's own logo (built into web/dist; in development, web/public).
    const logo = [join(o.paths.webDist, "logo.png"), join(o.paths.webDist, "..", "public", "logo.png")].find((f) => existsSync(f)) ?? join(o.paths.webDist, "logo.png");
    this.engine = new CourseEngine({
      courses: this.courses,
      studio: this.studio,
      writer: this.writer,
      skills: this.skills,
      settings: () => this.settings.get(),
      paths: this.paths,
      joinVoice: o.engine?.joinVoice ?? ((parts, out) => joinVoice(ffmpeg, parts, out)),
      probe: o.engine?.probe ?? ((file) => probeSeconds(ffmpeg, file)),
      download: o.engine?.download ?? download,
      logoFile: o.engine?.logoFile ?? logo,
    });
    this.workers = new WorkerManager({
      engine: this.engine,
      settings: () => this.settings.get(),
      dataDir: o.paths.dataDir,
      port: () => this.serverPort || this.settings.get().port,
      token: () => this.mcpToken,
      ...o.workers,
    });
  }

  async init(): Promise<void> {
    await mkdir(this.paths.dataDir, { recursive: true });
    await this.moveLegacyData();
    await this.settings.load();
    await this.skills.load();
    await this.store.loadAll();
    await this.courses.loadAll();
    const file = join(this.paths.dataDir, "mcp-token");
    try {
      this.mcpToken = (await readFile(file, "utf8")).trim();
    } catch {
      this.mcpToken = randomBytes(32).toString("hex");
      await writeFile(file, this.mcpToken);
    }
  }

  /**
   * Once, on a PC that used the old AppData folder: copy its token (so Claude's existing connection keeps working),
   * settings, added skills and uploads into the data folder. The old folder is left as it was.
   */
  private async moveLegacyData(): Promise<void> {
    const old = this.paths.legacyDataDir;
    if (!old || existsSync(join(this.paths.dataDir, "mcp-token")) || !existsSync(join(old, "mcp-token"))) return;
    for (const name of ["mcp-token", "settings.json", "skills", "uploads"]) {
      if (existsSync(join(old, name))) await cp(join(old, name), join(this.paths.dataDir, name), { recursive: true, force: false, errorOnExist: false });
    }
    console.log(`Moved SYRA Creative Flow's settings, token and skills from ${old} to ${this.paths.dataDir}.`);
  }

  /**
   * Sets up the user's Claude (installed app only): installs the shipped skills that are missing, then connects Claude
   * to this app and to Google Flow when it isn't yet. Runs in the background at start; never blocks the app.
   */
  async runSetup(port: number): Promise<void> {
    if (!this.setupOptions) return;
    const out: NonNullable<App["setupResult"]> = { at: new Date().toISOString() };
    if (this.paths.skillsLibraryDir) {
      out.skills = await installLibrary(this.paths.skillsLibraryDir, this.paths.claudeSkillsDir, [this.paths.userSkillsDir]);
      if (out.skills.installed.length || out.skills.updated.length) await this.skills.load();
    }
    out.claude = await setupClaude({ claudeExe: findClaude(this.settings.get().workers.claudePath), url: `http://127.0.0.1:${port}`, token: this.mcpToken, googleFlow: this.setupOptions.googleFlow });
    this.setupResult = out;
    const s = out.skills;
    console.log(`Setup: skills ${s ? `${s.installed.length} installed, ${s.updated.length} updated, ${s.kept.length} kept` : "none shipped"}; Claude ${out.claude.claude}, SYRA Creative Flow MCP ${out.claude.flow}, Google Flow MCP ${out.claude.googleFlow}${[...(s?.problems ?? []), ...out.claude.problems].map((p) => `; ${p}`).join("")}`);
  }

  /** The bearer token Claude's MCP connection must send (local only; it is not an API key). */
  checkMcpToken(header: string | undefined): boolean {
    const given = Buffer.from((header ?? "").replace(/^Bearer\s+/i, ""));
    const same = (t: string) => given.length === Buffer.byteLength(t) && timingSafeEqual(given, Buffer.from(t));
    if (same(this.mcpToken)) return true;
    // The token file is the truth: if it changed since start-up (re-connected Claude, restored file), follow it.
    try {
      const onDisk = readFileSync(join(this.paths.dataDir, "mcp-token"), "utf8").trim();
      if (onDisk && onDisk !== this.mcpToken) {
        this.mcpToken = onDisk;
        return same(onDisk);
      }
    } catch {
      /* keep the one in memory */
    }
    return false;
  }

  /** The one command that connects Claude Code (and the Claude desktop app's Code tab) to SYRA Creative Flow. */
  connectCommand(): string {
    return `claude mcp add --scope user --transport http syra-creative-flow http://127.0.0.1:${this.settings.get().port}/mcp --header "Authorization: Bearer ${this.mcpToken}"`;
  }

  async status() {
    if (this.studio.state !== "connected") await this.studio.connect();
    const seen = this.tracker.directorSeenAt();
    return {
      studio: this.studio.state === "connected" ? "connected" : this.studio.state === "needs_update" ? "needs_update" : this.studio.state === "unknown" ? "unknown" : "not_running",
      studioVersion: this.studio.info?.version,
      studioMessage: this.studio.state === "connected" ? undefined : this.studio.lastError ?? undefined,
      director: seen && Date.now() - seen < PRESENT_MS ? "ready" : "missing",
      directorSeenAt: seen ? new Date(seen).toISOString() : undefined,
      voice: "ready",
      voiceProvider: { fish: "Fish Audio (connector)", "ai-studio": "Google AI Studio (browser)", own: "Your own recording" }[this.settings.get().voiceRoute],
    };
  }

  /** Choices for the start screen: looks from SYRA Studio's library and sample scripts. Voices are Claude's to find. */
  async options() {
    let looks: { id: string; name: string; note: string; thumbnailUrl: string }[] = [];
    if ((await this.studio.connect()) === "connected") {
      try {
        const r = await this.studio.call("list_styles", {}, 30_000);
        const list: any[] = Array.isArray(r.json) ? r.json : (r.json?.styles ?? r.json?.cards ?? []);
        looks = list.slice(0, 400).map((c) => ({
          id: String(c.id),
          name: String(c.name ?? c.id),
          note: String(c.look ?? c.suits ?? "").slice(0, 110),
          thumbnailUrl: `/api/styles/${encodeURIComponent(String(c.id))}/thumbnail`,
          // Every word on the look's info card, for the picker's search.
          keywords: Object.values(c as Record<string, unknown>)
            .flatMap((v) => (typeof v === "string" ? [v] : Array.isArray(v) ? v.filter((x) => typeof x === "string") : []))
            .join(" ")
            .toLowerCase()
            .slice(0, 600),
        }));
      } catch {
        looks = [];
      }
    }
    const voices = [
      { id: "fish", name: "Fish Audio", description: "The agent picks a voice that fits the script through your Fish Audio connector" },
      { id: "ai-studio", name: "Google AI Studio", description: "The agent makes the voice in AI Studio in your browser" },
    ];
    return { looks, voices, sampleScripts: SAMPLE_SCRIPTS, skills: this.skillList() };
  }

  /** A style's thumbnail file, found through Studio's get_style. The route confines it to Studio's style libraries. */
  async styleThumbnail(id: string): Promise<string> {
    const known = this.thumbnails.get(id);
    if (known) return known;
    const r = await this.studio.call("get_style", { id }, 30_000);
    const sample: string | undefined = r.json?.samplePath ?? r.json?.sourcePath;
    if (!sample) throw new Error("no thumbnail");
    const file = join(r.json?.samplePath ? join(sample, "..") : join(sample, "..", ".."), "thumbnail.jpg");
    this.thumbnails.set(id, file);
    return file;
  }
  /** Look id → its thumbnail file, so scrolling the picker asks SYRA Studio once per look. */
  private readonly thumbnails = new Map<string, string>();

  async settingsView() {
    return {
      settings: this.settings.get(),
      connectCommand: this.connectCommand(),
      directorSeenAt: this.tracker.directorSeenAt() ? new Date(this.tracker.directorSeenAt()!).toISOString() : null,
      skills: this.skillList(),
      skillProblems: this.skills.problems,
      setup: this.setupResult,
    };
  }

  /** Every installed skill as the app shows it. */
  skillList() {
    return this.skills.all().map((k) => ({
      id: k.id,
      title: k.title,
      description: k.description,
      category: k.category,
      version: k.version,
      on: k.on,
      source: k.source,
      always: k.always,
      use: useKeys(k.appliesTo),
      hasFiles: k.hasFiles,
    }));
  }

  /** The Skills screen: every skill (built in, added in the app, and the person's Claude skills) and any problems. */
  async skillsView() {
    await this.skills.load();
    return {
      skills: this.skillList(),
      claudeSkillsDir: this.paths.claudeSkillsDir,
      addedDir: this.paths.userSkillsDir,
      uses: Object.entries(SKILL_USES).map(([id, u]) => ({ id, label: u.label })),
      problems: this.skills.problems,
      setup: this.setupResult?.skills ?? null,
    };
  }

  /** A skill written in the app: { title, description, instructions, use }. */
  async addSkill(body: unknown): Promise<{ id: string }> {
    return { id: await this.skillManager.create(AddSkill.parse(body)) };
  }

  async uploadSkill(name: string, data: Buffer, use: string | null): Promise<{ id: string }> {
    const keys = UseList.parse(use ? use.split(",").filter(Boolean) : undefined);
    return { id: await this.skillManager.addFromUpload(name, data, keys) };
  }

  async removeSkill(id: string): Promise<void> {
    await this.skillManager.remove(id);
    await this.setSkillDefault(id, false);
  }

  /**
   * Ticks a skill for every new video, or not. Built-in skills are on unless switched off; the person's own skills
   * (Claude or added) are off unless switched on.
   */
  async setSkillDefault(id: string, on: boolean): Promise<void> {
    const builtIn = this.skills.find(id)?.source === "built-in";
    const key = builtIn ? "disabledSkills" : "enabledSkills";
    const list = new Set(this.settings.get()[key]);
    if (on === !builtIn) list.add(id);
    else list.delete(id);
    await this.settings.update({ [key]: [...list] });
  }

  async updateSettings(patch: unknown): Promise<Settings> {
    return this.settings.update(SettingsSchema.pick({ approvals: true, voiceRoute: true, disabledSkills: true, enabledSkills: true }).partial().parse(patch));
  }

  /** Stages an upload until a production uses it. Only images, audio and plain text are accepted. */
  async upload(name: string, type: string, data: Buffer): Promise<{ id: string; name: string }> {
    const mime = type.split(";")[0]!.trim().toLowerCase();
    if (!UPLOAD_TYPES.test(mime)) throw new z.ZodError([{ code: "custom", path: ["file"], message: "Only PNG, JPEG or WebP images, WAV, MP3 or M4A audio, and plain text can be uploaded.", input: mime }]);
    const clean = decodeURIComponent(name).replace(/[^\p{L}\p{N}._ -]/gu, "_").replace(/^\.+/, "") || "file";
    // Long file names (e.g. images saved from the web) are shortened, keeping the extension, so the id stays well
    // inside what a production request accepts.
    const ext = (clean.match(/\.[\p{L}\p{N}]{1,8}$/u)?.[0] ?? "").toLowerCase();
    const safe = `${clean.slice(0, clean.length - ext.length).slice(0, 40).replace(/[ ._-]+$/, "") || "file"}${ext}`;
    const id = `${Date.now().toString(36)}-${safe}`;
    const dir = join(this.paths.dataDir, "uploads");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, id), data);
    return { id, name: safe };
  }

  /** From the app: a production prepared for Claude to claim. */
  createProduction(req: NewProductionRequest): Promise<string> {
    return this.tracker.prepare(req);
  }

  // ---------------------------------------------------------------- bulk production (docs/03-bulk-production.md)

  /**
   * Reads course folders (only reads) and says what each holds: scripts (the default; the app makes the voice-overs) or
   * voice-overs (no scripts; each audio file is a lesson, measured with SYRA Studio's ffprobe when it is installed).
   */
  scanCourses(body: unknown) {
    const { folders, source } = z.object({ folders: z.array(z.string().trim().min(1).max(1000)).min(1, "Add a folder first.").max(40), source: z.enum(["scripts", "voiceovers"]).default("scripts") }).parse(body);
    return source === "voiceovers" ? scanVoiceFolders(folders, this.probe) : scanFolders(folders);
  }

  /** A folder of the team's own voice-overs, matched to a course's lessons (only reads). */
  scanVoices(body: unknown) {
    const { folder, lessons } = z.object({ folder: z.string().trim().min(1, "Choose the voice-over folder.").max(1000), lessons: z.array(z.object({ file: z.string().max(1000), title: z.string().max(200) })).min(1).max(80) }).parse(body);
    return scanVoices(folder, lessons);
  }

  /** Creates a batch of courses from the New batch screen. */
  async createBatch(body: unknown) {
    try {
      const batch = await createBatch({ courses: this.courses }, body);
      this.engine.kick(); // its courses start now
      return batch;
    } catch (e) {
      if (e instanceof BatchError) throw new z.ZodError([{ code: "custom", path: [], message: e.message, input: undefined }]);
      throw e;
    }
  }

  coursesView() {
    const courses = this.courses.summaries().map((s) => {
      const c = this.courses.get(s.id);
      const checkpoints = c ? this.engine.checkpoints(c) : [];
      return checkpoints.length ? { ...s, checkpoints } : s;
    });
    return { batches: this.courses.allBatches(), courses, workers: this.workers.view(), studio: this.engine.studioMissing ? "waiting" : "ok" };
  }

  /** The course page's live side: who works on the course now, what happened (plain words) and the choices made. */
  async courseActivity(id: string): Promise<CourseActivity | undefined> {
    const c = this.courses.get(id);
    if (!c) return undefined;
    const tasks = new Map((c.tasks ?? []).map((t) => [t.id, t]));
    const lessonOf = (taskId?: string) => tasks.get(String(taskId))?.lesson ?? (Number(String(taskId).match(/:L(\d\d)-/)?.[1]) || undefined);
    const title = (taskId?: string) => tasks.get(String(taskId))?.title ?? "a step";
    const codes = (ns: unknown) => (Array.isArray(ns) ? ns.map((n) => `L${String(n).padStart(2, "0")}`).join(", ") : "");
    const activity: CourseActivity["activity"] = [];
    const decisions: CourseActivity["decisions"] = [];
    for (const e of await this.courses.events(id)) {
      const d = e.data ?? {};
      let text: string | undefined;
      switch (e.type) {
        case "course.started": text = "The course started."; break;
        case "course.paused": text = "You paused the course."; break;
        case "course.resumed": text = "You resumed the course."; break;
        case "course.retried": text = "You pressed Try again."; break;
        case "task.leased": text = `${sessionLabel(String(d.worker ?? ""))} started: ${title(d.task)}`; break;
        case "task.done": text = `Done: ${title(d.task)}`; break;
        case "task.failed_by_worker": text = `${title(d.task)} stopped: ${String(d.message ?? "").slice(0, 300)}`; break;
        case "task.error": text = d.message === undefined ? undefined : `${title(d.task)} didn't work: ${String(d.message).slice(0, 300)}`; break;
        case "voice.approved": text = `You approved the voice of ${codes(d.lessons)}.`; break;
        case "voice.redo": text = `You asked for L${String(d.lesson).padStart(2, "0")}'s voice again: “${String(d.note ?? "").slice(0, 200)}”`; break;
        case "checkpoint.approved": text = d.which === "frame" ? "You approved the course frame." : "You approved the sample: the lessons are designed now."; break;
        case "checkpoint.revised": text = `You sent the ${d.which === "frame" ? "course frame" : "sample"} back: “${String(d.note ?? "").slice(0, 200)}”`; break;
        case "decision":
          decisions.push({ at: e.at, topic: String(d.topic ?? ""), choice: String(d.choice ?? ""), reason: String(d.reason ?? ""), ...(lessonOf(d.task) ? { lesson: lessonOf(d.task) } : {}) });
          text = `Decided: ${String(d.topic ?? "")}`;
          break;
      }
      if (text) activity.push({ at: e.at, text, ...(lessonOf(d.task) ? { lesson: lessonOf(d.task) } : {}) });
    }
    const working = (c.tasks ?? [])
      .filter((t) => t.status === "leased" && t.lease)
      .map((t) => ({ worker: t.lease!.worker, task: t.title, ...(t.lesson ? { lesson: t.lesson } : {}), ...(t.lease!.since ? { since: t.lease!.since } : {}) }));
    return {
      working,
      activity: activity.reverse().slice(0, 60),
      decisions: decisions.reverse(),
      sessions: this.workers.view().sessions.filter((s) => s.courseId === id),
      checkpoints: this.engine.checkpoints(c),
    };
  }

  /** Opens the course's SYRA Studio project in a window, for the team to look or edit. */
  async openCourseInStudio(id: string): Promise<void> {
    const pid = this.courses.get(id)?.studio?.projectId;
    if (!pid) throw new WorkError("This course has no SYRA Studio project yet.");
    await this.writer.ensureOpen(pid);
  }

  /**
   * How many Claude sessions may run at once (0 = none: the team starts sessions by hand; `auto`: as many as this PC's
   * memory holds).
   */
  async setWorkers(body: unknown) {
    const b = z.union([z.object({ auto: z.literal(true) }), z.object({ max: z.number().int().min(0, "At least 0.").max(MAX_SESSIONS, `At most ${MAX_SESSIONS} sessions at once.`) })]).parse(body);
    const { sessions: _old, ...rest } = this.settings.get().workers;
    await this.settings.update({ workers: "auto" in b ? rest : { ...rest, sessions: b.max } });
    void this.workers.check();
    return this.workers.view();
  }

  /** The team's answer to the course frame or the sample: approved, or notes for the master session. */
  async answerCheckpoint(id: string, which: string, body: unknown): Promise<void> {
    const w = z.enum(["frame", "sample", "course"]).parse(which);
    const a = z.union([z.object({ ok: z.literal(true) }), z.object({ redo: z.string().trim().min(1, "Say what to change.").max(1500) })]).parse(body);
    // "course": the frame and the sample, reviewed together (owner, 2026-12-02). Approving approves whichever of them
    // waits; notes go to the frame while it waits (it remakes the sample too), else to the sample.
    if (w === "course") {
      const c = this.courses.get(id);
      if (!c) throw new WorkError(`There is no course ${id}.`);
      const ready = this.engine.checkpoints(c).filter((x) => x.state === "ready").map((x) => x.kind);
      if (!ready.length) throw new WorkError("The course's frame and sample aren't waiting for your approval.");
      if ("ok" in a) for (const k of ready) await this.engine.approveCheckpoint(id, k);
      else await this.engine.reviseCheckpoint(id, ready.includes("frame") ? "frame" : "sample", a.redo);
      return;
    }
    if ("ok" in a) await this.engine.approveCheckpoint(id, w);
    else await this.engine.reviseCheckpoint(id, w, a.redo);
  }

  /** The Courses screen's extras: saved themes and the folder picker (look, voice and skills come with /api/options, as on the start screen). */
  bulkOptions() {
    const s = this.settings.get();
    return { themes: s.themes, canPickFolders: !!this.pickFolders, coursesFolder: s.coursesFolder };
  }

  async saveTheme(body: unknown): Promise<SavedTheme> {
    const t = SaveTheme.parse(body);
    const others = this.settings.get().themes.filter((x) => x.name.toLowerCase() !== t.name.toLowerCase());
    await this.settings.update({ themes: [...others, t] });
    return t;
  }

  async removeTheme(name: string): Promise<void> {
    await this.settings.update({ themes: this.settings.get().themes.filter((t) => t.name !== name) });
  }
}

/** A session's name in the app's words: "The master session", "L03's session", or another agent by its name. */
function sessionLabel(worker: string): string {
  const p = parseSession(worker);
  if (!p) return `An agent (${worker})`;
  return p.role === "master" ? "The master session" : `L${String(p.lesson).padStart(2, "0")}'s session`;
}
