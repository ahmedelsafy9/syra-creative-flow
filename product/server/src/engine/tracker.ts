// The tracker (docs/02-claude-as-director.md): Claude does the work; this keeps the production straight.
// It hands Claude one task card at a time, checks what comes back, keeps every change in the event log (so the app shows
// it live and a production survives restarts), and carries the person's answers and commands back to Claude.

import { randomUUID } from "node:crypto";
import { copyFile, mkdir, stat, writeFile } from "node:fs/promises";
import { extname, isAbsolute, join } from "node:path";
import type { Approval, ApprovalOption, Asset, AssetKind, Command, NewEvent, NewProductionRequest, Production, Task, TaskKind } from "@syra-flow/shared";
import type { Paths } from "../config/paths.ts";
import type { Settings } from "../config/settings.ts";
import { safeFileName } from "../courses/assemble.ts";
import { brief, OWN_RECORDING, taskCard } from "../director/cards.ts";
import { OUTPUTS, outputShape } from "../director/outputs.ts";
import type { SkillCatalog } from "../skills/catalog.ts";
import type { StudioClient } from "../studio/client.ts";
import { openInStudio } from "../studio/launcher.ts";
import { StudioSession } from "../studio/session.ts";
import type { ProductionStore } from "../store/productionStore.ts";
import { downstream, expandScenes, initialPlan, planFromDirector } from "./plan.ts";
import { varietyProblems } from "../director/variety.ts";

export interface TrackerDeps {
  store: ProductionStore;
  skills: SkillCatalog;
  studio: StudioClient;
  settings: () => Settings;
  paths: Paths;
}

/** A plain refusal Claude can act on (shown to Claude as the tool's error text). */
export class FlowError extends Error {}

const FILE_TYPES: Record<string, { kind: AssetKind; mime: string }> = {
  ".wav": { kind: "voice", mime: "audio/wav" }, ".mp3": { kind: "voice", mime: "audio/mpeg" }, ".m4a": { kind: "voice", mime: "audio/mp4" },
  ".ogg": { kind: "voice", mime: "audio/ogg" }, ".flac": { kind: "voice", mime: "audio/flac" },
  ".png": { kind: "image", mime: "image/png" }, ".jpg": { kind: "image", mime: "image/jpeg" }, ".jpeg": { kind: "image", mime: "image/jpeg" }, ".webp": { kind: "image", mime: "image/webp" },
  ".mp4": { kind: "video", mime: "video/mp4" }, ".mov": { kind: "video", mime: "video/quicktime" }, ".webm": { kind: "video", mime: "video/webm" },
  ".json": { kind: "data", mime: "application/json" }, ".txt": { kind: "data", mime: "text/plain" }, ".srt": { kind: "data", mime: "text/plain" }, ".vtt": { kind: "data", mime: "text/vtt" },
};
const MAX_FILE = 2_000_000_000;
const MAX_DOWNLOAD = 400_000_000;
const AUTO_ATTEMPTS = 2;

export type NextResult =
  | { state: "task"; productionId: string; resumed: boolean; task: { id: string; kind: TaskKind; title: string }; card: string; brief: Record<string, unknown>; submit: unknown; uiUrl: string }
  | { state: "waiting_for_person"; productionId: string; message: string; openQuestions: { id: string; question: string; options: ApprovalOption[] }[] }
  | { state: "paused"; productionId: string; message: string }
  | { state: "stopped" | "done"; productionId: string; message: string };

interface Waiter {
  resolve: (why: string) => void;
}

export class Tracker {
  private readonly waiters = new Map<string, Set<Waiter>>();
  /** When Claude last called with each production (and at all): the app shows whether the Director is there. */
  private readonly seen = new Map<string, number>();
  lastSeen = 0;

  constructor(private readonly d: TrackerDeps) {}

  // ---------------------------------------------------------------- helpers

  private p(id: string): Production {
    const p = this.d.store.get(id);
    if (!p) throw new FlowError(`There is no production "${id}". flow_status lists them.`);
    return p;
  }

  private emit(id: string, e: NewEvent): Promise<Production> {
    return this.d.store.append(id, e).then((p) => {
      this.wake(id, e.type);
      return p;
    });
  }

  private wake(id: string, why: string) {
    for (const w of this.waiters.get(id) ?? []) w.resolve(why);
    this.waiters.delete(id);
  }

  touch(id?: string) {
    this.lastSeen = Date.now();
    if (id) this.seen.set(id, Date.now());
  }

  directorSeenAt(id?: string): number | undefined {
    return id ? this.seen.get(id) : this.lastSeen || undefined;
  }

  inboxDir(id: string): string {
    return join(this.d.store.dir(id), "inbox");
  }

  uiUrl(id: string): string {
    return `http://127.0.0.1:${this.d.settings().port}/#/p/${encodeURIComponent(id)}`;
  }

  private task(p: Production, taskId: string): Task {
    const t = p.plan?.tasks.find((x) => x.id === taskId);
    if (!t) throw new FlowError(`Production ${p.id} has no task "${taskId}". flow_next gives the current one.`);
    return t;
  }

  // ---------------------------------------------------------------- productions

  /** A production prepared in the app, waiting for Claude to claim it. */
  async prepare(req: NewProductionRequest): Promise<string> {
    const id = await this.create(req);
    await this.emit(id, { type: "director.activity", data: { text: "Waiting for an agent. Tell your agent: make my SYRA Creative Flow production." } });
    return id;
  }

  /** Claude starts a production straight from a script. */
  async start(req: NewProductionRequest): Promise<string> {
    const id = await this.create(req);
    await this.claim(id);
    return id;
  }

  private async create(req: NewProductionRequest): Promise<string> {
    const now = new Date();
    const firstLine = req.script.split(/\n/).map((l) => l.trim()).find(Boolean) ?? "New production";
    const title = firstLine.length > 60 ? `${firstLine.slice(0, 58)}…` : firstLine;
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "production";
    const id = `${now.toISOString().slice(0, 10).replace(/-/g, "")}-${slug}-${Math.random().toString(36).slice(2, 6)}`;
    const production: Production = {
      id,
      title,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      status: "draft",
      seq: 0,
      input: { script: req.script, language: "auto", aspect: req.aspect, style: req.style, voice: req.voice, instructions: req.instructions, directionPrompt: req.directionPrompt || undefined, referenceAssetIds: [], approvals: req.approvals, skills: this.d.skills.resolveChoice(req.skills), ...(req.saveFolder ? { saveFolder: req.saveFolder } : {}), ...(req.realScenes ? { realScenes: req.realScenes } : {}) },
      directorState: "idle",
      activity: [],
      plan: initialPlan(),
      scenes: [],
      studio: { connection: this.d.studio.state === "connected" ? "connected" : "unknown" },
      assets: [],
      decisions: [],
      approvals: [],
      skillsLoaded: [],
      cost: { spentUsd: 0, limitUsd: null },
    };
    await this.d.store.create(production);
    await mkdir(this.inboxDir(id), { recursive: true });
    for (const ref of req.referenceAssetIds) {
      try {
        await this.addAsset(id, { path: join(this.d.paths.dataDir, "uploads", ref), kind: "reference", title: ref.replace(/^[a-z0-9]+-/, ""), source: "You" });
      } catch {
        /* an upload that vanished is skipped */
      }
    }
    // The person's own voice-over: it is the narration, so the voice steps use it as it is (cards.ts, ownRecording).
    if (req.voiceUploadId) await this.addAsset(id, { path: join(this.d.paths.dataDir, "uploads", req.voiceUploadId), kind: "voice", title: OWN_RECORDING, source: "You" });
    return id;
  }

  async claim(id: string): Promise<void> {
    const p = this.p(id);
    if (p.status !== "draft") return;
    await this.emit(id, { type: "director.started", data: {} });
    await this.emit(id, { type: "director.activity", data: { text: "The agent is on it." } });
  }

  // ---------------------------------------------------------------- the loop

  /** The skills this production uses: chosen when it was made, or (older productions) the ones on by default. */
  chosenSkills(p: Production): string[] {
    return p.input.skills ?? this.d.skills.defaultIds();
  }

  private briefSkills(chosen: string[]) {
    return chosen
      .map((id) => this.d.skills.find(id))
      .filter((s) => !!s && !s.always)
      .map((s) => ({ id: s!.id, title: s!.title, whole: !s!.appliesTo.length }));
  }

  /** The next thing for Claude: a task card (marking it started), or why there is none right now. */
  async next(id: string): Promise<NextResult> {
    let p = this.p(id);
    if (p.status === "draft") await this.claim(id), (p = this.p(id));
    if (p.status === "cancelled") return { state: "stopped", productionId: id, message: "The person stopped this production. Stop working on it." };
    if (p.status === "completed") return { state: "done", productionId: id, message: "This production is finished." };
    if (p.status === "paused") return { state: "paused", productionId: id, message: `The person paused this production${p.pauseReason ? ` (${p.pauseReason})` : ""}. Stop, tell them, and call flow_wait to continue when they resume.` };
    if (this.rendering.has(id)) return { state: "waiting_for_person", productionId: id, message: "SYRA Creative Flow is rendering the final video in SYRA Studio itself. Don't render; flow_wait until it finishes.", openQuestions: [] };
    const open = p.approvals.filter((a) => a.status === "open");
    const tasks = p.plan?.tasks ?? [];
    const blocked = tasks.find((t) => t.status === "failed" || t.status === "needs_review");
    if (open.length || blocked) {
      return {
        state: "waiting_for_person",
        productionId: id,
        message: open.length
          ? "A question is open. Ask the person in the chat too, then flow_wait (or flow_answer if they answer in the chat)."
          : `"${blocked!.title}" failed and is waiting for the person to press Try again in the app (or tell you to retry). flow_wait until they do.`,
        openQuestions: open.map((a) => ({ id: a.id, question: a.question, options: a.options })),
      };
    }
    const running = tasks.find((t) => t.status === "running" || t.status === "waiting_for_approval");
    const done = new Set(tasks.filter((t) => t.status === "completed" || t.status === "skipped").map((t) => t.id));
    const ready = running ?? tasks.find((t) => (t.status === "pending" || t.status === "queued" || t.status === "stale") && t.deps.every((x) => done.has(x)));
    if (!ready) {
      if (tasks.every((t) => done.has(t.id))) return { state: "done", productionId: id, message: "Every planned task is done." };
      return { state: "waiting_for_person", productionId: id, message: "Nothing can start yet.", openQuestions: [] };
    }
    if (!running) await this.emit(id, { type: "task.started", taskId: ready.id, data: { attempt: ready.attempts.length + 1 } });
    p = this.p(id);
    const t = this.task(p, ready.id);
    const chosen = this.chosenSkills(p);
    const skillIds = new Set([...this.d.skills.forKind(t.kind, chosen).filter((s) => !s.always).map((s) => s.id), ...t.skills.map((s) => s.id).filter((s) => chosen.includes(s))]);
    const skills = [...skillIds].map((s) => this.d.skills.find(s)).filter((s) => !!s);
    for (const s of skills) if (!p.skillsLoaded.some((x) => x.id === s.id)) await this.emit(id, { type: "skill.loaded", taskId: t.id, data: { skill: this.d.skills.use(s) } });
    p = this.p(id);
    const assetsDir = this.d.store.assetsDir(id);
    return {
      state: "task",
      productionId: id,
      resumed: !!running,
      task: { id: t.id, kind: t.kind, title: t.title },
      card: taskCard(
        { p, t, inboxDir: this.inboxDir(id), assetsDir, voiceRoute: (["fish", "ai-studio", "own"].includes(p.input.voice ?? "") ? p.input.voice : this.d.settings().voiceRoute) as "fish" },
        skills.map((s) => ({ id: s.id, title: s.title, body: s.body, ...(s.source !== "built-in" && s.hasFiles ? { dir: s.dir } : {}) })),
      ),
      brief: brief(p, assetsDir, this.briefSkills(chosen)),
      submit: outputShape(t.kind),
      uiUrl: this.uiUrl(id),
    };
  }

  /** Checks Claude's output for a task and records it. A bad output is refused with the reason, nothing recorded. */
  async submit(id: string, taskId: string, output: unknown): Promise<NextResult> {
    const p = this.p(id);
    const t = this.task(p, taskId);
    // The person said render and the app finished the preview step itself: nothing to hand in.
    if (t.kind === "preview_gate" && t.status === "completed") return this.next(id);
    if (t.status !== "running" && t.status !== "waiting_for_approval") throw new FlowError(`"${t.title}" isn't in progress (it is ${t.status}). flow_next gives the current task.`);
    const parsed = OUTPUTS[t.kind].safeParse(output);
    if (!parsed.success) {
      throw new FlowError(`That output doesn't match: ${parsed.error.issues.slice(0, 6).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")}. Fix it and submit again.`);
    }
    const out = parsed.data as any;
    const asset = (aid?: string) => (aid ? p.assets.find((a) => a.id === aid) : undefined);
    const resolved = (kind: Approval["kind"]) => p.approvals.some((a) => a.taskId === t.id && a.kind === kind && a.status === "resolved");
    let summary = "Done";
    let assetIds: string[] | undefined;

    switch (t.kind) {
      case "analyze_script": {
        const plan = (() => {
          try {
            return planFromDirector(p.plan!, out.plan.tasks, out.plan.summary, (sid) => {
              const s = this.d.skills.find(sid);
              return s && this.chosenSkills(p).includes(sid) ? this.d.skills.use(s) : undefined;
            });
          } catch (e) {
            throw new FlowError(`The plan can't run: ${(e as Error).message} Fix it and submit again.`);
          }
        })();
        if (!plan.tasks.some((x) => x.kind === "preview_gate")) throw new FlowError("The plan needs a preview_gate before the render: the person always sees the video first.");
        await this.emit(id, { type: "director.analysis.completed", taskId, data: { summary: out.summary, keyPoints: out.keyPoints, estimatedDurationSec: out.estimatedDurationSec, language: out.language, languageCode: out.languageCode, audience: out.audience, narration: out.narration, risks: out.risks } });
        await this.emit(id, { type: "production.updated", data: { title: out.title } });
        await this.emit(id, { type: "plan.updated", data: { plan } });
        summary = `${p.input.script.trim().split(/\s+/).length} words · ${out.keyPoints.length} key points · about ${Math.round(out.estimatedDurationSec)} s`;
        break;
      }
      case "creative_direction": {
        if (p.input.approvals === "guided" && !resolved("direction")) throw new FlowError('Guided mode: show the person the direction with flow_ask (kind "direction") and get their yes before submitting.');
        for (const aid of [out.look.thumbnailAssetId, out.voice.sampleAssetId]) if (aid && !asset(aid)) throw new FlowError(`There is no asset ${aid}.`);
        await this.emit(id, { type: "director.direction.chosen", taskId, data: { direction: { summary: out.summary, why: out.why, tone: out.tone, audience: out.audience, pacing: out.pacing, durationTargetSec: out.durationTargetSec, sceneCount: out.sceneCount, look: out.look, voice: { provider: { fish: "Fish Audio", "ai-studio": "Google AI Studio", own: "Your recording" }[out.voice.route as "fish"], voiceName: out.voice.voiceName, description: out.voice.description, sampleAssetId: out.voice.sampleAssetId, voiceId: out.voice.voiceId, delivery: out.voice.delivery, route: out.voice.route }, concept: out.concept } } });
        summary = `${out.look.name} · ${out.voice.voiceName}`;
        assetIds = [out.look.thumbnailAssetId, out.voice.sampleAssetId].filter(Boolean);
        break;
      }
      case "voice": {
        const a = asset(out.assetId);
        if (!a || a.kind !== "voice") throw new FlowError(`${out.assetId} isn't a registered voice asset. Register the narration with flow_add_asset(kind "voice", title "Narration").`);
        summary = `${out.durationSec.toFixed(1)} s of narration`;
        assetIds = [a.id];
        break;
      }
      case "voice_review": {
        const yes = p.approvals.find((a) => a.taskId === t.id && a.kind === "voice" && a.status === "resolved" && a.resolution?.choice === "continue");
        if (!yes) throw new FlowError(`The person hasn't approved the narration yet. Play it to them with flow_ask (kind "voice", the narration asset attached, options continue / redo) and flow_wait.`);
        const a = asset(out.assetId);
        if (!a || a.kind !== "voice") throw new FlowError(`${out.assetId} isn't a registered voice asset.`);
        summary = `You approved ${out.durationSec.toFixed(1)} s of narration`;
        assetIds = [a.id];
        break;
      }
      case "studio_setup": {
        try {
          await stat(out.projectDir);
        } catch {
          throw new FlowError(`The folder ${out.projectDir} doesn't exist. Give the project's folder as create_project returned it.`);
        }
        await this.emit(id, { type: "studio.project.created", taskId, data: { projectTitle: out.projectDir.split(/[\\/]/).at(-1) ?? out.projectId, projectDir: out.projectDir, projectId: out.projectId } });
        const narration = [...p.assets].reverse().find((a) => a.kind === "voice" && a.title === "Narration");
        if (narration) await this.emit(id, { type: "studio.media.imported", taskId, data: { assetId: narration.id, path: out.narrationMediaPath } });
        summary = "Project ready, narration imported";
        break;
      }
      case "transcribe_voice": {
        if (out.transcriptAssetId && asset(out.transcriptAssetId)) await this.emit(id, { type: "studio.transcript.ready", taskId, data: { assetId: out.transcriptAssetId, words: out.words } });
        summary = `${out.words} words timed`;
        break;
      }
      case "plan_scenes": {
        // Variety with cohesion (creative-direction 2.0): neighbours differ, nothing dominates, metaphors return only as motifs.
        const problems = varietyProblems(out.scenes, p.direction?.concept);
        if (problems.length) throw new FlowError(`The scene plan repeats itself: ${problems.slice(0, 5).join("; ")}. Change those scenes (keep the direction's motifs and the look) and submit again.`);
        // Everything the plan says about a scene is kept with it: whoever builds the scene reads it in the brief.
        const scenes = (out.scenes as any[]).map((s, i) => ({
          id: `sc-${i + 1}`,
          index: i + 1,
          title: s.title,
          line: s.line,
          startSec: s.startSec,
          endSec: s.endSec,
          visual: s.visual,
          onScreen: s.onScreen,
          motion: s.motion,
          media: s.media,
          purpose: s.purpose,
          composition: s.composition,
          camera: s.camera,
          transition: s.transition,
          ...(s.metaphor ? { metaphor: s.metaphor } : {}),
          ...(s.motif ? { motif: s.motif } : {}),
        }));
        await this.emit(id, { type: "scenes.planned", taskId, data: { scenes } });
        const plan = expandScenes(this.p(id).plan!, scenes.length);
        if (plan !== this.p(id).plan) await this.emit(id, { type: "plan.updated", data: { plan } });
        summary = `${scenes.length} scenes planned`;
        break;
      }
      case "image":
        for (const aid of out.assetIds) if (!asset(aid)) throw new FlowError(`There is no asset ${aid}.`);
        summary = `${out.assetIds.length} picture${out.assetIds.length === 1 ? "" : "s"}`;
        assetIds = out.assetIds;
        break;
      case "build_scene": {
        const scene = p.scenes.find((s) => s.index === out.sceneIndex);
        if (!scene) throw new FlowError(`There is no scene ${out.sceneIndex}.`);
        summary = out.summary;
        if (scene.frameAssetId) assetIds = [scene.frameAssetId];
        break;
      }
      case "assemble":
        summary = out.summary;
        break;
      case "review":
        await this.emit(id, { type: "quality_check.completed", taskId, data: { passed: out.passed, findings: out.findings } });
        summary = out.findings.filter((f: any) => f.fixed).length ? `${out.findings.filter((f: any) => f.fixed).length} issue(s) found and fixed` : out.passed ? "No issues" : "Issues found";
        break;
      case "preview_gate":
        if (!p.approvals.some((a) => a.taskId === t.id && a.kind === "preview" && a.status === "resolved" && a.resolution?.choice === "render")) {
          throw new FlowError('The person hasn\'t said "render" yet. Ask with flow_ask (kind "preview") and flow_wait.');
        }
        summary = "You approved the preview";
        break;
      case "render": {
        const a = asset(out.videoAssetId);
        if (!a || a.kind !== "video") throw new FlowError(`${out.videoAssetId} isn't a registered video. Register the render with flow_add_asset(kind "video").`);
        await this.emit(id, { type: "render.completed", taskId, data: { videoAssetId: a.id } });
        summary = "Final video rendered";
        assetIds = [a.id];
        break;
      }
    }
    await this.emit(id, { type: "task.completed", taskId, data: { summary, assetIds } });
    if (t.kind === "render") {
      await this.emit(id, { type: "production.completed", data: { videoAssetId: out.videoAssetId, durationSec: out.durationSec, studioRenderPath: out.studioRenderPath } });
    }
    return this.next(id);
  }

  /** Claude couldn't finish a task. Retryable failures are handed back once more; after that the person decides. */
  async fail(id: string, taskId: string, message: string, retryable: boolean, hint?: string): Promise<NextResult> {
    const t = this.task(this.p(id), taskId);
    await this.emit(id, { type: "task.failed", taskId, data: { error: { message, hint, retryable } } });
    if (retryable && t.attempts.length < AUTO_ATTEMPTS) {
      await this.emit(id, { type: "task.queued", taskId, data: {} });
      return this.next(id);
    }
    await this.emit(id, { type: "production.updated", data: { status: "waiting_for_user" } });
    return this.next(id);
  }

  // ---------------------------------------------------------------- reporting

  async report(id: string, text: string, taskId?: string) {
    await this.emit(id, { type: "director.activity", taskId, data: { text } });
  }

  async decide(id: string, d: { topic: string; choice: string; reason: string; options?: string[] }) {
    const did = `d-${d.topic.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30)}`;
    await this.emit(id, { type: "decision.recorded", data: { decision: { id: did, at: new Date().toISOString(), ...d } } });
  }

  // ---------------------------------------------------------------- assets

  /** Registers a file into the production: from a local path, an https URL, or text. Returns where it now lives. */
  async addAsset(id: string, a: { path?: string; url?: string; text?: string; kind?: AssetKind; title: string; source?: string; taskId?: string; sceneId?: string; durationSec?: number }): Promise<Asset & { path: string }> {
    this.p(id);
    const assetId = `as-${Date.now().toString(36)}${randomUUID().slice(0, 4)}`;
    const dir = this.d.store.assetsDir(id);
    await mkdir(dir, { recursive: true });
    let ext: string;
    if (a.path) {
      if (!isAbsolute(a.path)) throw new FlowError("Give the file's full path.");
      ext = extname(a.path).toLowerCase();
      if (!FILE_TYPES[ext]) throw new FlowError(`${ext || "That file"} isn't a type SYRA Creative Flow keeps (audio, images, video, JSON or text).`);
      const st = await stat(a.path).catch(() => null);
      if (!st?.isFile()) throw new FlowError(`There is no file at ${a.path}.`);
      if (st.size > MAX_FILE) throw new FlowError("That file is too large.");
      await copyFile(a.path, join(dir, assetId + ext));
    } else if (a.url) {
      ext = await download(a.url, join(dir, assetId));
    } else if (a.text != null) {
      ext = a.kind === "data" && /^\s*[[{]/.test(a.text) ? ".json" : ".txt";
      if (a.text.length > 20_000_000) throw new FlowError("That text is too long.");
      await writeFile(join(dir, assetId + ext), a.text);
    } else throw new FlowError("Give a path, a url or text.");
    const type = FILE_TYPES[ext] ?? { kind: "data" as AssetKind, mime: "application/octet-stream" };
    const asset: Asset = {
      id: assetId,
      kind: a.kind ?? type.kind,
      title: a.title,
      file: assetId + ext,
      mime: type.mime,
      url: `/api/productions/${encodeURIComponent(id)}/files/${assetId}`,
      createdAt: new Date().toISOString(),
      ...(a.taskId ? { taskId: a.taskId } : {}),
      ...(a.sceneId ? { sceneId: a.sceneId } : {}),
      ...(a.durationSec ? { durationSec: a.durationSec } : {}),
      ...(a.source ? { source: a.source } : {}),
    };
    await this.emit(id, { type: "asset.created", taskId: a.taskId, data: { asset } });
    await this.saveCopy(id, asset, join(dir, asset.file!));
    return { ...asset, path: join(dir, asset.file!) };
  }

  /**
   * Books Google Flow credits for a realistic scene before Claude generates it, inside the budget the person approved
   * when they prepared the production (input.realScenes). Past it, the scene is made as motion graphics instead.
   */
  async bookCredits(id: string, credits: number, what: string): Promise<string> {
    const p = this.p(id);
    const budget = p.input.realScenes?.budget ?? 0;
    if (!budget) throw new FlowError("Realistic scenes aren't on for this production, so no Google Flow credits may be spent. Make this scene as motion graphics.");
    const spent = p.flowCredits?.spent ?? 0;
    if (spent + credits > budget) throw new FlowError(`Not booked: that needs ${credits} credits and ${budget - spent} of the ${budget} approved are left. Make this scene as motion graphics instead (or a still, which is free).`);
    await this.emit(id, { type: "credits.booked", data: { credits, what } });
    return `Booked ${credits} credits for ${what}: ${budget - spent - credits} of ${budget} left. Generate it now with exactly the settings you priced.`;
  }

  /**
   * The narration and the final video, copied by themselves into the folder the person chose (input.saveFolder), under
   * the production's title. A newer narration (recorded again) replaces the older one.
   */
  private async saveCopy(id: string, asset: Asset, file: string): Promise<void> {
    const p = this.p(id);
    const folder = p.input.saveFolder;
    const name = asset.kind === "voice" && asset.title === "Narration" ? "Narration" : asset.kind === "video" && asset.title === "Final video" ? "Video" : null;
    if (!folder || !name) return;
    const dest = join(folder, safeFileName(p.title) || p.id);
    try {
      await mkdir(dest, { recursive: true });
      await copyFile(file, join(dest, `${name}${extname(file)}`));
    } catch (e) {
      throw new FlowError(`Saved in the production, but not in ${dest}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}. Check that folder.`);
    }
  }

  /** A frame of the production's Studio project, rendered by Studio itself, shown in the app (and returned to Claude). */
  async captureFrame(id: string, time: number, sceneIndex?: number): Promise<{ asset: Asset; image: { data: string; mimeType: string } }> {
    const p = this.p(id);
    if (!p.studio.projectId) throw new FlowError("This production has no SYRA Studio project yet.");
    const r = await new StudioSession(this.d.studio, p.studio.projectId).call("render_frame", { time }, 300_000);
    const img = r.images[0];
    if (!img) throw new FlowError(`SYRA Studio returned no frame: ${r.text.slice(0, 200)}`);
    const ext = img.mimeType.includes("png") ? ".png" : ".jpg";
    const tmp = join(this.inboxDir(id), `frame-${Date.now()}${ext}`);
    await mkdir(this.inboxDir(id), { recursive: true });
    await writeFile(tmp, Buffer.from(img.data, "base64"));
    const sceneId = sceneIndex ? `sc-${sceneIndex}` : undefined;
    const asset = await this.addAsset(id, { path: tmp, kind: "frame", title: sceneIndex ? `Scene ${sceneIndex} in SYRA Studio` : `Frame at ${time.toFixed(1)} s`, source: "SYRA Studio · render_frame", sceneId });
    if (sceneId) await this.emit(id, { type: "studio.scene.updated", data: { sceneId, frameAssetId: asset.id } });
    else await this.emit(id, { type: "studio.preview.updated", data: { frameAssetId: asset.id } });
    return { asset, image: img };
  }

  /** A look's thumbnail from SYRA Studio's style library, registered so it can be shown to the person. */
  async captureStyle(id: string, styleId: string): Promise<Asset & { path: string }> {
    const r = await this.d.studio.call("get_style", { id: styleId }, 60_000);
    const sample: string | undefined = r.json?.samplePath ?? r.json?.sourcePath;
    if (!sample) throw new FlowError(`SYRA Studio has no files for the look "${styleId}".`);
    const dir = r.json?.samplePath ? join(sample, "..") : join(sample, "..", "..");
    return this.addAsset(id, { path: join(dir, "thumbnail.jpg"), kind: "image", title: `${r.json?.name ?? styleId} look`, source: "SYRA Studio style library" });
  }

  // ---------------------------------------------------------------- questions

  async ask(id: string, a: { taskId?: string; kind: Approval["kind"]; question: string; why: string; options: ApprovalOption[]; assetIds: string[] }): Promise<string> {
    const p = this.p(id);
    const known = new Set(p.assets.map((x) => x.id));
    const approvalId = `ap-${randomUUID().slice(0, 8)}`;
    const taskId = a.taskId ?? p.plan?.tasks.find((t) => t.status === "running")?.id;
    await this.emit(id, { type: "approval.required", taskId, data: { approval: { id: approvalId, kind: a.kind, taskId, question: a.question, why: a.why, options: a.options, assetIds: a.assetIds.filter((x) => known.has(x)), allowNote: true, status: "open", createdAt: new Date().toISOString() } } });
    return approvalId;
  }

  async answer(id: string, approvalId: string, choice: string, note?: string): Promise<void> {
    const a = this.p(id).approvals.find((x) => x.id === approvalId);
    if (!a) throw new FlowError(`There is no question ${approvalId}.`);
    if (a.status !== "open") return;
    if (!a.options.some((o) => o.id === choice)) throw new FlowError(`"${choice}" isn't one of the options: ${a.options.map((o) => o.id).join(", ")}.`);
    await this.emit(id, { type: "approval.resolved", data: { approvalId, choice, note } });
    // "Looks good, render it": the app renders in SYRA Studio itself, so it never waits on a Claude chat (owner,
    // 2026-11-29: the render "did nothing" when no Claude chat was running the production).
    if (a.kind === "preview" && choice === "render") void this.renderInStudio(id, a.taskId);
  }

  /** Productions the app is rendering itself (Claude is told to wait meanwhile). */
  private readonly rendering = new Set<string>();

  /**
   * Renders the final video in SYRA Studio and finishes the production: the preview step is done (the person said
   * render), the render step runs here, and the MP4 comes back as the production's final video. A failure stops the
   * render step with the reason; Try again starts it again.
   */
  async renderInStudio(id: string, gateTaskId?: string): Promise<void> {
    if (this.rendering.has(id)) return;
    this.rendering.add(id);
    let renderTask: Task | undefined;
    try {
      let p = this.p(id);
      const gate = p.plan?.tasks.find((t) => t.id === gateTaskId || (!gateTaskId && t.kind === "preview_gate"));
      if (gate && gate.status !== "completed") await this.emit(id, { type: "task.completed", taskId: gate.id, data: { summary: "You approved the preview" } });
      p = this.p(id);
      renderTask = p.plan?.tasks.find((t) => t.kind === "render" && t.status !== "completed");
      const pid = p.studio.projectId;
      const dir = p.studio.projectDir;
      if (!pid || !dir) throw new FlowError("This production has no SYRA Studio project to render.");
      if (renderTask && renderTask.status !== "running") await this.emit(id, { type: "task.started", taskId: renderTask.id, data: { attempt: renderTask.attempts.length + 1 } });
      await this.emit(id, { type: "director.activity", data: { text: "Rendering the final video in SYRA Studio." } });
      await this.emit(id, { type: "render.started", data: {} });
      const s = new StudioSession(this.d.studio, pid);
      const r = await s.call("render", { preset: "high" }, 120_000);
      if (r.json?.status === "refused_lint_errors") throw new FlowError(`SYRA Studio's check refused the render: ${(r.json.errors ?? []).map((e: any) => e.message).slice(0, 3).join(" | ") || "lint errors"}. Fix them in SYRA Studio (or ask Claude to), then press Try again.`);
      if (!r.json?.job) throw new FlowError(`SYRA Studio didn't start the render: ${r.text.slice(0, 200)}`);
      let last = 0;
      const done = await s.followJob(String(r.json.job), (u) => {
        // A few progress steps, not one per poll.
        if (u.fraction - last < 0.05 && u.fraction < 1) return;
        last = u.fraction;
        void this.emit(id, { type: "render.progress", data: { fraction: u.fraction, label: u.label || "Rendering", ...(u.timeLeftSec != null ? { timeLeftSec: u.timeLeftSec } : {}) } });
      });
      if (done.status !== "complete" || !done.file?.path) throw new FlowError(`The render ${done.status === "cancelled" ? "was stopped" : "failed"}${done.error ? `: ${done.error}` : ""}.`);
      const full = isAbsolute(done.file.path) ? done.file.path : join(dir, done.file.path);
      const video = await this.addAsset(id, { path: full, kind: "video", title: "Final video", source: "SYRA Studio", ...(renderTask ? { taskId: renderTask.id } : {}) });
      await this.emit(id, { type: "render.completed", ...(renderTask ? { taskId: renderTask.id } : {}), data: { videoAssetId: video.id } });
      if (renderTask) await this.emit(id, { type: "task.completed", taskId: renderTask.id, data: { summary: "Final video rendered", assetIds: [video.id] } });
      await this.emit(id, { type: "production.completed", data: { videoAssetId: video.id, durationSec: video.durationSec ?? this.p(id).analysis?.estimatedDurationSec ?? 0, studioRenderPath: full } });
      await this.emit(id, { type: "director.activity", data: { text: "Your video is ready." } });
    } catch (e) {
      const message = (e as Error).message || String(e);
      await this.emit(id, { type: "render.failed", data: { error: { message, retryable: true, hint: "Press Try again: the render starts again in SYRA Studio." } } }).catch(() => {});
      if (renderTask) await this.emit(id, { type: "task.failed", taskId: renderTask.id, data: { error: { message, retryable: true, hint: "Press Try again: the render starts again in SYRA Studio." } } }).catch(() => {});
      await this.emit(id, { type: "production.updated", data: { status: "waiting_for_user" } }).catch(() => {});
    } finally {
      this.rendering.delete(id);
    }
  }

  /**
   * Waits (up to `seconds`) for something the person does: an answer, Try again, resume or stop. Returns what happened,
   * or that nothing did yet (call again).
   */
  async wait(id: string, approvalId: string | undefined, seconds: number): Promise<{ happened: string; answer?: { choice: string; note?: string }; next?: NextResult }> {
    const check = () => {
      const p = this.p(id);
      if (approvalId) {
        const a = p.approvals.find((x) => x.id === approvalId);
        if (!a) throw new FlowError(`There is no question ${approvalId}.`);
        if (a.status === "resolved") return { happened: "answered", answer: { choice: a.resolution!.choice, note: a.resolution!.note } };
      }
      if (p.status === "cancelled") return { happened: "stopped" };
      if (!approvalId && p.status !== "paused" && p.status !== "waiting_for_user") return { happened: "ready" };
      return null;
    };
    const first = check();
    if (first) return first.happened === "answered" ? first : { ...first, next: await this.next(id) };
    const end = Date.now() + Math.max(1, Math.min(seconds, 280)) * 1000;
    while (Date.now() < end) {
      await new Promise<void>((ok) => {
        const w: Waiter = { resolve: () => ok() };
        const set = this.waiters.get(id) ?? new Set();
        set.add(w);
        this.waiters.set(id, set);
        setTimeout(() => {
          set.delete(w);
          ok();
        }, Math.max(50, end - Date.now()));
      });
      const r = check();
      if (r) return r.happened === "answered" ? r : { ...r, next: await this.next(id) };
    }
    return { happened: "nothing yet: call flow_wait again (tell the person you are waiting, if you haven't)" };
  }

  // ---------------------------------------------------------------- the app's commands

  async command(id: string, c: Command): Promise<void> {
    const p = this.p(id);
    switch (c.type) {
      case "pause":
        if (p.status === "running" || p.status === "waiting_for_user" || p.status === "draft") await this.emit(id, { type: "production.paused", data: {} });
        return;
      case "resume":
        if (p.status !== "paused") return;
        await this.emit(id, { type: "production.resumed", data: {} });
        if (p.approvals.some((a) => a.status === "open") || p.plan?.tasks.some((t) => t.status === "failed")) await this.emit(id, { type: "production.updated", data: { status: "waiting_for_user" } });
        return;
      case "cancel":
        if (p.status === "completed" || p.status === "cancelled") return;
        for (const t of p.plan?.tasks ?? []) if (t.status === "running" || t.status === "waiting_for_approval") await this.emit(id, { type: "task.failed", taskId: t.id, data: { error: { message: "Stopped", retryable: false } } });
        await this.emit(id, { type: "production.cancelled", data: {} });
        return;
      case "resolve_approval":
        return this.answer(id, c.approvalId, c.choice, c.note);
      case "retry_task": {
        const t = this.task(p, c.taskId);
        if (t.status !== "failed" && t.status !== "needs_review") return;
        if (t.kind === "render" && p.approvals.some((a) => a.kind === "preview" && a.status === "resolved" && a.resolution?.choice === "render")) {
          await this.emit(id, { type: "production.updated", data: { status: "running" } });
          void this.renderInStudio(id);
          return;
        }
        await this.emit(id, { type: "task.queued", taskId: t.id, data: {} });
        if (!this.p(id).plan!.tasks.some((x) => x.status === "failed" || x.status === "needs_review") && this.p(id).status === "waiting_for_user" && !this.p(id).approvals.some((a) => a.status === "open")) {
          await this.emit(id, { type: "production.updated", data: { status: "running" } });
        }
        return;
      }
      case "regenerate_task": {
        const t = this.task(p, c.taskId);
        if (t.status !== "completed") throw new FlowError("Only a finished step can be redone.");
        if (t.kind === "analyze_script") throw new FlowError("Start a new production to analyse the script again.");
        for (const x of [t.id, ...downstream(p.plan!.tasks, t.id)]) {
          if (this.p(id).plan!.tasks.find((y) => y.id === x)?.status === "completed") await this.emit(id, { type: "task.stale", taskId: x, data: { reason: c.note ? `You asked: ${c.note}` : "You asked to redo this step" } });
        }
        if (c.note) await this.emit(id, { type: "instructions.changed", data: { text: c.note } });
        await this.emit(id, { type: "director.activity", data: { text: `The agent will redo "${t.title}" next.` } });
        return;
      }
      case "change_instructions":
        await this.emit(id, { type: "instructions.changed", data: { text: c.text } });
        await this.emit(id, { type: "director.activity", data: { text: "Your note is with the agent. It applies to every step that hasn't finished yet." } });
        return;
      case "open_in_studio": {
        const r = await openInStudio(this.d.studio, this.d.paths.studioExe, p.studio.projectDir);
        if (r === "not_installed") throw new FlowError("SYRA Studio isn't installed on this PC.");
        return;
      }
      case "render": {
        const gate = p.approvals.find((a) => a.status === "open" && a.kind === "preview");
        if (!gate) throw new FlowError("There is no preview waiting for your yes.");
        return this.answer(id, gate.id, "render");
      }
      case "replace_asset":
        throw new FlowError("Tell the agent which file to use instead; it replaces it and rebuilds what used it.");
    }
  }
}

/** Downloads an https file (no local or private addresses, size-limited). Returns the extension it was saved with. */
export async function download(url: string, stem: string): Promise<string> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new FlowError("That isn't a valid URL.");
  }
  for (let hop = 0; hop < 4; hop++) {
    if (u.protocol !== "https:") throw new FlowError("Only https links can be downloaded.");
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[?::1\]?$|.*\.local$)/i.test(u.hostname) || /^172\.(1[6-9]|2\d|3[01])\./.test(u.hostname)) throw new FlowError("Links to this PC or a private network aren't downloaded.");
    const res = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(300_000) }).catch(() => null);
    if (!res) throw new FlowError("The file couldn't be downloaded.");
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      u = new URL(res.headers.get("location")!, u);
      continue;
    }
    if (!res.ok) throw new FlowError(`The download failed (${res.status}).`);
    const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    const byType: Record<string, string> = { "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/wave": ".wav", "audio/mpeg": ".mp3", "audio/mp3": ".mp3", "audio/mp4": ".m4a", "audio/ogg": ".ogg", "audio/flac": ".flac", "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "video/mp4": ".mp4", "video/webm": ".webm", "application/json": ".json" };
    const fromPath = extname(u.pathname).toLowerCase();
    const ext = byType[type] ?? (FILE_TYPES[fromPath] ? fromPath : "");
    if (!ext) throw new FlowError(`That link isn't audio, an image or a video (${type || "unknown type"}).`);
    const parts: Buffer[] = [];
    let size = 0;
    for await (const chunk of res.body ?? []) {
      size += (chunk as Uint8Array).length;
      if (size > MAX_DOWNLOAD) throw new FlowError("That file is too large.");
      parts.push(Buffer.from(chunk as Uint8Array));
    }
    await writeFile(stem + ext, Buffer.concat(parts));
    return ext;
  }
  throw new FlowError("Too many redirects.");
}
