// Course sessions (docs/04-course-sessions.md): the app starts each course's master session and lesson sessions
// itself, only while they have work, at most the number allowed at once (masters first), continues a session's own
// conversation when it starts it again, and courses can be paused, resumed and tried again. A fake process stands in
// for Claude.

import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { App } from "../src/app.ts";
import { defaultSessions } from "../src/config/settings.ts";
import { sessionBrief, summarize } from "../src/courses/workers.ts";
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
let courseIds: string[];

beforeAll(async () => {
  const dir = await mkdtemp(join(tmpdir(), "flow-workers-"));
  const dataDir = join(dir, "data");
  await mkdir(dataDir, { recursive: true });
  const claude = join(dir, "claude.exe");
  await writeFile(claude, "");
  await writeFile(
    join(dataDir, "settings.json"),
    JSON.stringify({ productionsFolder: join(dir, "p"), coursesFolder: join(dir, "c"), workers: { max: 4, sessions: 2, claudePath: claude } }),
  );
  // Three courses: three master sessions with work at the start, and room for two.
  const folders = ["A", "B", "C"].map((x) => join(dir, "in", `Course ${x}`));
  for (const folder of folders) {
    await mkdir(folder, { recursive: true });
    for (const n of [1, 2, 3]) await writeFile(join(folder, `Lesson ${n}.txt`), "Speak slowly and clearly so everyone in the room can follow what you say.");
  }
  app = new App({
    paths: { dataDir, skillsDir: resolve(fileURLToPath(new URL(".", import.meta.url)), "../../skills"), userSkillsDir: join(dir, "a"), claudeSkillsDir: join(dir, "cl"), webDist: join(dir, "w"), studioTokenFile: join(dir, "t"), studioExe: join(dir, "x.exe") },
    studio: new NoStudio(),
    workers: { spawn: (_cmd, args) => (spawned.push(new FakeProc(args)), spawned.at(-1) as unknown as ChildProcess), fishPrefix: async () => "mcp__claude_ai_fish_studio" },
  });
  await app.init();
  const scans = await app.scanCourses({ folders });
  const batch = await app.createBatch({ courses: scans.map((scan, i) => ({ folder: folders[i]!, title: `Course ${"ABC"[i]}`, lessonFiles: scan.lessons.map((l) => l.file) })), picks: { lookId: "flat", voice: "fish", aspect: "16:9", theme: { primary: "#F0468E", secondary: "#2E86AB" } } });
  courseIds = batch.courseIds;
  courseId = courseIds[0]!;
  await app.engine.start();
});
afterAll(() => {
  app.workers.stop();
  app.engine.stop();
});

const live = () => spawned.filter((p) => !p.killed && p.listenerCount("exit"));

describe("Claude sessions started by the app", () => {
  it("starts only up to the number allowed, locked to Flow's work tools and Fish's voice tools", async () => {
    // Ready for Claude: each course's plan and voice, both its master session's (the lessons wait for the voice).
    expect(app.engine.demand().ready.map((r) => r.name).sort()).toEqual(courseIds.map((id) => `${id}.master`).sort());
    await app.workers.check();
    expect(spawned).toHaveLength(2);
    const args = spawned[0]!.args;
    // A new session: its own conversation id, and a brief that says who it is.
    expect(args[args.indexOf("--session-id") + 1]).toMatch(/^[0-9a-f-]{36}$/);
    expect(args).not.toContain("--no-session-persistence");
    expect(args[1]).toMatch(/You are the master session of one course/);
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args[args.indexOf("--permission-mode") + 1]).toBe("dontAsk");
    const allowed = args[args.indexOf("--allowedTools") + 1]!.split(",");
    expect(allowed).toContain("mcp__syra-flow-worker__flow_work");
    expect(allowed).toContain("mcp__claude_ai_fish_studio__text_to_speech");
    expect(allowed.some((t) => /syra-studio|Bash|Write/.test(t))).toBe(false);
    // Background workers have no browser: AI Studio narrations go to a Claude session in the app instead.
    expect(args).not.toContain("--chrome");
    expect(allowed.some((t) => /chrome/i.test(t))).toBe(false);
    // The two oldest courses' masters run; the third waits its turn.
    expect(app.workers.view().running.map((w) => w.name).sort()).toEqual([`${courseIds[0]}.master`, `${courseIds[1]}.master`].sort());
    expect(app.workers.view()).toMatchObject({ max: 2, auto: false, waiting: 1 });
    await app.workers.check();
    expect(spawned).toHaveLength(2); // already at the maximum
    // The course page lists every session of every course: a master and one per lesson.
    const mine = app.workers.view().sessions.filter((x) => x.courseId === courseId);
    expect(mine.map((x) => x.name)).toEqual([`${courseId}.master`, `${courseId}.L01`, `${courseId}.L02`, `${courseId}.L03`]);
    expect(mine[0]).toMatchObject({ role: "master", state: "running" });
    expect(mine[1]).toMatchObject({ role: "lesson", lesson: 1, state: "resting" });
  });

  it("starts a stopped session again with its own conversation, so it takes back the task it held", async () => {
    const master = `${courseId}.master`;
    const card = await app.engine.work(master, 0);
    expect(card.kind === "card" && card.taskId.endsWith(":plan")).toBe(true);
    const first = spawned.find((p) => p.args[1]!.includes(`worker "${master}"`))!;
    const id = first.args[first.args.indexOf("--session-id") + 1];
    first.emit("exit", 0); // stopped while holding a task
    await app.workers.check();
    const again = spawned.at(-1)!;
    // The same conversation, continued: it remembers the course.
    expect(again.args[again.args.indexOf("--resume") + 1]).toBe(id);
    expect(again.args[1]).toContain(`Continue as the same session (worker "${master}")`);
    const back = await app.engine.work(master, 0);
    expect(back.kind === "card" && card.kind === "card" && back.taskId === card.taskId).toBe(true);
    // A lesson session never takes the master's work.
    expect((await app.engine.work(`${courseId}.L01`, 0)).kind).toBe("idle");
  });

  it("pauses, resumes and tries a course again; a maximum of 0 starts nobody", async () => {
    await app.engine.pause(courseId);
    expect(app.courses.get(courseId)!.status).toBe("paused");
    expect(app.engine.demand().ready.filter((r) => r.name.startsWith(courseId))).toEqual([]); // nothing of a paused course is handed out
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

  it("allows as many sessions at once as the PC's memory holds, unless the team chose a number", async () => {
    const GB = 1024 ** 3;
    expect([8, 16, 24, 32, 64].map((g) => defaultSessions(g * GB))).toEqual([2, 8, 24, 40, 65]);
    expect((await app.setWorkers({ auto: true })).auto).toBe(true);
    expect(app.settings.get().workers.sessions).toBeUndefined();
    await app.setWorkers({ max: 0 });
  });

  it("briefs each session on its role", () => {
    expect(sessionBrief("c1.master")).toContain('master session of one course in SYRA Creative Flow\'s bulk production (worker "c1.master")');
    expect(sessionBrief("c1.L03")).toContain("session of lesson 3 of one course");
    expect(sessionBrief("c1.L03")).toContain('call flow_work (worker "c1.L03")');
  });

  it("keeps session logs short and readable", () => {
    expect(summarize(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "mcp__syra-flow-worker__flow_work_submit" }] } }))).toBe("→ flow_work_submit");
    expect(summarize(JSON.stringify({ type: "result", result: "Done", is_error: false }))).toBe("RESULT Done");
    expect(summarize(JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content: [{ type: "image", data: "x".repeat(9999) }] }] } }))).toBeUndefined();
  });
});

describe("a problem only the team can fix", () => {
  it("stops the lesson at once instead of trying three times", async () => {
    await app.setWorkers({ max: 0 });
    const card = await app.engine.work(`${courseIds[1]}.master`, 0);
    if (card.kind !== "card") throw new Error("no card");
    await app.engine.fail(card.taskId, card.lease, "Fish Audio: insufficient credits", true);
    const c = app.courses.get(courseIds[1]!)!;
    const t = c.tasks!.find((x) => x.id === card.taskId)!;
    expect(t.status).toBe("failed");
    expect(t.attempts).toBe(1);
    expect(await app.engine.retry(courseIds[1]!)).toBe(1); // Try again after the team fixed it
    expect(app.courses.get(courseIds[1]!)!.tasks!.find((x) => x.id === card.taskId)!.status).toBe("ready");
  });
});
