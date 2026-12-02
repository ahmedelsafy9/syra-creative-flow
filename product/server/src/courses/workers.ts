// The Claude sessions of bulk production (docs/04-course-sessions.md), started and stopped by the app itself.
// Every course has a master session (plan, voice, frame, sample, final check) and one session per lesson (its
// narration, scenes and review). A session is one Claude Code conversation on this PC's own login (no API key), kept on
// disk: its process runs only while the session has work, then stops and frees its memory, and the app starts it again
// with the same conversation (--resume) when work comes back. At most `sessionsAtOnce` processes run at once; the
// others wait their turn. Each is locked to Flow's work tools and Fish's voice tools: no shell, no files, no Studio
// tools, no browser. Google AI Studio narrations need a browser, so they go to a Claude session in the app that has one.

import { spawn as nodeSpawn, execFile, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createWriteStream, type WriteStream } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { parseSession, type SessionView } from "@syra-flow/shared";
import { sessionsAtOnce, type Settings } from "../config/settings.ts";
import { findClaude } from "../setup/claude.ts";
import type { CourseEngine } from "./engine.ts";

const run = promisify(execFile);
const SERVER = "syra-flow-worker";
const CHECK_MS = 4_000;
const FALLBACK_FISH = "mcp__claude_ai_fish_studio";

export type SpawnFn = (cmd: string, args: string[], opts: { cwd: string }) => ChildProcess;

export interface WorkerDeps {
  engine: CourseEngine;
  settings: () => Settings;
  dataDir: string;
  /** The Flow server's port and the MCP token sessions connect with. */
  port: () => number;
  token: () => string;
  /** Tests replace starting a real Claude. */
  spawn?: SpawnFn;
  /** Tests replace finding Fish's tool prefix (`claude mcp list`). */
  fishPrefix?: () => Promise<string | undefined>;
}

interface Running {
  name: string;
  proc: ChildProcess;
  startedAt: number;
  resumed: boolean;
  /** It stopped on Claude's usage limit (not a crash: its conversation and its task are kept). */
  limited?: boolean;
  log?: WriteStream;
}

export interface WorkersView {
  /** Sessions allowed to run at once, and whether that is this PC's own default (from its memory). */
  max: number;
  auto: boolean;
  running: { name: string; since: string; task?: string; course?: string }[];
  /** Sessions with work that wait for a free place. */
  waiting: number;
  /** Google AI Studio narrations waiting for a Claude session with a browser (in the app). */
  waitingForBrowser: number;
  /** Every course's sessions. */
  sessions: SessionView[];
  /** Claude's usage limit was reached: no session starts until then, and the stopped ones continue after. */
  limitedUntil?: string;
  problem?: string;
}

/** A course session nobody runs now, which any connected agent can take (flow_courses). */
export interface FreeSession {
  worker: string;
  courseId: string;
  course: string;
  role: "master" | "lesson";
  lesson?: number;
  task: string;
}

const COMMON =`Work alone; nobody will answer questions. Loop: call flow_work (worker "{NAME}"), do exactly what its card says with the tools it names (Flow's work tools, and the Fish Audio tools for narration), then flow_work_submit; it returns your next card. Stop as soon as a card or flow_work tells you to stop: the app starts you again, with this conversation, when there is more work for you. Give every task full creative effort and follow each card's rules and the course's style precisely. When you stop, reply with a short report: what you made, decisions you took alone, anything you are unsure about.`;

/** The brief a session starts with: its role in the course, then the work loop. */
export function sessionBrief(name: string): string {
  const p = parseSession(name);
  if (!p) return `You are a SYRA Creative Flow worker: bulk production of whole courses. ${COMMON}`.replaceAll("{NAME}", name);
  const role =
    p.role === "master"
      ? `You are the master session of one course in SYRA Creative Flow's bulk production (worker "${name}"). You keep the course one series: you plan it from every script, choose its voice, design its frame, make a 3-second sample the team approves, and at the end compare every lesson side by side and send fixes back to the lessons that don't match. Twelve or so lesson sessions make the lessons at the same time from what you set.`
      : `You are the session of lesson ${p.lesson} of one course in SYRA Creative Flow's bulk production (worker "${name}"). You make this lesson, and only it, from start to finish: its narration, its scene plan, every one of its scenes, and its review, in the course's approved look, plan and style. The other lessons have sessions of their own, and the course's master session may send you fixes.`;
  return `${role}\n${COMMON}`.replaceAll("{NAME}", name);
}

/** What a session that already worked is told when it is started again. */
const resumeBrief = (name: string) => `Continue as the same session (worker "${name}"): there is work for you again. Call flow_work (worker "${name}") and keep going as before.`;

export class WorkerManager {
  private readonly workers = new Map<string, Running>();
  private timer: NodeJS.Timeout | null = null;
  private fish: string | undefined;
  private fishChecked = false;
  private crashes: number[] = [];
  private pausedUntil = 0;
  /** Session name → its Claude conversation id (kept on disk, so a session continues after the app restarts). */
  private ids: Record<string, string> = {};
  private idsLoaded = false;
  /** Claude's usage limit on this PC's account: no session starts before this time (ms). */
  limitedUntil = 0;
  problem: string | undefined;

  constructor(private readonly d: WorkerDeps) {}

  start(): void {
    this.timer = setInterval(() => void this.check(), CHECK_MS);
    void this.check();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const w of this.workers.values()) w.proc.kill();
    this.workers.clear();
  }

  view(): WorkersView {
    const d = this.d.engine.demand();
    // The app's own sessions and the ones an outside agent works on both show as running (not as waiting for one).
    const live = new Set([...this.workers.keys(), ...this.d.engine.activeNames()]);
    return {
      max: sessionsAtOnce(this.d.settings()),
      auto: this.d.settings().workers.sessions === undefined,
      waiting: d.ready.filter((r) => !live.has(r.name)).length,
      waitingForBrowser: d.browserReady,
      sessions: this.d.engine.sessionList(live),
      running: [...this.workers.values()].map((w) => {
        const task = d.leased.find((l) => l.worker === w.name);
        return { name: w.name, since: new Date(w.startedAt).toISOString(), ...(task ? { task: task.title, course: task.course } : {}) };
      }),
      ...(this.limitedUntil > Date.now() ? { limitedUntil: new Date(this.limitedUntil).toISOString() } : {}),
      ...(this.problem ? { problem: this.problem } : {}),
    };
  }

  /**
   * Course sessions any agent connected to SYRA Creative Flow can take now (owner, 2026-12-02: Antigravity, told only
   * "produce my courses", found no way to see them). A session is free when it has work and nobody runs it: not the
   * app's own process, and no agent heard from under its name in the last 90 s. Sessions holding a task with nobody on
   * it come first, then the rest in the order the app would start them.
   */
  free(): FreeSession[] {
    const d = this.d.engine.demand();
    const live = new Set([...this.workers.keys(), ...this.d.engine.activeNames()]);
    const out = new Map<string, FreeSession>();
    const add = (worker: string, course: string, task: string) => {
      const p = parseSession(worker);
      if (p && !live.has(worker) && !out.has(worker)) out.set(worker, { worker, courseId: p.courseId, course, role: p.role, ...(p.lesson ? { lesson: p.lesson } : {}), task });
    };
    for (const l of d.leased) add(l.worker, l.course, l.title);
    for (const r of [...d.ready].sort((a, b) => (a.role === b.role ? 0 : a.role === "master" ? -1 : 1) || a.order - b.order || (a.lesson ?? 0) - (b.lesson ?? 0))) add(r.name, r.course, r.task);
    return [...out.values()];
  }

  /** Sessions running now: the app's own processes, and agents heard from in the last 90 s. */
  busy(): string[] {
    return [...new Set([...this.workers.keys(), ...this.d.engine.activeNames()])].filter((n) => parseSession(n));
  }

  /** The app started this session itself (its own Claude Code process, with its own brief). */
  runsItself(name: string): boolean {
    return this.workers.has(name);
  }

  /**
   * A session reported Claude's usage limit (owner, 2026-12-01: the run must go on by itself after the reset; live run
   * 2026-11-28 lost 80 minutes to it). Every session shares the PC's Claude account, so none starts before the reset;
   * the tasks the stopped sessions hold stay theirs; at the reset each continues in its own conversation.
   */
  private async onLimit(resetAt: number | undefined, name: string): Promise<void> {
    // No time in the message: try again in 30 minutes (a session that is still limited reports it again).
    const until = Math.max(this.limitedUntil, (resetAt ?? Date.now() + 30 * 60_000) + 60_000);
    const first = until !== this.limitedUntil;
    this.limitedUntil = until;
    const at = new Date(until).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    this.problem = `The agent's usage limit is reached on this PC (${name}). The courses wait, and their sessions continue by themselves at ${at}.`;
    if (first) await this.d.engine.holdLeasesUntil(until);
  }

  /** Starts the sessions that have work, up to the number allowed at once. */
  async check(): Promise<void> {
    const max = sessionsAtOnce(this.d.settings());
    if (!max || Date.now() < this.pausedUntil) return;
    if (Date.now() < this.limitedUntil) return;
    if (this.limitedUntil) {
      // The limit has reset: the sessions it stopped continue first (they hold their tasks).
      this.limitedUntil = 0;
      this.problem = undefined;
    }
    const d = this.d.engine.demand();
    // The app's own session processes, and sessions an outside agent works on (its sentence pasted into any agent):
    // the app never starts a second one under the same name.
    const live = new Set([...this.workers.keys(), ...this.d.engine.activeNames()]);
    // A task held by a session that isn't running (the app restarted, the process stopped): that session first.
    const orphans = [...new Set(d.leased.map((l) => l.worker))].filter((n) => parseSession(n) && !live.has(n));
    // Then the sessions with work: masters first (they bring every course's frame and sample to the team), then the
    // lessons course by course, the course in production first (courses are made one at a time, docs/04 §5).
    const ready = d.ready
      .filter((r) => !live.has(r.name) && !orphans.includes(r.name))
      .sort((a, b) => (a.role === b.role ? 0 : a.role === "master" ? -1 : 1) || a.order - b.order || (a.lesson ?? 0) - (b.lesson ?? 0));
    const want = [...orphans, ...ready.map((r) => r.name)];
    const room = Math.max(0, max - this.workers.size);
    const names = want.slice(0, room);
    if (!names.length) return;
    const exe = this.claudeExe();
    if (!exe) {
      this.problem = "The agent command line the app starts course sessions with (Claude Code) isn't installed on this PC, or isn't where SYRA Creative Flow looks. Install it and sign in, or set its path in Settings.";
      return;
    }
    const config = await this.writeConfig();
    const fish = await this.fishPrefix();
    await this.loadIds();
    for (const name of names) this.launch(name, exe, config, fish);
    await this.saveIds();
  }

  private launch(name: string, exe: string, config: string, fish: string): void {
    const model = this.d.settings().workers.model;
    const tools = ["flow_work", "flow_work_submit", "flow_work_try", "flow_work_frame", "flow_work_add_font", "flow_work_decide", "flow_work_fail", "flow_work_spend", "flow_skill"].map((t) => `mcp__${SERVER}__${t}`);
    // Realistic scenes: the Google Flow MCP the app connects to Claude (setup/claude.ts). Paid generation still needs
    // a booking (flow_work_spend) and Flow's own approval token from the dry run.
    const googleFlow = ["flow_status", "flow_connect", "flow_project_open", "flow_capabilities", "flow_generate_video", "flow_media_download", "flow_screenshot", "flow_inspect"].map((t) => `mcp__google-flow__${t}`);
    const voice = ["text_to_speech", "get_speech", "list_speech_history", "search_voices"].map((t) => `${fish}__${t}`);
    // The same conversation every time: a new session gets its id, a known one continues it.
    const known = this.ids[name];
    const id = known ?? randomUUID();
    this.ids[name] = id;
    const args = [
      "-p",
      known ? resumeBrief(name) : sessionBrief(name),
      ...(known ? ["--resume", id] : ["--session-id", id]),
      "--mcp-config",
      config,
      "--tools",
      "",
      "--permission-mode",
      "dontAsk",
      "--allowedTools",
      [...tools, ...voice, ...googleFlow].join(","),
      "--output-format",
      "stream-json",
      "--verbose",
      ...(model ? ["--model", model] : []),
    ];
    const cwd = join(this.d.dataDir, "workers");
    const proc = (this.d.spawn ?? ((c, a, o) => nodeSpawn(c, a, { cwd: o.cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })))(exe, args, { cwd });
    const w: Running = { name, proc, startedAt: Date.now(), resumed: !!known };
    this.workers.set(name, w);
    this.d.engine.sessionStarted(name);
    w.log = this.openLog(name);
    w.log?.write(`\n=== ${new Date().toISOString()} ${name} ${known ? "continued" : "started"} (conversation ${id})\n`);
    let buf = "";
    proc.stdout?.on("data", (chunk: Buffer) => {
      buf += chunk.toString("utf8");
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        const s = summarize(line);
        if (s) w.log?.write(`${new Date().toISOString().slice(11, 19)} ${s}\n`);
        const limit = limitIn(line);
        if (limit) {
          w.limited = true;
          void this.onLimit(limit.resetAt, name);
        }
      }
    });
    proc.stderr?.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      w.log?.write(`stderr: ${text.slice(0, 2000)}`);
      const limit = limitMessage(text);
      if (limit) {
        w.limited = true;
        void this.onLimit(limit.resetAt, name);
      }
    });
    proc.on("error", (e) => w.log?.write(`error: ${e.message}\n`));
    proc.on("exit", (code) => {
      w.log?.write(`=== ${new Date().toISOString()} ${name} stopped (${code})\n`);
      w.log?.end();
      this.workers.delete(name);
      this.d.engine.sessionEnded(name);
      const quick = Date.now() - w.startedAt < 30_000 && !w.limited;
      if (code && quick && w.resumed) {
        // Its conversation couldn't be continued (removed, or from another PC): it starts a fresh one next time.
        delete this.ids[name];
        void this.saveIds();
      }
      // A session that keeps failing at once (signed out of Claude, CLI broken): wait two minutes, say why.
      if (code && quick) {
        this.crashes = [...this.crashes.filter((t) => Date.now() - t < 120_000), Date.now()];
        if (this.crashes.length >= 3) {
          this.pausedUntil = Date.now() + 120_000;
          this.problem = "Agent sessions keep stopping right after they start. Is the agent command line (Claude Code) signed in on this PC? Trying again in two minutes.";
        }
      } else if (!code) {
        this.problem = undefined;
      }
      void this.check();
    });
  }

  private openLog(name: string): WriteStream | undefined {
    try {
      return createWriteStream(join(this.d.dataDir, "logs", `session-${name}.log`), { flags: "a" });
    } catch {
      return undefined;
    }
  }

  private async loadIds(): Promise<void> {
    if (this.idsLoaded) return;
    this.idsLoaded = true;
    try {
      this.ids = { ...JSON.parse(await readFile(join(this.d.dataDir, "workers", "sessions.json"), "utf8")), ...this.ids };
    } catch {
      /* none yet */
    }
  }

  private async saveIds(): Promise<void> {
    try {
      await writeFile(join(this.d.dataDir, "workers", "sessions.json"), JSON.stringify(this.ids, null, 1));
    } catch {
      /* the next start makes fresh conversations */
    }
  }

  /** The MCP config sessions use: Flow's own server, with the local token. */
  private async writeConfig(): Promise<string> {
    const dir = join(this.d.dataDir, "workers");
    await mkdir(dir, { recursive: true });
    await mkdir(join(this.d.dataDir, "logs"), { recursive: true });
    const file = join(dir, "mcp.json");
    await writeFile(file, JSON.stringify({ mcpServers: { [SERVER]: { type: "http", url: `http://127.0.0.1:${this.d.port()}/mcp`, headers: { Authorization: `Bearer ${this.d.token()}` } } } }));
    return file;
  }

  private claudeExe(): string | undefined {
    return findClaude(this.d.settings().workers.claudePath);
  }

  /** The Fish Audio connector's tool prefix in Claude on this PC (its name can differ per account). */
  private async fishPrefix(): Promise<string> {
    if (this.fishChecked) return this.fish ?? FALLBACK_FISH;
    this.fishChecked = true;
    try {
      this.fish = this.d.fishPrefix ? await this.d.fishPrefix() : await this.findFish();
    } catch {
      this.fish = undefined;
    }
    return this.fish ?? FALLBACK_FISH;
  }

  private async findFish(): Promise<string | undefined> {
    const exe = this.claudeExe();
    if (!exe) return undefined;
    const { stdout } = await run(exe, ["mcp", "list"], { windowsHide: true, timeout: 90_000, cwd: homedir() });
    const line = stdout.split(/\r?\n/).find((l) => /fish/i.test(l) && /connected/i.test(l));
    const name = line?.match(/^(.+?):\s/)?.[1];
    return name ? `mcp__${name.replace(/[^A-Za-z0-9_-]/g, "_")}` : undefined;
  }
}

/**
 * Claude's usage limit in a session's output line: only Claude Code's own messages (the result, a synthetic assistant
 * message, an API error), never a tool result (a lesson's script may well say "limit reached").
 */
export function limitIn(line: string, now = new Date()): { resetAt?: number } | undefined {
  let m: any;
  try {
    m = JSON.parse(line);
  } catch {
    return limitMessage(line, now);
  }
  const texts: string[] = [];
  if (m.type === "result") texts.push(String(m.result ?? ""), String(m.error ?? ""));
  if (m.type === "assistant" && (m.message?.model === "<synthetic>" || m.error)) {
    for (const b of Array.isArray(m.message?.content) ? m.message.content : []) if (b.type === "text") texts.push(String(b.text));
  }
  if (m.type === "system" && /error|retry/i.test(String(m.subtype ?? ""))) texts.push(JSON.stringify(m));
  for (const t of texts) {
    const hit = limitMessage(t, now);
    if (hit) return hit;
  }
  return undefined;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * A usage-limit message and its reset time, in the forms Claude Code shows: "Claude AI usage limit reached|1733065200",
 * "5-hour limit reached ∙ resets 4:50pm", "Session limit reached · resets 4pm (Africa/Cairo)", "You've hit your limit ·
 * resets Dec 3, 9am". Not "… limit reached ∙ now using Sonnet" (work goes on). The time is this PC's local time.
 */
export function limitMessage(text: string, now = new Date()): { resetAt?: number } | undefined {
  if (!/usage limit|limit reached|hit your limit|limit will reset|rate_limit_error|out of extra usage/i.test(text) || /now using/i.test(text)) return undefined;
  const stamp = text.match(/limit reached\|(\d{10})/i);
  if (stamp) return { resetAt: Number(stamp[1]) * 1000 };
  const r = text.match(/resets?\s+(?:at\s+|on\s+)?(?:([A-Za-z]{3})[a-z]*\s+(\d{1,2}),?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!r) return {};
  let h = Number(r[3]);
  const min = Number(r[4] ?? 0);
  const ampm = r[5]?.toLowerCase();
  if (ampm === "pm" && h < 12) h += 12;
  if (ampm === "am" && h === 12) h = 0;
  if (h > 23 || min > 59) return {};
  const at = new Date(now);
  at.setSeconds(0, 0);
  at.setHours(h, min);
  const month = r[1] ? MONTHS.indexOf(r[1].toLowerCase()) : -1;
  if (month >= 0) {
    at.setMonth(month, Number(r[2]));
    if (at.getTime() < now.getTime() - 60_000) at.setFullYear(at.getFullYear() + 1);
  } else if (at.getTime() <= now.getTime()) {
    at.setDate(at.getDate() + 1); // "resets 4:50pm" said after 4:50pm today means tomorrow
  }
  return { resetAt: at.getTime() };
}

/** One readable log line from a session's stream-json output (tool calls, errors and its report; never images). */
export function summarize(line: string): string | undefined {
  let m: any;
  try {
    m = JSON.parse(line);
  } catch {
    return line.trim() ? line.slice(0, 300) : undefined;
  }
  if (m.type === "result") return `RESULT ${m.is_error ? "error " : ""}${String(m.result ?? "").slice(0, 3000)}`;
  const content = Array.isArray(m.message?.content) ? m.message.content : [];
  const out: string[] = [];
  for (const b of content) {
    if (b.type === "tool_use") out.push(`→ ${String(b.name).split("__").pop()}`);
    else if (b.type === "tool_result" && b.is_error) out.push(`  ✗ ${(Array.isArray(b.content) ? b.content.map((x: any) => x.text ?? "").join(" ") : String(b.content)).slice(0, 300)}`);
    else if (b.type === "text" && m.type === "assistant") out.push(`  ${String(b.text).slice(0, 300).replace(/\s+/g, " ")}`);
  }
  return out.length ? out.join("\n") : undefined;
}
