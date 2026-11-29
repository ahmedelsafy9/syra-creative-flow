// Bulk production, step 2 (docs/03-bulk-production.md §3.1–3.2): reading course folders, making a batch, the API.

import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { strToU8, zipSync } from "fflate";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { themeHints, themeTokens, normalizeHex, contrast } from "@syra-flow/shared";
import { startHttp } from "../src/api/http.ts";
import { App } from "../src/app.ts";
import { cleanTitle, decodeText, detectLanguage, docxText, scanFolders } from "../src/courses/intake.ts";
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

const AR = "في الدرس ده هنتكلم عن إزاي تتكلم قدام الناس بثقة، وإزاي صوتك يوصل لآخر القاعة من غير ما تزعق. ".repeat(4);
const EN = "In this lesson we look at how to speak to a room with confidence, and how your voice carries without shouting. ".repeat(4);

function docx(paragraphs: string[]): Uint8Array {
  const body = paragraphs.map((p) => `<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr><w:r><w:t xml:space="preserve">${p.replace(/&/g, "&amp;")}</w:t></w:r></w:p>`).join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="x"><w:body>${body}</w:body></w:document>`;
  return zipSync({ "word/document.xml": strToU8(xml), "[Content_Types].xml": strToU8("<Types/>") });
}

let root: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "flow-courses-"));
  // A parent folder with two courses.
  const a = join(root, "parent", "Public Speaking");
  await mkdir(a, { recursive: true });
  await writeFile(join(a, "Lesson 2 - Projection.txt"), EN);
  await writeFile(join(a, "Lesson 10 - Closing.txt"), EN);
  await writeFile(join(a, "Lesson 1 - Why it matters.md"), `# Why it matters\n\n${EN}`);
  await writeFile(join(a, "Course overview.txt"), "What this course promises: " + EN);
  await writeFile(join(a, "handout.pdf"), "%PDF-1.4");
  await writeFile(join(a, "music.mp3"), "x");
  const b = join(root, "parent", "التسويق");
  await mkdir(b, { recursive: true });
  await writeFile(join(b, "الدرس ٢.docx"), docx(["مقدمة", AR]));
  // UTF-16 with a BOM, as Notepad saves "Unicode".
  await writeFile(join(b, "الدرس ١.txt"), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(AR, "utf16le")]));
  await mkdir(join(root, "empty"), { recursive: true });
});

describe("reading course folders", () => {
  it("finds the courses under a parent folder, in lesson order, with the overview set apart", async () => {
    const scans = await scanFolders([join(root, "parent")]);
    expect(scans.map((s) => s.title)).toEqual(["Public Speaking", "التسويق"]);
    const ps = scans[0]!;
    expect(ps.lessons.map((l) => l.title)).toEqual(["Why it matters", "Projection", "Closing"]);
    expect(ps.lessons.map((l) => l.code)).toEqual(["L01", "L02", "L03"]);
    expect(ps.overview?.file).toMatch(/Course overview\.txt$/);
    expect(ps.language).toBe("en");
    expect(ps.warnings.join(" ")).toMatch(/handout\.pdf: PDF isn't read yet/);
    // An audio file that is no lesson's voice-over is said plainly, not used.
    expect(ps.warnings.join(" ")).toMatch(/1 audio file not used: no lesson matches its name \(music\.mp3\)/);
    expect(ps.lessons.some((l) => l.voiceFile)).toBe(false);
    expect(ps.errors).toEqual([]);
  });

  it("reads .docx and UTF-16 Arabic, and sorts Arabic-Indic numbers", async () => {
    const [ar] = await scanFolders([join(root, "parent", "التسويق")]);
    expect(ar!.lessons.map((l) => l.file.split(/[\\/]/).pop())).toEqual(["الدرس ١.txt", "الدرس ٢.docx"]);
    expect(ar!.language).toBe("ar");
    expect(ar!.lessons[0]!.words).toBeGreaterThan(40);
    // A file named only "Lesson N" takes its title from the script's first line.
    expect(ar!.lessons[1]!.title).toBe("مقدمة");
  });

  it("says plainly when a folder is missing or has no scripts", async () => {
    const [missing, empty] = await scanFolders([join(root, "nope"), join(root, "empty")]);
    expect(missing!.errors[0]).toMatch(/There is no folder/);
    expect(empty!.errors[0]).toMatch(/No scripts/);
  });

  it("cleans titles and detects language", () => {
    expect(cleanTitle("03 - Projection_without shouting")).toBe("Projection without shouting");
    expect(cleanTitle("L03")).toBe("");
    expect(cleanTitle("V1.2 Body language")).toBe("Body language");
    expect(cleanTitle("الدرس ٣: الصوت")).toBe("الصوت");
    expect(detectLanguage(AR)).toBe("ar");
    expect(detectLanguage(EN)).toBe("en");
    expect(detectLanguage("الـ dashboard بتاعك فيه كل الـ metrics اللي محتاجها")).toBe("mixed");
    expect(docxText(docx(["One & two", "Three"]))).toBe("One & two\nThree");
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x68, 0x69]))).toBe("hi");
  });
});

describe("the theme", () => {
  it("normalises colours and derives the tokens", () => {
    expect(normalizeHex("f0468e")).toBe("#F0468E");
    expect(normalizeHex("#abc")).toBe("#AABBCC");
    expect(normalizeHex("pink")).toBeUndefined();
    const t = themeTokens({ primary: "#F0468E", secondary: "#5CC8C2" });
    expect(t.accent[0]).toBe("#F0468E");
    expect(t.support[0]).toBe("#5CC8C2");
    expect(t.accent).toHaveLength(5);
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 0);
  });

  it("warns about unreadable or look-alike colours", () => {
    expect(themeHints({ primary: "#F0468E", secondary: "#5CC8C2" })).toEqual([]);
    expect(themeHints({ primary: "#777777", secondary: "#787878" }).map((h) => h.color)).toContain("both");
    expect(themeHints({ primary: "#101820", secondary: "#5CC8C2" })[0]?.text).toMatch(/too dark/);
    expect(themeHints({ primary: "nope", secondary: "#5CC8C2" })[0]?.color).toBe("primary");
  });

});

describe("batches over the API", () => {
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
    await writeFile(join(dataDir, "settings.json"), JSON.stringify({ productionsFolder: join(root, "productions"), coursesFolder: join(root, "courses") }));
    const skillsDir = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../skills");
    app = new App({ paths: { dataDir, skillsDir, userSkillsDir: join(root, "added"), claudeSkillsDir: join(root, "claude"), webDist: join(root, "web"), studioTokenFile: join(root, "t"), studioExe: join(root, "x.exe") }, studio: new NoStudio() });
    await app.init();
    server = await startHttp(app, 0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());

  it("keeps saved themes", async () => {
    expect((await post("/api/themes", { name: "Soft Skills", primary: "f0468e", secondary: "#5CC8C2" })).body.primary).toBe("#F0468E");
    const bulk = (await (await fetch(`${base}/api/bulk`)).json()) as any;
    expect(bulk.themes[0].name).toBe("Soft Skills");
    expect(bulk.canPickFolders).toBe(false);
    expect((await post("/api/pick-folders", {})).status).toBe(501);
  });

  it("scans folders and makes a batch with the confirmed lesson order", async () => {
    const scan = await post("/api/courses/scan", { folders: [join(root, "parent")] });
    expect(scan.status).toBe(200);
    const [ps, ar] = scan.body.courses;
    // The start screen's choices (look, voice, format) plus the theme.
    const picks = { lookId: "flat-vector", lookName: "Flat vector", voice: "ai-studio", aspect: "9:16", theme: { primary: "#F0468E", secondary: "#5CC8C2" } };
    const made = await post("/api/batches", {
      courses: [
        // The team moved "Closing" first and left "Projection" out.
        { folder: ps.folder, title: "Public Speaking", lessonFiles: [ps.lessons[2].file, ps.lessons[0].file] },
        // Its own look, colours, direction and skills; nobody listens to its narrations first.
        { folder: ar.folder, title: ar.title, lessonFiles: ar.lessons.map((l: any) => l.file), picks: { lookId: "swiss-grid", lookName: "Swiss Grid", voice: "fish", aspect: "16:9", theme: { primary: "#2D6CDF", secondary: "#F5B041" }, directionPrompt: "هادي ودافي", skills: ["reels-auto"], listenFirst: false } },
      ],
      picks,
    });
    expect(made.status).toBe(201);
    expect(made.body.batch.courseIds).toHaveLength(2);
    const view = (await (await fetch(`${base}/api/courses`)).json()) as any;
    expect(view.batches[0].id).toBe(made.body.batch.id);
    let course: any;
    for (let i = 0; i < 100 && !course?.tasks; i++) {
      if (i) await new Promise((r) => setTimeout(r, 50));
      course = await (await fetch(`${base}/api/courses/${made.body.batch.courseIds[0]}`)).json();
    }
    expect(course.lessons.map((l: any) => [l.code, l.title, l.state])).toEqual([
      // The batch starts at once: each lesson's first step (its narration) is up for a worker.
      ["L01", "Closing", "waiting"],
      ["L02", "Why it matters", "waiting"],
    ]);
    expect(course.picks).toMatchObject({ voice: "ai-studio", aspect: "9:16" });
    // The course's voice is chosen once, before any lesson's narration.
    expect(course.tasks.find((t: any) => t.kind === "course_voice").status).toBe("ready");
    expect(course.tasks.find((t: any) => t.kind === "lesson_voice").deps).toContain(`${course.id}:voice`);
    expect(course.status).toBe("running");
    expect(course.tasks.find((t: any) => t.kind === "course_plan").status).toBe("ready");
    expect(course.overview.textFile).toBe("overview.txt");
    // The team listens to every narration before anything of the lesson goes into SYRA Studio.
    const listen = course.tasks.find((t: any) => t.id === `${course.id}:L01-listen`);
    expect(listen).toMatchObject({ kind: "voice_listen", by: "team", deps: [`${course.id}:L01-join`] });
    expect(course.tasks.find((t: any) => t.id === `${course.id}:L01-transcribe`).deps).toEqual([`${course.id}:L01-listen`, `${course.id}:setup`]);
    // Once approved, a lesson waiting for SYRA Studio reads "In SYRA Studio", not "Voice" again.
    const { settle } = await import("../src/courses/engine.ts");
    const approved = structuredClone(app.courses.get(course.id)!);
    for (const t of approved.tasks!) if (["course_voice", "lesson_voice", "voice_join", "voice_listen"].includes(t.kind) && t.lesson !== 2) t.status = "done";
    settle(approved);
    expect(approved.lessons.map((l) => l.state)).toEqual(["in_studio", "voice"]);
    // "All sound good" approves every voice waiting in the course, and only those.
    await app.courses.update(course.id, "test.voices_ready", (c) => {
      const x = structuredClone(c);
      for (const t of x.tasks!) if (t.kind === "voice_listen") t.status = "ready";
      return x;
    });
    expect((await post(`/api/courses/${course.id}/voice`, { ok: true })).body).toEqual({ approved: 2 });
    expect(app.courses.get(course.id)!.tasks!.filter((t) => t.kind === "voice_listen").map((t) => t.status)).toEqual(["done", "done"]);
    expect((await post(`/api/courses/${course.id}/voice`, { ok: true })).body).toEqual({ approved: 0 });
    await app.courses.update(course.id, "test.voices_back", (c) => {
      const x = structuredClone(c);
      for (const t of x.tasks!) if (t.kind === "voice_listen") t.status = "waiting";
      return x;
    });
    // There's nothing to listen to yet: "Sounds good" is refused plainly.
    expect((await post(`/api/courses/${course.id}/voice/1`, { ok: true })).body.error).toMatch(/isn't waiting to be listened to/);
    expect((await post(`/api/courses/${course.id}/voice/1`, { redo: "  " })).status).toBe(400);
    // The second course kept its own choices.
    // Courses start one after another: wait until the second one has its steps (a fast machine read it too early).
    let other: any;
    for (let i = 0; i < 100 && !other?.tasks; i++) {
      if (i) await new Promise((r) => setTimeout(r, 50));
      other = await (await fetch(`${base}/api/courses/${made.body.batch.courseIds[1]}`)).json();
    }
    expect(other.picks).toMatchObject({ lookId: "swiss-grid", theme: { primary: "#2D6CDF", secondary: "#F5B041" }, directionPrompt: "هادي ودافي", skills: ["reels-auto"], listenFirst: false });
    expect(other.tasks.some((t: any) => t.kind === "voice_listen")).toBe(false);
    expect(other.tasks.find((t: any) => t.id === `${other.id}:L01-transcribe`).deps).toEqual([`${other.id}:L01-join`, `${other.id}:setup`]);
    const dir = join(root, "courses", course.id);
    expect(await readFile(join(dir, "scripts", "L02.txt"), "utf8")).toMatch(/^# Why it matters/);
    expect(await readFile(join(dir, "overview.txt"), "utf8")).toMatch(/What this course promises/);
    // The store reads back what it wrote.
    await app.courses.loadAll();
    expect(app.courses.get(course.id)?.lessons).toHaveLength(2);
  });

  it("refuses a batch it can't make, before writing anything", async () => {
    const scan = await post("/api/courses/scan", { folders: [join(root, "parent", "Public Speaking")] });
    const ps = scan.body.courses[0];
    const before = app.courses.all().length;
    const foreign = await post("/api/batches", { courses: [{ folder: ps.folder, title: "X", lessonFiles: [join(root, "elsewhere.txt")] }], picks: { lookId: "a", voice: "fish", theme: { primary: "#F0468E", secondary: "#5CC8C2" } } });
    expect(foreign.body.error).toMatch(/isn't a lesson script/);
    const badColour = await post("/api/batches", { courses: [{ folder: ps.folder, title: "X", lessonFiles: [ps.lessons[0].file] }], picks: { lookId: "a", voice: "fish", theme: { primary: "pink", secondary: "#5CC8C2" } } });
    expect(badColour.body.error).toMatch(/colour code/);
    // A save folder that can't be made (a file is in the way) is refused before anything starts.
    await writeFile(join(root, "not-a-folder"), "x");
    const badFolder = await post("/api/batches", { courses: [{ folder: ps.folder, title: "X", lessonFiles: [ps.lessons[0].file] }], picks: { lookId: "a", voice: "fish", theme: { primary: "#F0468E", secondary: "#5CC8C2" }, saveFolder: join(root, "not-a-folder", "out") } });
    expect(badFolder.body.error).toMatch(/can't be saved to/);
    expect(app.courses.all().length).toBe(before);
  });
});
