// The Flow Server's parts, put together once. Claude is the Director (docs/02-claude-as-director.md): this server keeps
// productions, hands Claude task cards over MCP, shows everything live in the app, and holds no API keys.

import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { NewProductionRequest } from "@syra-flow/shared";
import type { Paths } from "./config/paths.ts";
import { SettingsSchema, SettingsStore, type Settings } from "./config/settings.ts";
import { Tracker } from "./engine/tracker.ts";
import { SAMPLE_SCRIPTS } from "./samples.ts";
import { SkillCatalog } from "./skills/catalog.ts";
import { SKILL_USES, SkillManager, UseList, useKeys } from "./skills/manage.ts";
import { StudioClient } from "./studio/client.ts";
import { ProductionStore } from "./store/productionStore.ts";

const UPLOAD_TYPES = /^(image\/(png|jpeg|webp)|audio\/(wav|x-wav|wave|mpeg)|text\/plain)$/;
const AddSkill = z.object({
  from: z.literal("write").optional(),
  title: z.string().trim().min(2, "Give the skill a name.").max(80),
  description: z.string().trim().min(10, "Say in a sentence when Claude should use it.").max(600),
  instructions: z.string().trim().min(20, "Write the instructions Claude should follow.").max(100_000),
  use: UseList,
});

/** Claude counts as connected when it called within this long. */
const PRESENT_MS = 5 * 60_000;

export interface AppOptions {
  paths: Paths;
  studio?: StudioClient;
}

export class App {
  readonly paths: Paths;
  readonly settings: SettingsStore;
  readonly store: ProductionStore;
  readonly studio: StudioClient;
  readonly skills: SkillCatalog;
  readonly skillManager: SkillManager;
  readonly tracker: Tracker;
  private mcpToken = "";

  constructor(o: AppOptions) {
    this.paths = o.paths;
    this.settings = new SettingsStore(o.paths.dataDir);
    this.store = new ProductionStore(() => this.settings.get().productionsFolder);
    this.studio = o.studio ?? new StudioClient(o.paths.studioTokenFile);
    this.skills = new SkillCatalog([o.paths.skillsDir, o.paths.userSkillsDir, o.paths.claudeSkillsDir], () => ({ disabled: this.settings.get().disabledSkills, enabled: this.settings.get().enabledSkills }));
    this.skillManager = new SkillManager(this.skills);
    this.tracker = new Tracker({ store: this.store, skills: this.skills, studio: this.studio, settings: () => this.settings.get(), paths: this.paths });
  }

  async init(): Promise<void> {
    await mkdir(this.paths.dataDir, { recursive: true });
    await this.moveLegacyData();
    await this.settings.load();
    await this.skills.load();
    await this.store.loadAll();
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
      { id: "fish", name: "Fish Audio", description: "Claude picks an Arabic voice through your Fish Audio connector" },
      { id: "ai-studio", name: "Google AI Studio", description: "Claude makes the voice in AI Studio in your browser" },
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
    if (!UPLOAD_TYPES.test(mime)) throw new z.ZodError([{ code: "custom", path: ["file"], message: "Only PNG, JPEG or WebP images, WAV or MP3 audio, and plain text can be uploaded.", input: mime }]);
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
}
