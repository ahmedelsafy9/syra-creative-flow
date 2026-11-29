// The Claude workers of bulk production (docs/03-bulk-production.md §3.3), started and stopped by the app itself.
// Efficient by design: a worker runs only while creative work waits for it (an idle worker is told to stop and frees
// its memory), at most `settings.workers.max` at once, and a worker that stopped holding a task is started again under
// the same name, so it picks that task straight back up. Each worker is the Claude Code CLI on this PC's own Claude
// login (no API key), locked to Flow's work tools and Fish's voice tools: no shell, no files, no Studio tools, no
// browser. Google AI Studio narrations need a browser, so they go to a Claude session in the app that says it has one.

import { spawn as nodeSpawn, execFile, type ChildProcess } from "node:child_process";
import { createWriteStream, existsSync, type WriteStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Settings } from "../config/settings.ts";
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
  /** The Flow server's port and the MCP token workers connect with. */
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
  log?: WriteStream;
}

export interface WorkersView {
  max: number;
  running: { name: string; since: string; task?: string; course?: string }[];
  waiting: number;
  /** Google AI Studio narrations waiting for a worker with a browser (a Claude session in the app). */
  waitingForBrowser: number;
  problem?: string;
}

export const WORKER_BRIEF = `You are a SYRA Creative Flow worker: bulk production of whole courses. Work alone; nobody will answer questions.
Loop: call flow_work (worker "{NAME}"), do exactly what its card says with the tools it names (Flow's work tools, and the Fish Audio tools for narration), then flow_work_submit; it returns your next card. Stop as soon as a card or flow_work tells you to stop.
Give every task full creative effort and follow each card's rules and the course's style precisely. When you stop, reply with a short report: what you made, decisions you took alone, anything you are unsure about.`;

export class WorkerManager {
  private readonly workers = new Map<string, Running>();
  private timer: NodeJS.Timeout | null = null;
  private fish: string | undefined;
  private fishChecked = false;
  private crashes: number[] = [];
  private pausedUntil = 0;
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
    return {
      max: this.d.settings().workers.max,
      waiting: d.ready,
      waitingForBrowser: d.browserReady,
      running: [...this.workers.values()].map((w) => {
        const task = d.leased.find((l) => l.worker === w.name);
        return { name: w.name, since: new Date(w.startedAt).toISOString(), ...(task ? { task: task.title, course: task.course } : {}) };
      }),
      ...(this.problem ? { problem: this.problem } : {}),
    };
  }

  /** Starts the workers that are useful now. */
  async check(): Promise<void> {
    const max = this.d.settings().workers.max;
    if (!max || Date.now() < this.pausedUntil) return;
    const d = this.d.engine.demand();
    const live = new Set(this.workers.keys());
    // Tasks held by a worker of ours that isn't running: start it again under that name to pick the task back up.
    const orphans = [...new Set(d.leased.map((l) => l.worker))].filter((n) => /^w\d+$/.test(n) && !live.has(n));
    const busy = d.leased.filter((l) => live.has(l.worker)).length;
    const idle = live.size - busy;
    const useful = Math.max(0, d.ready - idle) + orphans.length;
    const room = Math.max(0, max - live.size);
    const count = Math.min(room, useful);
    if (!count) return;
    const exe = this.claudeExe();
    if (!exe) {
      this.problem = "Claude Code isn't installed on this PC (or isn't where SYRA Creative Flow looks). Install it and sign in, or set its path in Settings.";
      return;
    }
    const names = [...orphans];
    for (let i = 1; names.length < count && i <= 12; i++) if (!live.has(`w${i}`) && !names.includes(`w${i}`)) names.push(`w${i}`);
    const config = await this.writeConfig();
    const fish = await this.fishPrefix();
    for (const name of names.slice(0, count)) this.launch(name, exe, config, fish);
  }

  private launch(name: string, exe: string, config: string, fish: string): void {
    const model = this.d.settings().workers.model;
    const tools = ["flow_work", "flow_work_submit", "flow_work_try", "flow_work_frame", "flow_work_add_font", "flow_work_decide", "flow_work_fail", "flow_work_spend", "flow_skill"].map((t) => `mcp__${SERVER}__${t}`);
    // Realistic scenes: the Google Flow MCP the app connects to Claude (setup/claude.ts). Paid generation still needs
    // a booking (flow_work_spend) and Flow's own approval token from the dry run.
    const googleFlow = ["flow_status", "flow_connect", "flow_project_open", "flow_capabilities", "flow_generate_video", "flow_media_download", "flow_screenshot", "flow_inspect"].map((t) => `mcp__google-flow__${t}`);
    const voice = ["text_to_speech", "get_speech", "list_speech_history", "search_voices"].map((t) => `${fish}__${t}`);
    const args = [
      "-p",
      WORKER_BRIEF.replace("{NAME}", name),
      "--mcp-config",
      config,
      "--tools",
      "",
      "--permission-mode",
      "dontAsk",
      "--allowedTools",
      [...tools, ...voice, ...googleFlow].join(","),
      "--no-session-persistence",
      "--output-format",
      "stream-json",
      "--verbose",
      ...(model ? ["--model", model] : []),
    ];
    const cwd = join(this.d.dataDir, "workers");
    const proc = (this.d.spawn ?? ((c, a, o) => nodeSpawn(c, a, { cwd: o.cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })))(exe, args, { cwd });
    const w: Running = { name, proc, startedAt: Date.now() };
    this.workers.set(name, w);
    w.log = this.openLog(name);
    w.log?.write(`\n=== ${new Date().toISOString()} ${name} started\n`);
    let buf = "";
    proc.stdout?.on("data", (chunk: Buffer) => {
      buf += chunk.toString("utf8");
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        const s = summarize(line);
        if (s) w.log?.write(`${new Date().toISOString().slice(11, 19)} ${s}\n`);
      }
    });
    proc.stderr?.on("data", (chunk: Buffer) => w.log?.write(`stderr: ${chunk.toString("utf8").slice(0, 2000)}`));
    proc.on("error", (e) => w.log?.write(`error: ${e.message}\n`));
    proc.on("exit", (code) => {
      w.log?.write(`=== ${new Date().toISOString()} ${name} stopped (${code})\n`);
      w.log?.end();
      this.workers.delete(name);
      // A worker that keeps failing at once (signed out of Claude, CLI broken): wait two minutes, say why.
      if (code && Date.now() - w.startedAt < 30_000) {
        this.crashes = [...this.crashes.filter((t) => Date.now() - t < 120_000), Date.now()];
        if (this.crashes.length >= 3) {
          this.pausedUntil = Date.now() + 120_000;
          this.problem = "Claude workers keep stopping right after they start. Is Claude Code signed in on this PC? Trying again in two minutes.";
        }
      } else if (!code) {
        this.problem = undefined;
      }
      void this.check();
    });
  }

  private openLog(name: string): WriteStream | undefined {
    try {
      return createWriteStream(join(this.d.dataDir, "logs", `worker-${name}.log`), { flags: "a" });
    } catch {
      return undefined;
    }
  }

  /** The MCP config workers use: Flow's own server, with the local token. */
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

/** One readable log line from a worker's stream-json output (tool calls, errors and its report; never images). */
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
