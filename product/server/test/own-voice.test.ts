// Courses with the team's own voice-overs: a folder of them is matched to the lessons, the course copies them in and
// makes no voice of its own. Also: a course whose Studio project already exists opens it rather than stopping.

import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startHttp } from "../src/api/http.ts";
import { App } from "../src/app.ts";
import { scanCourse, scanVoices } from "../src/courses/intake.ts";
import { existingProjectsFolder } from "../src/courses/engine.ts";
import { StudioClient, type StudioState } from "../src/studio/client.ts";

class NoStudio extends StudioClient {
  constructor() {
    super("unused");
  }
  override async connect(): Promise<StudioState> {
    this.state = "not_running";
    return this.state;
  }
}

const SCRIPT = "A clear email starts with its point. Put the one thing you need in the first line, then give a deadline that is easy to keep.";
let root: string;

async function folder(name: string, files: Record<string, string>): Promise<string> {
  const dir = join(root, name);
  await mkdir(dir, { recursive: true });
  for (const [f, text] of Object.entries(files)) await writeFile(join(dir, f), text);
  return dir;
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "flow-own-voice-"));
});

describe("matching a folder of voice-overs to the lessons", () => {
  it("matches by lesson number (any spelling, Arabic digits too) and reports leftovers and gaps", async () => {
    const scripts = await folder("numbers", { "Lesson 01 - Intro.txt": SCRIPT, "Lesson 02 - Deadlines.txt": SCRIPT, "Lesson 03 - Tone.txt": SCRIPT });
    const scan = await scanCourse(scripts);
    const vo = await folder("numbers-vo", { "L1 intro take2.mp3": "x", "٠٢ - deadlines.wav": "x", "bloopers.m4a": "x" });
    const v = await scanVoices(vo, scan.lessons);
    expect(v.errors).toEqual([]);
    expect(v.pairs[scan.lessons[0]!.file]).toBe(join(vo, "L1 intro take2.mp3"));
    expect(v.pairs[scan.lessons[1]!.file]).toBe(join(vo, "٠٢ - deadlines.wav"));
    expect(v.missing).toEqual([scan.lessons[2]!.file]);
    expect(v.unmatched).toEqual(["bloopers.m4a"]);
  });

  it("matches by title when there are no numbers, and in order only as a last resort", async () => {
    const byTitle = await folder("titles", { "Intro.txt": SCRIPT, "Wrap up.txt": SCRIPT });
    const st = await scanCourse(byTitle);
    const vt = await scanVoices(await folder("titles-vo", { "wrap-up.wav": "x", "INTRO.mp3": "x" }), st.lessons);
    expect(Object.values(vt.pairs).map((p) => p.split(/[\\/]/).pop()).sort()).toEqual(["INTRO.mp3", "wrap-up.wav"]);
    expect(vt.pairs[st.lessons.find((l) => l.title === "Intro")!.file]).toMatch(/INTRO\.mp3$/);
    const inOrder = await scanVoices(await folder("order-vo", { "take a.wav": "x", "take b.wav": "x" }), st.lessons);
    expect(Object.keys(inOrder.pairs)).toHaveLength(2);
    expect(inOrder.missing).toEqual([]);
    expect((await scanVoices(join(root, "nowhere"), st.lessons)).errors[0]).toMatch(/There is no folder/);
  });

  it("finds voice-overs beside the scripts by itself", async () => {
    const both = await folder("together", { "01 Intro.txt": SCRIPT, "02 Deadlines.txt": SCRIPT, "01 Intro.wav": "x", "02 Deadlines.mp3": "x" });
    const scan = await scanCourse(both);
    expect(scan.lessons.map((l) => l.voiceFile?.split(/[\\/]/).pop())).toEqual(["01 Intro.wav", "02 Deadlines.mp3"]);
    expect(scan.warnings.join(" ")).toMatch(/2 of 2 lessons have a voice-over/);
    expect(scan.warnings.join(" ")).not.toMatch(/left out/);
  });
});

describe("a course made with the team's own voice-overs", () => {
  let app: App;
  let server: Server;
  let base: string;
  const post = async (path: string, body: unknown) => {
    const r = await fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json()) as any };
  };

  beforeAll(async () => {
    const dataDir = join(root, "data");
    await mkdir(dataDir, { recursive: true });
    await writeFile(join(dataDir, "settings.json"), JSON.stringify({ productionsFolder: join(root, "productions"), coursesFolder: join(root, "courses"), workers: { max: 0 } }));
    const skillsDir = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../skills");
    app = new App({ paths: { dataDir, skillsDir, userSkillsDir: join(root, "added"), claudeSkillsDir: join(root, "claude"), webDist: join(root, "web"), studioTokenFile: join(root, "t"), studioExe: join(root, "x.exe") }, studio: new NoStudio() });
    await app.init();
    server = await startHttp(app, 0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());

  it("copies each lesson's voice-over in and makes no voice, and refuses a lesson without one", async () => {
    const scripts = await folder("course", { "Lesson 1 - Intro.txt": SCRIPT, "Lesson 2 - Deadlines.txt": SCRIPT });
    const vo = await folder("course-vo", { "1.mp3": "MP3-one", "2.m4a": "M4A-two" });
    const scan = (await post("/api/courses/scan", { folders: [scripts] })).body.courses[0];
    const v = (await post("/api/courses/scan-voices", { folder: vo, lessons: scan.lessons.map((l: any) => ({ file: l.file, title: l.title })) })).body;
    expect(Object.keys(v.pairs)).toHaveLength(2);
    const picks = { lookId: "flat-vector", voice: "own", aspect: "16:9", theme: { primary: "#2D6CDF", secondary: "#F5B041" }, listenFirst: false };

    // A lesson without its voice-over is refused before anything is made.
    const first = scan.lessons[0].file;
    const missing = await post("/api/batches", { courses: [{ folder: scripts, title: "Emails", lessonFiles: scan.lessons.map((l: any) => l.file), voiceFiles: { [first]: v.pairs[first] } }], picks });
    expect(missing.body.error).toMatch(/"Deadlines" has no voice-over/);

    const made = await post("/api/batches", { courses: [{ folder: scripts, title: "Emails", lessonFiles: scan.lessons.map((l: any) => l.file), voiceFiles: v.pairs }], picks });
    expect(made.status).toBe(201);
    const id = made.body.batch.courseIds[0];
    let c: any;
    for (let i = 0; i < 100 && !c?.tasks; i++) {
      if (i) await new Promise((r) => setTimeout(r, 50));
      c = await (await fetch(`${base}/api/courses/${id}`)).json();
    }
    expect(c.voice).toMatchObject({ provider: "own", name: "Your own voice-overs" });
    // No voice is chosen or recorded: each lesson starts by preparing its own voice-over.
    expect(c.tasks.some((t: any) => t.kind === "course_voice" || t.kind === "lesson_voice")).toBe(false);
    expect(c.tasks.find((t: any) => t.id === `${id}:L01-join`)).toMatchObject({ deps: [], title: "L01: prepare your voice-over" });
    expect(c.lessons.map((l: any) => l.voiceParts)).toEqual([["lessons/L01/own-voice.mp3"], ["lessons/L02/own-voice.m4a"]]);
    const dir = join(root, "courses", id);
    expect(await readFile(join(dir, "lessons", "L02", "own-voice.m4a"), "utf8")).toBe("M4A-two");
    // Once a voice-over is prepared the lesson reads "in SYRA Studio" (nothing is being recorded).
    const { settle } = await import("../src/courses/engine.ts");
    const x = structuredClone(app.courses.get(id)!);
    for (const t of x.tasks!) if (t.kind === "voice_join") t.status = "done";
    settle(x);
    expect(x.lessons.map((l) => l.state)).toEqual(["in_studio", "in_studio"]);
    // The team's files stay where they were.
    expect(existsSync(join(vo, "1.mp3"))).toBe(true);
  });
});

describe("a course whose Studio project is already there", () => {
  it("reads the projects folder from Studio's answer, so the project is opened instead", () => {
    expect(existingProjectsFolder('A folder called "BK-RET-04 · course rfsw" already exists in C:\\SYRA\\Projects. Pick another name, or open that project with open_project.')).toBe("C:\\SYRA\\Projects");
    expect(existingProjectsFolder("SYRA Studio stopped answering")).toBeUndefined();
  });
});
