// The engine (docs/01-architecture.md §7.3): runs each production's plan. It starts every task whose dependencies are
// done, within three rules: one Director task at a time per production, one Studio-editing task at a time on the PC,
// and nothing new while paused. Failures retry within limits, then wait for the person. Every change is an event.

import { copyFile, mkdir, rm } from "node:fs/promises";
import { extname, join } from "node:path";
import type { Approval, Asset, Command, NewEvent, NewProductionRequest, Production, Task, UserFacingError } from "@syra-flow/shared";
import type { Paths } from "../config/paths.ts";
import type { Settings } from "../config/settings.ts";
import { ProviderError } from "../capabilities/types.ts";
import type { ToolCenter } from "../capabilities/registry.ts";
import { runDirectorLoop } from "../director/loop.ts";
import { DirectorError, type ModelClient } from "../director/model.ts";
import { DIRECTOR_TASKS, type TaskServices } from "../director/tasks.ts";
import { buildBrief, buildSystem } from "../director/prompts.ts";
import type { SkillCatalog } from "../skills/catalog.ts";
import { StudioError, type StudioClient } from "../studio/client.ts";
import { openInStudio } from "../studio/launcher.ts";
import type { ProductionStore } from "../store/productionStore.ts";
import { downstream, initialPlan, KIND_INFO } from "./plan.ts";
import { afterDirector, EXECUTORS, type ExecContext } from "./executors.ts";

export const STUDIO_PAUSE = "SYRA Studio isn't open. The production carries on by itself once it is.";
export const NEXT_PHASE_PAUSE = "Everything up to here is done and saved, and the narration is timed in your SYRA Studio project. Building the scenes, the quality check and the final render arrive in the next build of SYRA Creative Flow.";

export interface EngineDeps {
  store: ProductionStore;
  skills: SkillCatalog;
  studio: StudioClient;
  tools: ToolCenter;
  model: ModelClient;
  settings: () => Settings;
  paths: Paths;
}

/** Automatic attempts per executor kind before the person is asked. Studio edits are never repeated blindly. */
const MAX_AUTO = { director: 2, capability: 3, studio: 1 } as const;

class Mutex {
  private tail = Promise.resolve();
  lock<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn);
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

interface RunState {
  looping: boolean;
  running: Map<string, Promise<void>>;
  controllers: Map<string, AbortController>;
  directorBusy: boolean;
  wake: () => void;
  wakeSignal: Promise<void>;
}

export class Engine {
  private readonly runs = new Map<string, RunState>();
  private readonly answers = new Map<string, { resolve: (a: { choice: string; note?: string }) => void; reject: (e: Error) => void }>();
  private readonly resumeWaiters = new Map<string, (() => void)[]>();
  private readonly studioLock = new Mutex();
  private assetSeq = 0;

  constructor(private readonly d: EngineDeps) {
    d.studio.onState((s) => {
      if (s === "connected") void this.onStudioBack();
    });
  }

  // ---------------------------------------------------------------- lifecycle

  async create(req: NewProductionRequest): Promise<string> {
    const now = new Date();
    const firstLine = req.script.split(/\n/).map((l) => l.trim()).find(Boolean) ?? "New production";
    const title = firstLine.length > 60 ? `${firstLine.slice(0, 58)}…` : firstLine;
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "production";
    const id = `${now.toISOString().slice(0, 10).replace(/-/g, "")}-${slug}-${Math.random().toString(36).slice(2, 6)}`;
    const s = this.d.settings();
    const production: Production = {
      id,
      title,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      status: "draft",
      seq: 0,
      input: { script: req.script, language: "auto", aspect: req.aspect, style: req.style, voice: req.voice, instructions: req.instructions, referenceAssetIds: [], approvals: req.approvals },
      directorState: "idle",
      activity: [],
      plan: initialPlan(),
      scenes: [],
      studio: { connection: this.d.studio.state === "connected" ? "connected" : "unknown" },
      assets: [],
      decisions: [],
      approvals: [],
      skillsLoaded: [],
      cost: { spentUsd: 0, limitUsd: s.spendLimitUsd },
    };
    await this.d.store.create(production);
    for (const ref of req.referenceAssetIds) {
      const staged = join(this.d.paths.dataDir, "uploads", ref);
      try {
        await this.addAsset(id, { kind: "reference", title: ref.replace(/^[a-z0-9]+-/, ""), mime: mimeOf(ref), copyFrom: staged, source: "You" });
      } catch {
        /* an upload that vanished is skipped */
      }
    }
    await this.emit(id, { type: "director.started", data: {} });
    this.start(id);
    return id;
  }

  /** On server start: put interrupted tasks back in the queue and continue every production that was running. */
  async recover(): Promise<void> {
    for (const p of this.d.store.all()) {
      if (p.status === "completed" || p.status === "cancelled" || p.status === "failed" || p.status === "draft") continue;
      for (const t of p.plan?.tasks ?? []) {
        if (t.status === "running" || t.status === "waiting_for_approval") await this.emit(p.id, { type: "task.queued", taskId: t.id, data: {} });
      }
      if (p.status === "paused" && p.pauseReason === STUDIO_PAUSE) {
        if ((await this.d.studio.connect()) !== "connected") continue;
        await this.emit(p.id, { type: "studio.connected", data: {} });
        await this.emit(p.id, { type: "production.resumed", data: {} });
      }
      if (this.store(p.id).status !== "paused") this.start(p.id);
    }
  }

  private store(id: string): Production {
    const p = this.d.store.get(id);
    if (!p) throw new Error(`no production ${id}`);
    return p;
  }

  private emit(id: string, e: NewEvent): Promise<Production> {
    return this.d.store.append(id, e);
  }

  private state(id: string): RunState {
    let st = this.runs.get(id);
    if (!st) {
      st = { looping: false, running: new Map(), controllers: new Map(), directorBusy: false, wake: () => {}, wakeSignal: Promise.resolve() };
      this.resetWake(st);
      this.runs.set(id, st);
    }
    return st;
  }

  private resetWake(st: RunState) {
    st.wakeSignal = new Promise<void>((ok) => (st.wake = ok));
  }

  start(id: string): void {
    const st = this.state(id);
    st.wake();
    if (st.looping) return;
    st.looping = true;
    void this.loop(id)
      .catch((e) => console.error(`[engine] ${id}:`, e))
      .finally(() => (st.looping = false));
  }

  private async loop(id: string): Promise<void> {
    const st = this.state(id);
    for (;;) {
      const p = this.store(id);
      if (p.status === "cancelled" || p.status === "completed" || p.status === "failed") return;
      const sleep = st.wakeSignal;
      if (p.status !== "paused") {
        await this.startReady(id, st);
        if (st.running.size === 0) {
          const settled = await this.settle(id);
          if (settled === "stop") return;
        }
      }
      await Promise.race([sleep, ...st.running.values()]);
      if (st.wakeSignal === sleep) this.resetWake(st);
    }
  }

  /** Nothing running: finish, wait for the person, or pause because the rest isn't built yet. */
  private async settle(id: string): Promise<"wait" | "stop"> {
    const p = this.store(id);
    const tasks = p.plan?.tasks ?? [];
    if (tasks.some((t) => t.status === "failed" || t.status === "needs_review")) {
      if (p.status !== "waiting_for_user") await this.emit(id, { type: "production.updated", data: { status: "waiting_for_user" } });
      return "wait";
    }
    if (p.approvals.some((a) => a.status === "open")) return "wait";
    const left = tasks.filter((t) => t.status !== "completed" && t.status !== "skipped");
    if (!left.length) {
      await this.emit(id, { type: "director.activity", data: { text: "Every planned step is done." } });
      await this.emit(id, { type: "production.paused", data: { reason: "Every planned step is done." } });
      return "stop";
    }
    if (left.some((t) => !KIND_INFO[t.kind].implemented)) {
      await this.emit(id, { type: "director.activity", data: { text: "That's as far as this version goes: the scenes are built in the next one." } });
      await this.emit(id, { type: "production.paused", data: { reason: NEXT_PHASE_PAUSE } });
      return "stop";
    }
    return "wait";
  }

  private async startReady(id: string, st: RunState): Promise<void> {
    const p = this.store(id);
    const tasks = p.plan?.tasks ?? [];
    const done = new Set(tasks.filter((t) => t.status === "completed").map((t) => t.id));
    for (const t of tasks) {
      if (st.running.has(t.id)) continue;
      if (!(t.status === "pending" || t.status === "queued" || t.status === "stale")) continue;
      if (!t.deps.every((d) => done.has(d))) continue;
      if (!KIND_INFO[t.kind].implemented) continue;
      if (t.status !== "queued") await this.emit(id, { type: "task.queued", taskId: t.id, data: {} });
      if (t.executor === "director") {
        if (st.directorBusy) continue;
        st.directorBusy = true;
      }
      const limit = p.cost.limitUsd;
      if (limit != null && p.cost.spentUsd >= limit) {
        if (t.executor === "director") st.directorBusy = false;
        await this.emit(id, { type: "production.paused", data: { reason: `This production reached its spend limit ($${limit.toFixed(2)}). Raise the limit in Settings, then resume.` } });
        return;
      }
      const run = this.runTask(id, t.id).finally(() => {
        st.running.delete(t.id);
        st.controllers.delete(t.id);
        if (t.executor === "director") st.directorBusy = false;
        st.wake();
      });
      st.running.set(t.id, run);
    }
  }

  // ---------------------------------------------------------------- one task

  private async runTask(id: string, taskId: string): Promise<void> {
    const st = this.state(id);
    const controller = new AbortController();
    st.controllers.set(taskId, controller);
    const t0 = this.store(id).plan!.tasks.find((t) => t.id === taskId)!;
    const attempt = t0.attempts.length + 1;
    if (this.store(id).status === "waiting_for_user" && !this.store(id).approvals.some((a) => a.status === "open")) {
      await this.emit(id, { type: "production.updated", data: { status: "running" } });
    }
    await this.emit(id, { type: "task.started", taskId, data: { attempt } });
    try {
      const out = await this.execute(id, t0, controller.signal);
      await this.emit(id, { type: "task.completed", taskId, data: { summary: out.summary, assetIds: out.assetIds } });
    } catch (e) {
      if (controller.signal.aborted || this.store(id).status === "cancelled") return;
      await this.onFailure(id, t0, attempt, e);
    }
  }

  private async onFailure(id: string, t: Task, attempt: number, e: unknown): Promise<void> {
    if (e instanceof StudioError && (e.code === "not_running" || e.code === "connection_lost")) {
      await this.emit(id, { type: "studio.unavailable", data: { reason: "not_running" } });
      await this.emit(id, { type: "task.queued", taskId: t.id, data: {} });
      await this.emit(id, { type: "production.paused", data: { reason: STUDIO_PAUSE } });
      return;
    }
    if (e instanceof StudioError && e.code === "taken_over") {
      await this.emit(id, { type: "studio.user_took_over", data: {} });
      await this.emit(id, { type: "task.needs_review", taskId: t.id, data: { reason: "You took over in SYRA Studio during this step. Your edits are kept; press Try again to carry on from them." } });
      return;
    }
    const err = userError(e);
    if (!(e instanceof DirectorError || e instanceof ProviderError || e instanceof StudioError)) console.error(`[engine] ${id}/${t.id}:`, e);
    await this.emit(id, { type: "task.failed", taskId: t.id, data: { error: err } });
    if (err.retryable && attempt < MAX_AUTO[t.executor] && err.code !== "no_key") {
      await this.emit(id, { type: "director.activity", taskId: t.id, data: { text: `${t.title} didn't work the first time. Trying again.` } });
      await new Promise((ok) => setTimeout(ok, 1500 * attempt));
      if (this.store(id).status === "cancelled") return;
      await this.emit(id, { type: "task.queued", taskId: t.id, data: {} });
      return;
    }
    if (!err.retryable) await this.emit(id, { type: "production.failed", data: { error: err } });
  }

  private async execute(id: string, t: Task, signal: AbortSignal): Promise<{ summary?: string; assetIds?: string[] }> {
    const spec = DIRECTOR_TASKS[t.kind];
    if (spec) return this.runDirector(id, t, spec, signal);
    const exec = EXECUTORS[t.kind];
    if (!exec) throw new DirectorError("api", `${t.title} isn't available in this version.`, false);
    const ctx: ExecContext = {
      production: () => this.store(id),
      task: t,
      emit: (e) => this.emit(id, e).then(() => undefined),
      studio: this.d.studio,
      tools: this.d.tools,
      assetsDir: this.d.store.assetsDir(id),
      newAssetId: () => this.newAssetId(),
      addAsset: (a) => this.addAsset(id, a),
      signal,
    };
    return KIND_INFO[t.kind].studioEdit ? this.studioLock.lock(() => exec(ctx)) : exec(ctx);
  }

  private async runDirector(id: string, t: Task, spec: NonNullable<(typeof DIRECTOR_TASKS)[keyof typeof DIRECTOR_TASKS]>, signal: AbortSignal) {
    const p = this.store(id);
    const preload = [...new Map([...this.d.skills.forKind(t.kind), ...t.skills.map((s) => this.d.skills.get(s.id)).filter((s) => !!s)].map((s) => [s.id, s])).values()];
    for (const sk of preload) if (!this.store(id).skillsLoaded.some((x) => x.id === sk.id)) await this.emit(id, { type: "skill.loaded", taskId: t.id, data: { skill: this.d.skills.use(sk) } });
    const services: TaskServices = {
      production: () => this.store(id),
      task: t,
      emit: (e) => this.emit(id, e).then(() => undefined),
      skills: this.d.skills,
      studio: this.d.studio,
      tools: this.d.tools,
      addAsset: (a) => this.addAsset(id, a),
      newAssetId: () => this.newAssetId(),
      assetsDir: this.d.store.assetsDir(id),
      askUser: (a, toolUseId) => this.askUser(id, a, toolUseId, signal),
      approvalsMode: p.input.approvals,
    };
    const tools = spec.tools(services);
    await mkdir(this.d.store.directorDir(id), { recursive: true });
    const output = await runDirectorLoop({
      model: this.d.model,
      modelId: this.d.settings().directorModel,
      effort: spec.effort,
      system: buildSystem(this.d.skills),
      firstMessage: buildBrief(p, t, spec.goal, preload),
      tools,
      transcriptFile: join(this.d.store.directorDir(id), `${t.id}.json`),
      signal,
      gate: () => this.whileRunning(id, signal),
      onCost: (usd) => void this.emit(id, { type: "cost.recorded", taskId: t.id, data: { usd, what: `Director: ${t.title}` } }),
      recoverToolUse: async (name, toolUseId, input) => {
        const tool = tools.find((x) => x.name === name);
        if (tool && (name === "ask_user" || name === "submit_result")) {
          const parsed = tool.schema.safeParse(input);
          if (parsed.success) return tool.run(parsed.data, toolUseId);
        }
        return null;
      },
    });
    return afterDirector(
      {
        production: () => this.store(id),
        task: t,
        emit: (e) => this.emit(id, e).then(() => undefined),
        studio: this.d.studio,
        tools: this.d.tools,
        assetsDir: this.d.store.assetsDir(id),
        newAssetId: () => this.newAssetId(),
        addAsset: (a) => this.addAsset(id, a),
        signal,
        skills: this.d.skills,
      },
      output,
    );
  }

  /** Resolves when the production may continue: immediately, or after the person resumes. */
  private async whileRunning(id: string, signal: AbortSignal): Promise<void> {
    while (this.store(id).status === "paused") {
      if (signal.aborted) return;
      await new Promise<void>((ok) => {
        const list = this.resumeWaiters.get(id) ?? [];
        list.push(ok);
        this.resumeWaiters.set(id, list);
      });
    }
  }

  private releaseResumeWaiters(id: string) {
    for (const ok of this.resumeWaiters.get(id) ?? []) ok();
    this.resumeWaiters.delete(id);
  }

  // ---------------------------------------------------------------- approvals

  private async askUser(id: string, a: Omit<Approval, "id" | "status" | "createdAt">, toolUseId: string, signal: AbortSignal): Promise<{ choice: string; note?: string }> {
    const approvalId = `ap-${toolUseId.replace(/[^A-Za-z0-9]/g, "").slice(-12)}`;
    const existing = this.store(id).approvals.find((x) => x.id === approvalId);
    if (existing?.status === "resolved" && existing.resolution) return { choice: existing.resolution.choice, note: existing.resolution.note };
    if (!existing) await this.emit(id, { type: "approval.required", taskId: a.taskId, data: { approval: { ...a, id: approvalId, status: "open", createdAt: new Date().toISOString() } } });
    return new Promise((resolve, reject) => {
      this.answers.set(approvalId, { resolve, reject });
      signal.addEventListener("abort", () => reject(new DirectorError("stopped", "Stopped.", false)), { once: true });
    });
  }

  // ---------------------------------------------------------------- commands

  async command(id: string, c: Command): Promise<void> {
    const p = this.store(id);
    const st = this.state(id);
    switch (c.type) {
      case "pause":
        if (p.status === "running" || p.status === "waiting_for_user") await this.emit(id, { type: "production.paused", data: {} });
        return;
      case "resume":
        if (p.status !== "paused") return;
        if (p.pauseReason === STUDIO_PAUSE && (await this.d.studio.connect()) !== "connected") return;
        if (p.pauseReason === STUDIO_PAUSE) await this.emit(id, { type: "studio.connected", data: {} });
        await this.emit(id, { type: "production.resumed", data: {} });
        if (this.store(id).approvals.some((a) => a.status === "open")) await this.emit(id, { type: "production.updated", data: { status: "waiting_for_user" } });
        this.releaseResumeWaiters(id);
        this.start(id);
        return;
      case "cancel":
        if (p.status === "completed" || p.status === "cancelled") return;
        await this.emit(id, { type: "production.cancelled", data: {} });
        for (const [taskId, ctl] of st.controllers) {
          ctl.abort();
          await this.emit(id, { type: "task.failed", taskId, data: { error: { message: "Stopped", retryable: false } } });
        }
        for (const a of p.approvals.filter((x) => x.status === "open")) this.answers.get(a.id)?.reject(new DirectorError("stopped", "Stopped.", false));
        this.releaseResumeWaiters(id);
        st.wake();
        return;
      case "resolve_approval": {
        const a = p.approvals.find((x) => x.id === c.approvalId);
        if (!a || a.status !== "open") return;
        if (!a.options.some((o) => o.id === c.choice)) throw new Error("That isn't one of the options.");
        await this.emit(id, { type: "approval.resolved", data: { approvalId: c.approvalId, choice: c.choice, note: c.note } });
        const waiter = this.answers.get(c.approvalId);
        this.answers.delete(c.approvalId);
        if (waiter) waiter.resolve({ choice: c.choice, note: c.note });
        else this.start(id); // after a restart the Director task resumes from its transcript and reads the answer
        return;
      }
      case "retry_task": {
        const t = p.plan?.tasks.find((x) => x.id === c.taskId);
        if (!t || !(t.status === "failed" || t.status === "needs_review")) return;
        if (p.status === "failed") await this.emit(id, { type: "production.updated", data: { status: "running" } });
        await this.emit(id, { type: "task.queued", taskId: t.id, data: {} });
        if (this.store(id).status === "waiting_for_user") await this.emit(id, { type: "production.updated", data: { status: "running" } });
        this.start(id);
        return;
      }
      case "regenerate_task": {
        const t = p.plan?.tasks.find((x) => x.id === c.taskId);
        if (!t || t.status !== "completed" || st.running.size) throw new Error("Wait until the current step finishes, then redo this one.");
        if (t.kind === "analyze_script") throw new Error("Start a new production to analyse the script again.");
        for (const x of [t.id, ...downstream(p.plan!.tasks, t.id)]) {
          await rm(join(this.d.store.directorDir(id), `${x}.json`), { force: true });
          await this.emit(id, { type: "task.stale", taskId: x, data: { reason: c.note ? `You asked: ${c.note}` : "You asked to redo this step" } });
        }
        if (c.note) await this.emit(id, { type: "instructions.changed", data: { text: c.note } });
        if (this.store(id).status === "paused" && this.store(id).pauseReason) await this.emit(id, { type: "production.resumed", data: {} });
        this.start(id);
        return;
      }
      case "change_instructions":
        await this.emit(id, { type: "instructions.changed", data: { text: c.text } });
        await this.emit(id, { type: "director.activity", data: { text: "Got your note. It applies to every step that hasn't finished yet." } });
        return;
      case "open_in_studio": {
        const r = await openInStudio(this.d.studio, this.d.paths.studioExe, p.studio.projectDir);
        if (r === "not_installed") throw new Error("SYRA Studio isn't installed on this PC.");
        return;
      }
      case "render":
      case "replace_asset":
        throw new Error("That arrives with scene building, in the next build.");
    }
  }

  private async onStudioBack(): Promise<void> {
    for (const p of this.d.store.all()) {
      if (p.status === "paused" && p.pauseReason === STUDIO_PAUSE) {
        await this.emit(p.id, { type: "studio.connected", data: {} });
        await this.emit(p.id, { type: "production.resumed", data: {} });
        this.releaseResumeWaiters(p.id);
        this.start(p.id);
      }
    }
  }

  // ---------------------------------------------------------------- assets

  newAssetId(): string {
    return `as-${Date.now().toString(36)}${(++this.assetSeq).toString(36)}`;
  }

  async addAsset(id: string, a: Omit<Asset, "id" | "createdAt" | "url"> & { copyFrom?: string; id?: string }): Promise<Asset> {
    const assetId = a.id ?? this.newAssetId();
    let file = a.file;
    if (a.copyFrom) {
      file = `${assetId}${extname(a.copyFrom).toLowerCase() || ".bin"}`;
      await copyFile(a.copyFrom, join(this.d.store.assetsDir(id), file));
    }
    const { copyFrom: _c, id: _i, ...rest } = a;
    const asset: Asset = { ...rest, id: assetId, file, createdAt: new Date().toISOString(), url: `/api/productions/${encodeURIComponent(id)}/files/${assetId}` };
    await this.emit(id, { type: "asset.created", taskId: a.taskId, data: { asset } });
    return asset;
  }
}

export function userError(e: unknown): UserFacingError {
  if (e instanceof DirectorError) return { message: e.message, hint: e.hint, retryable: e.retryable, code: e.code };
  if (e instanceof ProviderError) return { message: e.message, retryable: e.retryable && !e.unclear, code: e.code, ...(e.unclear ? { hint: "It may have gone through and been charged. Check before trying again." } : {}) };
  if (e instanceof StudioError) return { message: e.message, retryable: e.code !== "needs_update", code: e.code };
  return { message: "Something went wrong in this step.", hint: "Try again. If it keeps happening, the details are in the Flow Server's log.", retryable: true, code: "internal" };
}

function mimeOf(name: string): string {
  const ext = extname(name).toLowerCase();
  return ({ ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".txt": "text/plain" } as Record<string, string>)[ext] ?? "application/octet-stream";
}
