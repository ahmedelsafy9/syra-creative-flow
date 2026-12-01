// Bulk production with Google AI Studio as the voice (the start screen's "Google AI Studio" choice): the course's one
// voice is chosen once, narrations are made in the team's one Chrome one at a time, and each downloaded file is picked
// up from the Downloads folder.

import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { App } from "../src/app.ts";
import { StudioClient, type StudioState } from "../src/studio/client.ts";
import { toneWav } from "./helpers/wav.ts";

class NoStudio extends StudioClient {
  constructor() {
    super("unused");
  }
  override async connect(): Promise<StudioState> {
    this.state = "not_running";
    return this.state;
  }
}

let app: App;
let downloads: string;
let courseId: string;
/** The card a worker gets back when it hands in the course voice. */
let afterVoice: Awaited<ReturnType<App["engine"]["work"]>>;
const SCRIPT = "A clear email starts with its point. Put the one thing you need in the first line, then give a deadline.";

beforeAll(async () => {
  const dir = await mkdtemp(join(tmpdir(), "flow-aistudio-"));
  const dataDir = join(dir, "data");
  downloads = join(dir, "Downloads");
  await mkdir(dataDir, { recursive: true });
  await mkdir(downloads, { recursive: true });
  await writeFile(join(dataDir, "settings.json"), JSON.stringify({ productionsFolder: join(dir, "p"), coursesFolder: join(dir, "c"), downloadsFolder: downloads, workers: { max: 0 } }));
  const folder = join(dir, "in", "Clear Emails");
  await mkdir(folder, { recursive: true });
  for (const n of [1, 2]) await writeFile(join(folder, `Lesson ${n}.txt`), SCRIPT);
  app = new App({
    paths: { dataDir, skillsDir: resolve(fileURLToPath(new URL(".", import.meta.url)), "../../skills"), userSkillsDir: join(dir, "a"), claudeSkillsDir: join(dir, "cl"), webDist: join(dir, "w"), studioTokenFile: join(dir, "t"), studioExe: join(dir, "x.exe") },
    studio: new NoStudio(),
    engine: { joinVoice: async (_p, out) => (await writeFile(out, "wav"), 8) },
  });
  await app.init();
  const [scan] = await app.scanCourses({ folders: [folder] });
  const batch = await app.createBatch({ courses: [{ folder, title: "Clear Emails", lessonFiles: scan!.lessons.map((l) => l.file) }], picks: { lookId: "flat-vector", voice: "ai-studio", aspect: "16:9", theme: { primary: "#2D6CDF", secondary: "#F5B041" } } });
  courseId = batch.courseIds[0]!;
  await app.engine.tick();
});
afterAll(() => app.engine.stop());

const cardOf = async (worker: string) => {
  const r = await app.engine.work(worker, 0);
  return r;
};

describe("Google AI Studio voices", () => {
  it("chooses the course's one voice from AI Studio's voices", async () => {
    // A worker's abilities come with each call: "narrations only" once doesn't stick to the name (live run: a
    // background worker under a name an app session had used got no work for an hour).
    expect((await app.engine.work("w1", 0, { only: "voice" })).kind).toBe("idle");
    // Any other Claude gets none of a course's own work: the plan and the voice are the master session's.
    expect((await cardOf("w1")).kind).toBe("idle");
    const master = `${courseId}.master`;
    const plan = await cardOf(master);
    if (plan.kind !== "card" || !plan.taskId.endsWith(":plan")) throw new Error("no plan card");
    const planned = await app.engine.submit(plan.taskId, plan.lease, { arc: "From a vague email to one that gets its answer the same day.", devices: [1, 2, 3].map((n) => ({ name: `Device ${n}`, principle: "Show it the same way", example: "A term lands big" })), lessons: [1, 2].map((n) => ({ n, point: `Point ${n}`, moments: ["the point first"], reserved: [`idea ${n}`] })) }, master);
    const voice = planned.next;
    if (voice.kind !== "card") throw new Error("no voice card");
    expect(voice.taskId).toMatch(/:voice$/);
    expect(voice.card).toMatch(/The team chose Google AI Studio/);
    expect(voice.card).toMatch(/Kore: firm/);
    expect(voice.card).toMatch(/newer ones such as Rami/);
    await expect(app.engine.submit(voice.taskId, voice.lease, { provider: "ai-studio", voice: "12345", name: "12345", style: "calm" }, master)).rejects.toThrow(/doesn't look like an AI Studio voice name/);
    // The live run's mix-up: named "Rami" but saved as another voice.
    await expect(app.engine.submit(voice.taskId, voice.lease, { provider: "ai-studio", voice: "Iapetus", name: "Rami", style: "calm" }, master)).rejects.toThrow(/voice and name are the same/);
    // Any of AI Studio's 2,000+ voices is fine, including newer ones such as Rami.
    afterVoice = (await app.engine.submit(voice.taskId, voice.lease, { provider: "ai-studio", voice: "Rami", name: "Rami", style: "Warm and approachable, a teacher's pace" }, master)).next;
    expect(app.courses.get(courseId)!.voice).toEqual({ provider: "ai-studio", voice: "Rami", name: "Rami", style: "Warm and approachable, a teacher's pace" });
  });

  it("gives narrations only to a worker with a browser, one at a time, and picks the download up", async () => {
    // The master session that chose the voice has no browser: it doesn't get the narrations, and stops at once (its
    // frame waits for SYRA Studio, which is away).
    expect(afterVoice.kind).toBe("idle");
    expect(app.engine.demand()).toMatchObject({ ready: [], browserReady: 2 });
    // Nor does a lesson session: they go to a Claude session with a browser.
    expect((await app.engine.work(`${courseId}.L01`, 0)).kind).toBe("idle");
    // A Claude session in the app with its browser takes them, narrations only.
    const first = await app.engine.work("browser", 0, { browser: true, only: "voice" });
    if (first.kind !== "card") throw new Error("no narration card");
    expect(first.taskId).toMatch(/L01-voice$/);
    expect(first.card).toMatch(/aistudio\.google\.com\/generate-speech/);
    expect(first.card).toMatch(/voice "Rami"/);
    expect(first.card).toContain(downloads);
    // The second lesson's narration waits: there is one browser.
    expect((await app.engine.work("browser-2", 0, { browser: true })).kind).toBe("idle");

    await expect(app.engine.submit(first.taskId, first.lease, { parts: [{ text: SCRIPT }] }, "browser")).rejects.toThrow(/Found 0 narration downloads/);
    await writeFile(join(downloads, "aistudio-speech.wav"), Buffer.alloc(4000, 1));
    const done = await app.engine.submit(first.taskId, first.lease, { parts: [{ text: SCRIPT }] }, "browser");
    const l1 = app.courses.get(courseId)!.lessons[0]!;
    expect(l1.voiceParts).toEqual(["lessons/L01/voice-01.wav"]);

    // Now the next lesson's narration is free: the browser worker gets it.
    const second = done.next;
    if (second.kind !== "card") throw new Error("no second narration card");
    expect(second.taskId).toMatch(/L02-voice$/);

    // The app's built-in browser keeps a download as <id>.tmp until someone clicks Save. A half-written one is not taken;
    // a complete WAV is.
    const wav = toneWav(1, 220);
    await writeFile(join(downloads, "4503f96b.tmp"), wav.subarray(0, 2000));
    await expect(app.engine.submit(second.taskId, second.lease, { parts: [{ text: SCRIPT }] }, "browser")).rejects.toThrow(/Found 0 narration downloads/);
    await writeFile(join(downloads, "4503f96b.tmp"), wav);
    await app.engine.submit(second.taskId, second.lease, { parts: [{ text: SCRIPT }] }, "browser");
    expect(app.courses.get(courseId)!.lessons[1]!.voiceParts).toEqual(["lessons/L02/voice-01.wav"]);
  });
});
