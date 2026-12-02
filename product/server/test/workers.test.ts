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
import { previewMade, settle, stuckOnFailures } from "../src/courses/engine.ts";
import { limitIn, limitMessage, sessionBrief, summarize } from "../src/courses/workers.ts";
import type { Course } from "@syra-flow/shared";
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

describe("courses made one at a time (owner, 2026-12-01)", () => {
  it("puts every later course's lessons behind the oldest course still in production", async () => {
    await app.engine.tick();
    expect(app.courses.get(courseId)!.queuedBehind).toBeUndefined();
    expect(app.courses.get(courseIds[1]!)!.queuedBehind).toEqual({ id: courseId, title: "Course A" });
    expect(app.courses.get(courseIds[2]!)!.queuedBehind).toEqual({ id: courseId, title: "Course A" });
  });

  it("keeps a waiting course's lesson design waiting, and says why", () => {
    const t = (id: string, kind: string, status: string, deps: string[] = []) => ({ id: `c:${id}`, kind, by: "claude", title: id, lesson: 1, deps: deps.map((d) => `c:${d}`), status, attempts: 0 });
    const c = {
      id: "c",
      status: "running",
      lessons: [{ n: 1, code: "L01", title: "One", state: "waiting" }],
      queuedBehind: { id: "a", title: "Course A" },
      tasks: [t("L01-transcribe", "lesson_transcribe", "done"), t("L01-scenes", "lesson_scenes", "waiting", ["L01-transcribe"])],
    } as unknown as Course;
    settle(c);
    expect(c.tasks![1]!.status).toBe("waiting");
    expect(c.lessons[0]).toMatchObject({ state: "waiting", note: "Waiting for “Course A” to finish: courses are made one at a time" });
    // Its turn: the design starts.
    delete c.queuedBehind;
    settle(c);
    expect(c.tasks![1]!.status).toBe("ready");
  });

  it("makes every course's frame and sample before any lesson (owner, 2026-12-02)", async () => {
    // A course whose sample isn't rendered yet holds every course's lessons, its own and the others'.
    const t = (id: string, kind: string, status: string, deps: string[] = [], lesson?: number) => ({ id: `c:${id}`, kind, by: "claude", title: id, ...(lesson ? { lesson } : {}), deps: deps.map((d) => `c:${d}`), status, attempts: 0 });
    const c = {
      id: "c",
      status: "running",
      lessons: [{ n: 1, code: "L01", title: "One", state: "waiting" }],
      previewsFirst: { id: "b", title: "Course B" },
      tasks: [t("sample-render", "sample_render", "done"), t("L01-transcribe", "lesson_transcribe", "done", [], 1), t("L01-scenes", "lesson_scenes", "waiting", ["L01-transcribe"], 1)],
    } as unknown as Course;
    expect(previewMade(c)).toBe(true);
    settle(c);
    expect(c.tasks![2]!.status).toBe("waiting");
    expect(c.lessons[0]).toMatchObject({ state: "waiting", note: "Waiting for “Course B”'s frame and sample: every course's preview is made before any lesson" });
    delete c.previewsFirst;
    settle(c);
    expect(c.tasks![2]!.status).toBe("ready");
    // The engine names the first course in line whose preview isn't made: here every course's sample still waits.
    const look = () => {
      const all = courseIds.map((id) => app.courses.get(id)!).filter((x) => x.status === "running" || x.status === "queued");
      return { all, unmade: all.find((x) => !stuckOnFailures(x) && !previewMade(x)) };
    };
    // (The engine's own tick may be held up here by the stand-in Studio: its ordering step runs directly.)
    await (app.engine as unknown as { orderCourses(): Promise<void> }).orderCourses();
    const { all, unmade } = look();
    expect(unmade).toBeDefined();
    for (const x of all) expect(x.previewsFirst?.id).toBe(unmade!.id);
  });
});

describe("Claude's usage limit (owner, 2026-12-01)", () => {
  it("reads when the limit resets, only from Claude Code's own messages", () => {
    const now = new Date(2026, 11, 1, 15, 0);
    expect(limitMessage("5-hour limit reached ∙ resets 4:50pm", now)).toEqual({ resetAt: new Date(2026, 11, 1, 16, 50).getTime() });
    expect(limitMessage("Session limit reached · resets 2pm (Africa/Cairo)", now)).toEqual({ resetAt: new Date(2026, 11, 2, 14, 0).getTime() }); // tomorrow
    expect(limitMessage("Claude AI usage limit reached|1733065200", now)).toEqual({ resetAt: 1733065200000 });
    expect(limitMessage("You've hit your limit · resets Dec 3, 9am", now)).toEqual({ resetAt: new Date(2026, 11, 3, 9, 0).getTime() });
    expect(limitMessage("Opus limit reached ∙ now using Sonnet", now)).toBeUndefined();
    expect(limitMessage("Done: 6 scenes", now)).toBeUndefined();
    // A lesson's script in a tool result may say it: that is not a limit.
    expect(limitIn(JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content: "usage limit reached, resets 4pm" }] } }), now)).toBeUndefined();
    expect(limitIn(JSON.stringify({ type: "result", is_error: true, result: "Claude AI usage limit reached|1733065200" }), now)).toEqual({ resetAt: 1733065200000 });
  });

  it("starts no session until the reset, keeps the stopped session's task, then continues it in its conversation", async () => {
    await app.setWorkers({ max: 0 });
    for (const p of live()) p.kill();
    const before = spawned.length;
    await app.setWorkers({ max: 2 });
    await app.workers.check();
    const first = spawned.slice(before)[0]!;
    const name = first.args[1]!.match(/worker "([^"]+)"/)![1]!;
    const flag = first.args.includes("--resume") ? "--resume" : "--session-id";
    const id = first.args[first.args.indexOf(flag) + 1];
    const card = await app.engine.work(name, 0);
    if (card.kind !== "card") throw new Error("no card");
    // Claude Code ends the session with its limit message, two hours before the reset.
    const reset = Math.floor((Date.now() + 2 * 3600_000) / 1000);
    first.stdout.write(`${JSON.stringify({ type: "result", is_error: true, result: `Claude AI usage limit reached|${reset}` })}
`);
    await new Promise((r) => setTimeout(r, 50));
    first.emit("exit", 1);
    await new Promise((r) => setTimeout(r, 50));
    const view = app.workers.view();
    expect(Date.parse(view.limitedUntil!)).toBeGreaterThanOrEqual(reset * 1000);
    expect(view.problem).toMatch(/The agent's usage limit is reached on this PC.*continue by themselves at/);
    // Its task stays its own past the reset: it isn't handed out again or counted as a failed attempt.
    const held = app.courses.all().flatMap((c) => c.tasks ?? []).find((t) => t.id === card.taskId)!;
    expect(held.status).toBe("leased");
    expect(Date.parse(held.lease!.until)).toBeGreaterThan(reset * 1000);
    // Nothing starts before the reset.
    const count = spawned.length;
    await app.workers.check();
    expect(spawned.length).toBe(count);
    // After the reset, the stopped session continues first, in its own conversation (not counted as a crash).
    app.workers.limitedUntil = Date.now() - 1;
    await app.workers.check();
    const again = spawned.slice(count).find((p) => p.args[1]!.includes(`worker "${name}"`))!;
    expect(again.args[again.args.indexOf("--resume") + 1]).toBe(id);
    expect(app.workers.view().problem).toBeUndefined();
    const back = await app.engine.work(name, 0);
    expect(back.kind === "card" && back.taskId === card.taskId).toBe(true);
    await app.setWorkers({ max: 0 });
  });
});

describe("any agent (owner, 2026-12-01)", () => {
  it("starts no session of its own for one an outside agent is working on", async () => {
    await app.setWorkers({ max: 0 });
    for (const p of live()) p.kill();
    // The team pasted course C's master sentence into another agent: it calls flow_work under that name.
    const outside = `${courseIds[2]}.master`;
    await app.engine.work(outside, 0);
    const before = spawned.length;
    await app.setWorkers({ max: 5 });
    await app.workers.check();
    expect(spawned.slice(before).some((p) => p.args[1]!.includes(`worker "${outside}"`))).toBe(false);
    await app.setWorkers({ max: 0 });
  });

  it("lists the free sessions for an agent told only to produce the courses (owner, 2026-12-02: Antigravity)", async () => {
    await app.setWorkers({ max: 0 });
    for (const p of live()) p.kill();
    const free = app.workers.free();
    expect(free.length).toBeGreaterThan(0);
    for (const s of free) expect(s.worker).toBe(`${s.courseId}.${s.role === "master" ? "master" : `L${String(s.lesson).padStart(2, "0")}`}`);
    // The one an outside agent took is no longer free, and shows as running.
    const outside = `${courseIds[2]}.master`;
    expect(free.some((s) => s.worker === outside)).toBe(false);
    expect(app.workers.busy()).toContain(outside);
    const take = free[0]!.worker;
    await app.engine.work(take, 0);
    expect(app.workers.free().some((s) => s.worker === take)).toBe(false);
    expect(app.workers.runsItself(take)).toBe(false);
  });
});
