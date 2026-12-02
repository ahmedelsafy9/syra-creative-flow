// Courses from voice-overs only (owner, 2026-12-02: "providing VOs, no need for the scripts"): a folder of audio files is
// a course, each file a lesson; the course records nothing and listens to nothing; each lesson's transcription becomes
// its script, and the course is planned once every lesson is transcribed.

import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { App } from "../src/app.ts";
import { scanVoiceFolders } from "../src/courses/intake.ts";
import { StudioClient, type StudioResult, type StudioState } from "../src/studio/client.ts";

const ok = (json: unknown): StudioResult => ({ json, text: JSON.stringify(json), images: [] });

/** A stand-in SYRA Studio: enough to set the course up, bring the voice-overs in and transcribe them. */
class FakeStudio extends StudioClient {
  constructor(private readonly root: string) {
    super("unused");
  }
  override async connect(): Promise<StudioState> {
    this.state = "connected";
    return this.state;
  }
  override async call(name: string, args: any = {}): Promise<StudioResult> {
    switch (name) {
      case "create_project": {
        const dir = join(this.root, args.title);
        await mkdir(dir, { recursive: true });
        return ok({ projectId: args.title, dir });
      }
      case "list_open_projects":
        return ok({ projects: [] });
      case "open_project":
        return ok({ projectId: basename(args.path), dir: args.path });
      case "import_media":
        return ok({ imported: args.paths.map((p: string) => ({ path: `media/${basename(p)}` })) });
      case "get_style":
        return ok({ id: args.id, design: "# Look" });
      case "transcribe":
        return ok({ job: "t" });
      case "job_status":
        return ok({ status: "complete" });
      case "get_transcript": {
        // Each lesson's recording says its own words.
        const words = String(args.mediaId).includes("L02") ? "Second lesson , keep every email short ." : "Welcome to clear emails , lead with the point .";
        return ok({ words: words.split(" ").map((text, i) => ({ text, start: i * 0.5, end: i * 0.5 + 0.4 })) });
      }
      default:
        return ok({});
    }
  }
}

let root: string;
let app: App;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "flow-vo-courses-"));
  const dataDir = join(root, "data");
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, "settings.json"), JSON.stringify({ productionsFolder: join(root, "p"), coursesFolder: join(root, "courses"), workers: { max: 0, sessions: 0 } }));
  app = new App({
    paths: { dataDir, skillsDir: resolve(fileURLToPath(new URL(".", import.meta.url)), "../../skills"), userSkillsDir: join(root, "a"), claudeSkillsDir: join(root, "cl"), webDist: join(root, "w"), studioTokenFile: join(root, "t"), studioExe: join(root, "x.exe") },
    studio: new FakeStudio(join(root, "projects")),
    engine: { joinVoice: async (_parts, out) => (await writeFile(out, "wav"), 5), probe: async () => 42.5, logoFile: join(root, "logo.png") },
  });
  await app.init();
});
afterAll(() => app.engine.stop());

async function folder(path: string, files: Record<string, string>): Promise<string> {
  await mkdir(path, { recursive: true });
  for (const [f, text] of Object.entries(files)) await writeFile(join(path, f), text);
  return path;
}

describe("a course from voice-overs only", () => {
  it("reads each audio file as a lesson, in number order, with its length; scripts aren't needed", async () => {
    const dir = await folder(join(root, "in", "Clear Emails"), { "Lesson 2 - Keep it short.mp3": "x", "Lesson 1 - Lead with the point.wav": "x", "Course overview.txt": "What this course is about.", "draft notes.txt": "not used" });
    const [scan] = await scanVoiceFolders([dir], async () => 42.5);
    expect(scan).toMatchObject({ source: "voiceovers", title: "Clear Emails", errors: [] });
    expect(scan!.lessons.map((l) => [l.title, l.durationSec, l.voiceFile === l.file])).toEqual([
      ["Lead with the point", 42.5, true],
      ["Keep it short", 42.5, true],
    ]);
    expect(scan!.overview?.file).toMatch(/Course overview\.txt$/);
    expect(scan!.warnings).toEqual([expect.stringMatching(/1 other file in the folder was left out .*no scripts are needed/)]);
    // A folder of course folders adds each one; a folder with no audio says so.
    await folder(join(root, "in2", "A"), { "01.wav": "x" });
    await folder(join(root, "in2", "B"), { "01.m4a": "x", "02.m4a": "x" });
    expect((await scanVoiceFolders([join(root, "in2")])).map((c) => [c.title, c.lessons.length])).toEqual([["A", 1], ["B", 2]]);
    expect((await scanVoiceFolders([join(root, "in", "nothing")]))[0]!.errors[0]).toMatch(/There is no folder/);
  });

  it("makes the course with the team's voice, nothing recorded or listened to, and plans it after every transcription", async () => {
    const dir = join(root, "in", "Clear Emails");
    const [scan] = await app.scanCourses({ folders: [dir], source: "voiceovers" });
    const batch = await app.createBatch({ courses: [{ folder: dir, title: "Clear Emails", source: "voiceovers", lessonFiles: scan!.lessons.map((l) => l.file) }], picks: { lookId: "flat", voice: "fish", aspect: "16:9", theme: { primary: "#2D6CDF", secondary: "#F5B041" }, listenFirst: true } });
    const id = batch.courseIds[0]!;
    const c0 = app.courses.get(id)!;
    expect(c0).toMatchObject({ source: "voiceovers", picks: { voice: "own", listenFirst: false }, voice: { provider: "own" } });
    expect(c0.lessons.map((l) => [l.code, l.title, l.words])).toEqual([["L01", "Lead with the point", 0], ["L02", "Keep it short", 0]]);
    // The recordings are copied into the course, never changed.
    for (const l of c0.lessons) expect(existsSync(join(app.courses.dir(id), l.voiceParts![0]!))).toBe(true);

    await app.engine.start();
    for (let i = 0; i < 100 && app.courses.get(id)!.tasks?.find((t) => t.kind === "course_plan")?.status !== "ready"; i++) {
      await app.engine.tick();
      await new Promise((r) => setTimeout(r, 30));
    }
    const c = app.courses.get(id)!;
    const kinds = new Set(c.tasks!.map((t) => t.kind));
    expect(kinds.has("lesson_voice") || kinds.has("voice_listen") || kinds.has("course_voice")).toBe(false);
    // The plan waited for every lesson's transcription, and each transcription became that lesson's script.
    const plan = c.tasks!.find((t) => t.kind === "course_plan")!;
    expect(plan.deps).toEqual([`${id}:L01-transcribe`, `${id}:L02-transcribe`]);
    expect(plan.status).toBe("ready");
    expect(await readFile(join(app.courses.dir(id), "scripts", "L02.txt"), "utf8")).toBe("Second lesson, keep every email short.");
    expect(c.lessons.map((l) => l.words)).toEqual([8, 6]);
    expect(c.language).toBe("en");
    // The plan's card has every lesson's text, and says where it came from.
    const card = await app.engine.work(`${id}.master`, 0);
    if (card.kind !== "card") throw new Error("no plan card");
    expect(card.card).toMatch(/made from the team's own voice-overs, with no scripts/);
    expect(card.card).toMatch(/### Lesson 1: Lead with the point\nWelcome to clear emails, lead with the point\./);
  });
});
