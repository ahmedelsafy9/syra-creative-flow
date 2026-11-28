// Bulk production, step 4 (docs/03-bulk-production.md §3.3): the app starts Claude workers itself, only while creative
// work waits, at most the team's maximum, restarts a stopped worker under its name so it picks its task back up, and
// courses can be paused, resumed and tried again. A fake process stands in for Claude.

import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { App } from "../src/app.ts";
import { summarize } from "../src/courses/workers.ts";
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

class FakeProc extends EventEmitter {
  stdout = new PassThrough();
  stderr = new PassThrough();
  killed = false;
  constructor(readonly args: string[]) {
    super();
  }
  kill() {
    this.killed = true;
    this.emit("exit", null);
    return true;
  }
}

let app: App;
const spawned: FakeProc[] = [];
let courseId: string;

beforeAll(async () => {
  const dir = await mkdtemp(join(tmpdir(), "flow-workers-"));
  const dataDir = join(dir, "data");
  await mkdir(dataDir, { recursive: true });
  const claude = join(dir, "claude.exe");
  await writeFile(claude, "");
  await writeFile(
    join(dataDir, "settings.json"),
    JSON.stringify({ productionsFolder: join(dir, "p"), coursesFolder: join(dir, "c"), workers: { max: 2, claudePath: claude } }),
  );
  const folder = join(dir, "in", "Course");
  await mkdir(folder, { recursive: true });
  for (const n of [1, 2, 3]) await writeFile(join(folder, `Lesson ${n}.txt`), "Speak slowly and clearly so everyone in the room can follow what you say.");
  app = new App({
    paths: { dataDir, skillsDir: resolve(fileURLToPath(new URL(".", import.meta.url)), "../../skills"), userSkillsDir: join(dir, "a"), claudeSkillsDir: join(dir, "cl"), webDist: join(dir, "w"), studioTokenFile: join(dir, "t"), studioExe: join(dir, "x.exe") },
    studio: new NoStudio(),
    workers: { spawn: (_cmd, args) => (spawned.push(new FakeProc(args)), spawned.at(-1) as unknown as ChildProcess), fishPrefix: async () => "mcp__claude_ai_fish_studio" },
  });
  await app.init();
  const [scan] = await app.scanCourses({ folders: [folder] });
  const batch = await app.createBatch({ courses: [{ folder, title: "Course", lessonFiles: scan!.lessons.map((l) => l.file) }], picks: { lookId: "flat", voice: "ai-studio", aspect: "16:9", theme: { primary: "#F0468E", secondary: "#2E86AB" } } });
  courseId = batch.courseIds[0]!;
  await app.engine.start();
});
afterAll(() => {
  app.workers.stop();
  app.engine.stop();
});

const live = () => spawned.filter((p) => !p.killed && p.listenerCount("exit"));

describe("Claude workers started by the app", () => {
  it("starts only up to the maximum, locked to Flow's work tools and Fish's voice tools", async () => {
    // Ready for Claude: the course plan and the course's voice (the narrations wait for the voice).
    expect(app.engine.demand().ready).toBe(2);
    await app.workers.check();
    expect(spawned).toHaveLength(2);
    const args = spawned[0]!.args;
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args[args.indexOf("--permission-mode") + 1]).toBe("dontAsk");
    const allowed = args[args.indexOf("--allowedTools") + 1]!.split(",");
    expect(allowed).toContain("mcp__syra-flow-worker__flow_work");
    expect(allowed).toContain("mcp__claude_ai_fish_studio__text_to_speech");
    expect(allowed.some((t) => /syra-studio|Bash|Write/.test(t))).toBe(false);
    // Background workers have no browser: AI Studio narrations go to a Claude session in the app instead.
    expect(args).not.toContain("--chrome");
    expect(allowed.some((t) => /chrome/i.test(t))).toBe(false);
    expect(app.workers.view().running.map((w) => w.name).sort()).toEqual(["w1", "w2"]);
    await app.workers.check();
    expect(spawned).toHaveLength(2); // already at the maximum
  });

  it("starts a stopped worker again under its name, so it takes back the task it held", async () => {
    const card = await app.engine.work("w1", 0);
    expect(card.kind).toBe("card");
    const w1 = spawned.find((p) => p.args.some((a) => a.includes('worker "w1"')))!;
    w1.emit("exit", 1); // stopped while holding a task (not a crash loop: it ran for a while in real life)
    await app.workers.check();
    const again = spawned.at(-1)!;
    expect(again.args.some((a) => a.includes('worker "w1"'))).toBe(true);
    const back = await app.engine.work("w1", 0);
    expect(back.kind === "card" && card.kind === "card" && back.taskId === card.taskId).toBe(true);
  });

  it("pauses, resumes and tries a course again; a maximum of 0 starts nobody", async () => {
    await app.engine.pause(courseId);
    expect(app.courses.get(courseId)!.status).toBe("paused");
    expect(app.engine.demand().ready).toBe(0); // nothing of a paused course is handed out
    await app.engine.resume(courseId);
    expect(app.courses.get(courseId)!.status).toBe("running");
    expect(await app.engine.retry(courseId)).toBe(0);

    await app.setWorkers({ max: 0 });
    const before = spawned.length;
    for (const p of live()) p.kill(); // with a maximum of 0, nobody is started in their place
    await app.workers.check();
    await new Promise((r) => setTimeout(r, 50));
    expect(spawned.length).toBe(before);
  });

  it("keeps worker logs short and readable", () => {
    expect(summarize(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "mcp__syra-flow-worker__flow_work_submit" }] } }))).toBe("→ flow_work_submit");
    expect(summarize(JSON.stringify({ type: "result", result: "Done", is_error: false }))).toBe("RESULT Done");
    expect(summarize(JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content: [{ type: "image", data: "x".repeat(9999) }] }] } }))).toBeUndefined();
  });
});

describe("a problem only the team can fix", () => {
  it("stops the lesson at once instead of trying three times", async () => {
    await app.setWorkers({ max: 0 });
    const card = await app.engine.work("w9", 0);
    if (card.kind !== "card") throw new Error("no card");
    await app.engine.fail(card.taskId, card.lease, "Fish Audio: insufficient credits", true);
    const c = app.courses.get(courseId)!;
    const t = c.tasks!.find((x) => x.id === card.taskId)!;
    expect(t.status).toBe("failed");
    expect(t.attempts).toBe(1);
    expect(await app.engine.retry(courseId)).toBe(1); // Try again after the team fixed it
    expect(app.courses.get(courseId)!.tasks!.find((x) => x.id === card.taskId)!.status).toBe("ready");
  });
});
