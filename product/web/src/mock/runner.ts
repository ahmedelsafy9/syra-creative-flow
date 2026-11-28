// Development only. A scripted stand-in for the Flow Server's engine and Director: it emits the real event contract
// through the real reducer and answers the real commands, so the UI is built against the shapes Phase 3 will send.
// Nothing here pretends to be production: every asset is marked `simulated`.

import {
  applyEvent,
  type Approval,
  type Asset,
  type Command,
  type CreativeDirection,
  type FlowEvent,
  type NewEvent,
  type NewProductionRequest,
  type Plan,
  type Production,
  type SceneSummary,
  type Stage,
  type Task,
} from "@syra-flow/shared";
import { LOOKS, lookThumb, sceneFrame } from "./frames.ts";
import type { Scenario } from "./scenarios.ts";

class Cancelled extends Error {}

export interface RunOptions {
  /** Real milliseconds per scripted millisecond is 1 / speed. Infinity runs instantly (seeds). */
  speed: () => number;
  /** Seeds: answer every question with its recommended option and let nothing fail. */
  autoAnswer?: boolean;
  /** Run with no delays (seeds). */
  instant?: boolean;
  /** Seeds: run instantly up to the first question, then wait for the person like a live run. */
  goLiveAtFirstQuestion?: boolean;
  /** Timestamps start here and advance with scripted time (seeds); otherwise wall clock. */
  virtualStart?: number;
  /** Show a voice failure that needs the person's Retry. */
  failVoiceOnce?: boolean;
}

type Resolver<T> = (value: T) => void;

const SKILLS = {
  analysis: { id: "script-analysis", title: "Script analysis", version: "1.0.0" },
  egyptian: { id: "egyptian-arabic-explainer", title: "Egyptian Arabic explainers", version: "1.0.0" },
  direction: { id: "creative-direction", title: "Creative direction", version: "1.0.0" },
  voice: { id: "voice-direction", title: "Voice direction", version: "1.0.0" },
  explainer: { id: "explainer-video", title: "Explainer videos", version: "1.0.0" },
  motion: { id: "hyperframes-motion-design", title: "Motion design in SYRA Studio", version: "1.0.0" },
  quality: { id: "quality-control", title: "Quality control", version: "1.0.0" },
};

const VOICES = {
  warm: { provider: "Fish Audio", voiceName: "Warm Egyptian narrator", description: "Male, mid-30s, unhurried, smiles in the voice" },
  calm: { provider: "Fish Audio", voiceName: "Calm Egyptian narrator", description: "Female, clear and gentle, slightly slower" },
};

export class SimulatedRun {
  readonly id: string;
  private production: Production;
  private readonly events: FlowEvent[] = [];
  private readonly listeners = new Set<() => void>();
  private seq = 0;
  private clock: number;
  private instant: boolean;
  private virtual: boolean;
  private cancelled = false;
  private pausedWaiters: Resolver<void>[] = [];
  private approvalWaiters = new Map<string, Resolver<{ choice: string; note?: string }>>();
  private retryWaiters = new Map<string, Resolver<void>>();
  private studioWaiters: Resolver<void>[] = [];
  private approvalCount = 0;
  private assetCount = 0;
  private direction!: CreativeDirection;
  private voiceAssetId?: string;

  constructor(
    id: string,
    private readonly request: NewProductionRequest,
    private readonly scenario: Scenario,
    private readonly opts: RunOptions,
  ) {
    this.id = id;
    this.clock = opts.virtualStart ?? Date.now();
    this.instant = !!opts.instant;
    this.virtual = opts.virtualStart != null;
    this.production = {} as Production;
    const now = this.now();
    this.emit({
      type: "production.created",
      data: {
        production: {
          id,
          title: scenario.title,
          createdAt: now,
          updatedAt: now,
          status: "draft",
          seq: 0,
          input: { ...request, language: "ar-EG" },
          directorState: "idle",
          activity: [],
          scenes: [],
          studio: { connection: "unknown" },
          assets: [],
          decisions: [],
          approvals: [],
          skillsLoaded: [],
          cost: { spentUsd: 0, limitUsd: 5 },
        },
      },
    });
  }

  get(): Production {
    return this.production;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // ------------------------------------------------------------------ plumbing

  private now(): string {
    return new Date(this.virtual ? this.clock : Date.now()).toISOString();
  }

  private emit(e: NewEvent): void {
    const full = { ...e, seq: ++this.seq, at: this.now(), productionId: this.id } as FlowEvent;
    this.events.push(full);
    this.production = applyEvent(this.production, full);
    for (const l of this.listeners) l();
    // Like the engine: a task whose dependencies are all done is queued.
    if (full.type === "task.completed" || full.type === "plan.updated") {
      const tasks = this.production.plan?.tasks ?? [];
      const done = new Set(tasks.filter((t) => t.status === "completed").map((t) => t.id));
      for (const t of tasks) {
        if ((t.status === "pending" || t.status === "stale") && t.deps.length && t.deps.every((d) => done.has(d))) {
          this.emit({ type: "task.queued", taskId: t.id, data: {} });
        }
      }
    }
  }

  private async wait(ms: number): Promise<void> {
    if (this.cancelled) throw new Cancelled();
    const speed = this.instant ? Infinity : this.opts.speed();
    this.clock += ms;
    if (Number.isFinite(speed)) await new Promise((r) => setTimeout(r, ms / speed));
    else await Promise.resolve();
    while (this.production.status === "paused" && !this.cancelled) await new Promise<void>((r) => this.pausedWaiters.push(r));
    if (this.cancelled) throw new Cancelled();
  }

  private say(text: string, taskId?: string) {
    this.emit({ type: "director.activity", taskId, data: { text } });
  }

  private addAsset(a: Omit<Asset, "id" | "createdAt" | "simulated">): string {
    const id = `as-${++this.assetCount}`;
    this.emit({ type: "asset.created", taskId: a.taskId, data: { asset: { ...a, id, createdAt: this.now(), simulated: true } } });
    return id;
  }

  private async ask(a: Omit<Approval, "id" | "status" | "createdAt">): Promise<{ choice: string; note?: string }> {
    const id = `ap-${++this.approvalCount}`;
    this.emit({ type: "approval.required", taskId: a.taskId, data: { approval: { ...a, id, status: "open", createdAt: this.now() } } });
    if (this.opts.goLiveAtFirstQuestion) {
      this.instant = false;
      this.virtual = false;
    }
    if (this.opts.autoAnswer) {
      const choice = a.options.find((o) => o.recommended)?.id ?? a.options[0]!.id;
      await this.wait(4000);
      this.emit({ type: "approval.resolved", data: { approvalId: id, choice } });
      return { choice };
    }
    const answer = await new Promise<{ choice: string; note?: string }>((r) => this.approvalWaiters.set(id, r));
    if (this.cancelled) throw new Cancelled();
    return answer;
  }

  private async studioReady(): Promise<void> {
    while (this.production.studio.connection !== "connected" && !this.cancelled) {
      await new Promise<void>((r) => this.studioWaiters.push(r));
    }
    if (this.cancelled) throw new Cancelled();
  }

  // ------------------------------------------------------------------ commands

  async send(c: Command): Promise<void> {
    const p = this.production;
    switch (c.type) {
      case "pause":
        if (p.status === "running" || p.status === "waiting_for_user") this.emit({ type: "production.paused", data: {} });
        return;
      case "resume":
        if (p.status === "paused") {
          this.emit({ type: "production.resumed", data: {} });
          if (p.approvals.some((a) => a.status === "open")) this.emit({ type: "production.updated", data: { status: "waiting_for_user" } });
          for (const r of this.pausedWaiters.splice(0)) r();
        }
        return;
      case "cancel":
        if (p.status === "completed" || p.status === "cancelled") return;
        this.cancelled = true;
        for (const t of p.plan?.tasks ?? []) {
          if (t.status === "running" || t.status === "waiting_for_approval") this.emit({ type: "task.failed", taskId: t.id, data: { error: { message: "Cancelled", retryable: false } } });
        }
        this.emit({ type: "production.cancelled", data: {} });
        for (const r of this.pausedWaiters.splice(0)) r();
        for (const r of this.studioWaiters.splice(0)) r();
        for (const [, r] of this.approvalWaiters) r({ choice: "cancel" });
        this.approvalWaiters.clear();
        for (const [, r] of this.retryWaiters) r();
        this.retryWaiters.clear();
        return;
      case "resolve_approval": {
        const r = this.approvalWaiters.get(c.approvalId);
        if (!r) return;
        this.approvalWaiters.delete(c.approvalId);
        this.emit({ type: "approval.resolved", data: { approvalId: c.approvalId, choice: c.choice, note: c.note } });
        r({ choice: c.choice, note: c.note });
        return;
      }
      case "retry_task": {
        const r = this.retryWaiters.get(c.taskId);
        if (!r) return;
        this.retryWaiters.delete(c.taskId);
        this.emit({ type: "production.updated", data: { status: "running" } });
        r();
        return;
      }
      case "open_in_studio":
        if (p.studio.connection !== "connected") {
          this.say("SYRA Studio is open again. Carrying on where we stopped.");
          this.emit({ type: "studio.connected", data: {} });
          if (p.status === "paused") {
            this.emit({ type: "production.resumed", data: {} });
            for (const w of this.pausedWaiters.splice(0)) w();
          }
          for (const w of this.studioWaiters.splice(0)) w();
        }
        return;
      case "change_instructions":
        this.say(`Noted: “${c.text}”. I'll apply it to the scenes that aren't built yet.`);
        return;
      case "regenerate_task":
      case "replace_asset":
      case "render":
        // Wired in Phase 3 (the engine's invalidation). The simulation acknowledges them only.
        this.say(c.type === "replace_asset" ? `Got your file “${c.fileName}”. In the real app this replaces the asset and rebuilds what used it.` : "In the real app this re-runs that step and everything after it.");
        return;
    }
  }

  /** Development triggers. */
  trigger(what: "user_takes_over" | "studio_closes"): void {
    if (what === "studio_closes") {
      if (this.production.studio.connection !== "connected") return;
      this.emit({ type: "studio.unavailable", data: { reason: "not_running" } });
      this.say("SYRA Studio closed. I'll wait and carry on when it's open again.");
      return;
    }
    const t = this.production.plan?.tasks.find((x) => x.kind === "build_scene" && x.status === "running");
    if (!t) return;
    this.takeOver = t.id;
  }
  private takeOver?: string;

  // ------------------------------------------------------------------ the scripted production

  async run(): Promise<void> {
    try {
      await this.script();
    } catch (e) {
      if (!(e instanceof Cancelled)) {
        this.emit({ type: "production.failed", data: { error: { message: "The simulation stopped unexpectedly.", retryable: false } } });
        console.error(e);
      }
    }
  }

  private plan(version: number, full: boolean): Plan {
    const S = this.scenario;
    const stages: Stage[] = [
      { id: "s-understand", kind: "understand", title: "Understand the script", blurb: "What it says, who it's for, how long it runs", taskIds: ["t-analyze"] },
    ];
    const tasks: Task[] = [
      task("t-analyze", "s-understand", "analyze_script", "Read and understand the script", "Everything else depends on knowing the idea, the audience and the length.", [], "director"),
    ];
    if (full) {
      const sceneIds = S.scenes.map((_, i) => `t-scene-${i + 1}`);
      stages.push(
        { id: "s-direction", kind: "direction", title: "Creative direction", blurb: "Look, tone, voice and pacing", taskIds: ["t-direction"] },
        { id: "s-voice", kind: "voice", title: "Narration", blurb: "Voice, then every word timed in SYRA Studio", taskIds: ["t-voice", "t-setup", "t-timing"] },
        { id: "s-scenes", kind: "scenes", title: "Scene plan", blurb: `${S.scenes.length} scenes anchored to the narration`, taskIds: ["t-scenes"] },
        { id: "s-build", kind: "build", title: "Build in SYRA Studio", blurb: "Each scene composed and animated in your project", taskIds: [...sceneIds, "t-mix"] },
        { id: "s-quality", kind: "quality", title: "Quality check", blurb: "Frames, text, timing and sound", taskIds: ["t-review"] },
        { id: "s-preview", kind: "preview", title: "Your preview", blurb: "Watch it in SYRA Studio before the final render", taskIds: ["t-preview"] },
        { id: "s-render", kind: "render", title: "Final render", blurb: "SYRA Studio renders the video", taskIds: ["t-render"] },
      );
      tasks.push(
        task("t-direction", "s-direction", "creative_direction", "Choose the look, tone and voice", "One coherent direction keeps every scene speaking the same language.", ["t-analyze"], "director", [SKILLS.direction, SKILLS.voice]),
        task("t-voice", "s-voice", "voice", "Record the narration", "The narration sets the timing of every scene.", ["t-direction"], "capability", [SKILLS.voice, SKILLS.egyptian]),
        task("t-setup", "s-voice", "studio_setup", "Open a new SYRA Studio project", "Scenes are built where you can preview and edit them.", ["t-voice"], "studio"),
        task("t-timing", "s-voice", "transcribe_voice", "Time every word", "Scenes start on the word that introduces them.", ["t-setup"], "studio"),
        task("t-scenes", "s-scenes", "plan_scenes", "Plan the scenes", "Split the idea into beats the viewer can follow.", ["t-direction"], "director", [SKILLS.explainer]),
        ...S.scenes.map((sc, i) =>
          ({ ...task(sceneIds[i]!, "s-build", "build_scene", `Scene ${i + 1}: ${sc.title}`, "Composed and animated in SYRA Studio, timed to the narration.", ["t-timing", "t-scenes", ...(i ? [sceneIds[i - 1]!] : [])], "director", [SKILLS.motion]), sceneId: `sc-${i + 1}` }),
        ),
        task("t-mix", "s-build", "assemble", "Mix narration and sound", "A soft bed under the voice, never over it.", [sceneIds.at(-1)!], "studio"),
        task("t-review", "s-quality", "review", "Check the whole video", "Catch what a viewer would notice before you do.", ["t-mix"], "director", [SKILLS.quality]),
        task("t-preview", "s-preview", "preview_gate", "Your preview in SYRA Studio", "You see it before anything is final.", ["t-review"], "director"),
        task("t-render", "s-render", "render", "Render the final video", "SYRA Studio renders at full quality.", ["t-preview"], "studio"),
      );
    }
    const total = S.scenes.reduce((s, x) => s + x.seconds, 0);
    // A new plan version keeps the state of tasks that already exist (the engine never forgets finished work).
    const known = new Map((this.production.plan?.tasks ?? []).map((t) => [t.id, t]));
    for (let i = 0; i < tasks.length; i++) {
      const old = known.get(tasks[i]!.id);
      if (old) tasks[i] = { ...tasks[i]!, status: old.status, attempts: old.attempts, output: old.output, startedAt: old.startedAt, endedAt: old.endedAt };
    }
    return {
      version,
      summary: full ? `${stages.length} stages · ${S.scenes.length} scenes · about ${Math.round(total)} seconds` : "Reading the script first",
      stages,
      tasks,
    };
  }

  private async script(): Promise<void> {
    const S = this.scenario;
    const aspect = this.request.aspect;
    const total = S.scenes.reduce((s, x) => s + x.seconds, 0);

    this.emit({ type: "director.started", data: {} });
    this.emit({ type: "studio.connected", data: {} });
    this.emit({ type: "plan.created", data: { plan: this.plan(1, false) } });

    // 1 · Understand
    this.emit({ type: "task.started", taskId: "t-analyze", data: { attempt: 1 } });
    this.emit({ type: "skill.loaded", taskId: "t-analyze", data: { skill: SKILLS.analysis } });
    this.say("Reading the script line by line", "t-analyze");
    await this.wait(2200);
    this.emit({ type: "skill.loaded", taskId: "t-analyze", data: { skill: SKILLS.egyptian } });
    this.say(`It's Egyptian Arabic, about ${Math.round(total)} seconds when spoken calmly`, "t-analyze");
    await this.wait(2000);
    this.say("Finding the one idea everything hangs on", "t-analyze");
    await this.wait(1800);
    this.emit({ type: "director.analysis.completed", taskId: "t-analyze", data: { summary: S.summary, keyPoints: S.keyPoints, estimatedDurationSec: total, language: "Egyptian Arabic" } });
    this.emit({ type: "task.completed", taskId: "t-analyze", data: { summary: `${S.script.split("\n").length} lines · ${S.keyPoints.length} key points · about ${Math.round(total)} s` } });
    this.emit({ type: "cost.recorded", data: { usd: 0.06, what: "Director: script analysis" } });

    this.emit({ type: "plan.updated", data: { plan: this.plan(2, true) } });
    this.emit({
      type: "decision.recorded",
      data: { decision: { id: "d-format", at: this.now(), topic: "Format", choice: "Motion graphics, no generated pictures", reason: "The idea is abstract. Clean diagrams explain it better than photos, and every frame stays editable in SYRA Studio." } },
    });
    this.say("Planned the production: direction first, then narration and scenes side by side");
    await this.wait(1200);

    // 2 · Direction (with the guided check)
    this.emit({ type: "task.started", taskId: "t-direction", data: { attempt: 1 } });
    this.emit({ type: "skill.loaded", taskId: "t-direction", data: { skill: SKILLS.direction } });
    this.say("Comparing looks from the style library", "t-direction");
    await this.wait(2400);
    let lookId = this.request.style && LOOKS[this.request.style] ? this.request.style : S.lookId;
    let voice = this.request.voice === "calm" ? VOICES.calm : VOICES.warm;
    this.say(`${LOOKS[lookId]!.name} fits: calm, clear, easy to read on a phone`, "t-direction");
    await this.wait(1800);
    this.emit({ type: "skill.loaded", taskId: "t-direction", data: { skill: SKILLS.voice } });
    this.say("Auditioning voices for a warm Egyptian narrator", "t-direction");
    await this.wait(2200);

    for (;;) {
      const thumb = this.addAsset({ kind: "image", title: `${LOOKS[lookId]!.name} look`, url: lookThumb(lookId), mime: "image/svg+xml", taskId: "t-direction", source: "SYRA Studio style library" });
      const sample = this.addAsset({ kind: "voice", title: `${voice.voiceName}: sample`, url: "", mime: "audio/wav", taskId: "t-direction", durationSec: 6, source: `${voice.provider}`, costUsd: 0.01 });
      this.direction = {
        summary: `A ${LOOKS[lookId]!.name.toLowerCase()} explainer that feels like a friend explaining over tea.`,
        tone: "Warm, reassuring, a little playful",
        audience: S.audience,
        look: { styleIds: [lookId], name: LOOKS[lookId]!.name, note: "Soft grounds, one accent colour, large Arabic headlines", thumbnailAssetId: thumb },
        voice: { ...voice, sampleAssetId: sample },
        pacing: "Unhurried: a short pause after each idea",
        durationTargetSec: Math.round(total),
        sceneCount: S.scenes.length,
        why: "The topic can feel stressful. A calm look and a warm voice keep it approachable.",
      };
      this.emit({ type: "director.direction.chosen", taskId: "t-direction", data: { direction: this.direction } });
      this.emit({ type: "decision.recorded", data: { decision: { id: "d-look", at: this.now(), topic: "Look", choice: LOOKS[lookId]!.name, reason: "Calm and legible on small screens", options: Object.values(LOOKS).map((l) => l.name) } } });
      this.emit({ type: "decision.recorded", data: { decision: { id: "d-voice", at: this.now(), topic: "Voice", choice: `${voice.voiceName} (${voice.provider})`, reason: voice.description } } });
      this.emit({ type: "cost.recorded", data: { usd: 0.09, what: "Director: creative direction; voice sample" } });

      if (this.request.approvals === "autopilot") break;
      const answer = await this.ask({
        kind: "direction",
        taskId: "t-direction",
        question: "Is this the right direction?",
        why: "Look and voice shape every scene. Changing them later means rebuilding.",
        options: [
          { id: "continue", label: "Yes, continue", recommended: true },
          { id: "look", label: "Try another look" },
          { id: "voice", label: "Try another voice" },
        ],
        assetIds: [thumb, sample],
        allowNote: true,
      });
      if (answer.choice === "continue") break;
      if (answer.choice === "look") {
        lookId = lookId === S.altLookId ? S.lookId : S.altLookId;
        this.say(`Switching the look to ${LOOKS[lookId]!.name}${answer.note ? `, keeping your note in mind: “${answer.note}”` : ""}`, "t-direction");
      } else {
        voice = voice === VOICES.warm ? VOICES.calm : VOICES.warm;
        this.say(`Auditioning another voice: ${voice.voiceName}`, "t-direction");
      }
      await this.wait(2600);
    }
    this.emit({ type: "task.completed", taskId: "t-direction", data: { summary: `${this.direction.look.name} · ${this.direction.voice.voiceName}`, assetIds: [this.direction.look.thumbnailAssetId!] } });

    // 3 · Narration and scene plan run side by side
    await Promise.all([this.narration(total), this.scenePlan()]);

    // 4 · Build
    await this.build(aspect, lookId);

    // 5 · Quality
    await this.review();

    // 6 · Preview gate (repeat after a change)
    for (;;) {
      this.emit({ type: "task.started", taskId: "t-preview", data: { attempt: 1 } });
      this.emit({ type: "studio.preview.updated", data: { frameAssetId: this.production.scenes[0]?.frameAssetId ?? "" } });
      const answer = await this.ask({
        kind: "preview",
        taskId: "t-preview",
        question: "Have a look in SYRA Studio before the final render",
        why: "Rendering takes a few minutes. Anything you change now costs nothing.",
        options: [
          { id: "render", label: "Looks good, render it", recommended: true },
          { id: "change", label: "Change something", description: "Tell the Director what to change" },
        ],
        assetIds: this.production.scenes.map((s) => s.frameAssetId).filter((x): x is string => !!x),
        allowNote: true,
      });
      if (answer.choice === "render") {
        this.emit({ type: "task.completed", taskId: "t-preview", data: { summary: "You approved the preview" } });
        break;
      }
      await this.revise(answer.note ?? "", aspect, lookId);
    }

    // 7 · Render
    await this.renderFinal(total);
  }

  private async narration(total: number): Promise<void> {
    this.emit({ type: "task.started", taskId: "t-voice", data: { attempt: 1 } });
    this.say(`Sending the narration to ${this.direction.voice.provider} with a short pause after each idea`, "t-voice");
    await this.wait(3000);
    if (this.opts.failVoiceOnce && !this.opts.autoAnswer) {
      this.emit({ type: "task.failed", taskId: "t-voice", data: { error: { message: `${this.direction.voice.provider} didn't answer within 60 seconds`, retryable: true, code: "provider_timeout" } } });
      this.say("The voice service didn't answer. Trying once more.", "t-voice");
      await this.wait(1500);
      this.emit({ type: "task.started", taskId: "t-voice", data: { attempt: 2 } });
      await this.wait(3000);
      this.emit({
        type: "task.failed",
        taskId: "t-voice",
        data: { error: { message: `${this.direction.voice.provider} didn't answer twice in a row`, hint: "Try again in a moment. If it keeps failing, switch the voice provider to Gemini in Settings.", retryable: true, code: "provider_timeout" } },
      });
      this.emit({ type: "production.updated", data: { status: "waiting_for_user" } });
      this.say("The narration is waiting for you. The scene plan carries on meanwhile.", "t-voice");
      await new Promise<void>((r) => this.retryWaiters.set("t-voice", r));
      if (this.cancelled) throw new Cancelled();
      this.emit({ type: "task.started", taskId: "t-voice", data: { attempt: 3 } });
      this.say("Trying the narration again", "t-voice");
      await this.wait(3200);
    } else await this.wait(2600);
    this.voiceAssetId = this.addAsset({ kind: "voice", title: "Narration", url: "", mime: "audio/wav", taskId: "t-voice", durationSec: total, source: `${this.direction.voice.provider} · ${this.direction.voice.voiceName}`, costUsd: 0.03 });
    this.emit({ type: "task.completed", taskId: "t-voice", data: { summary: `${total.toFixed(1)} s of narration`, assetIds: [this.voiceAssetId], costUsd: 0.03 } });
    this.emit({ type: "cost.recorded", data: { usd: 0.03, what: "Voice: narration" } });

    await this.studioReady();
    this.emit({ type: "task.started", taskId: "t-setup", data: { attempt: 1 } });
    this.say("Creating your project in SYRA Studio", "t-setup");
    await this.wait(2200);
    const dir = `C:\\SYRA\\Projects\\${this.scenario.title}`;
    this.emit({ type: "studio.project.created", taskId: "t-setup", data: { projectTitle: this.scenario.title, projectDir: dir, projectId: this.scenario.title } });
    this.say("Bringing in the narration and the Arabic fonts", "t-setup");
    await this.wait(1800);
    this.emit({ type: "task.completed", taskId: "t-setup", data: { summary: "Project ready, narration imported" } });

    this.emit({ type: "task.started", taskId: "t-timing", data: { attempt: 1 } });
    for (const f of [0.15, 0.4, 0.7, 0.95]) {
      await this.wait(1100);
      this.emit({ type: "task.progress", taskId: "t-timing", data: { fraction: f, label: `SYRA Studio is listening: ${Math.round(f * 100)}%` } });
    }
    await this.wait(600);
    const words = this.scenario.script.split(/\s+/).length;
    this.emit({ type: "task.completed", taskId: "t-timing", data: { summary: `${words} words timed` } });
  }

  private async scenePlan(): Promise<void> {
    await this.wait(400);
    this.emit({ type: "task.started", taskId: "t-scenes", data: { attempt: 1 } });
    this.emit({ type: "skill.loaded", taskId: "t-scenes", data: { skill: SKILLS.explainer } });
    this.say("Splitting the script into beats a viewer can follow", "t-scenes");
    await this.wait(2600);
    let t = 0;
    const scenes: SceneSummary[] = this.scenario.scenes.map((s, i) => {
      const sc = { id: `sc-${i + 1}`, index: i + 1, title: s.title, line: s.line, startSec: t, endSec: t + s.seconds };
      t += s.seconds;
      return sc;
    });
    this.emit({ type: "scenes.planned", taskId: "t-scenes", data: { scenes } });
    this.say(`${scenes.length} scenes, each starting on the word that introduces it`, "t-scenes");
    await this.wait(1200);
    this.emit({ type: "task.completed", taskId: "t-scenes", data: { summary: `${scenes.length} scenes planned` } });
    this.emit({ type: "cost.recorded", data: { usd: 0.07, what: "Director: scene plan" } });
  }

  private frame(i: number, lookId: string, aspect: NewProductionRequest["aspect"]): string {
    const sc = this.scenario.scenes[i]!;
    return this.addAsset({
      kind: "frame",
      title: `Scene ${i + 1} in SYRA Studio`,
      url: sceneFrame({ aspect, lookId, headline: sc.headline, caption: sc.caption, motif: sc.motif, index: i + 1 }),
      mime: "image/svg+xml",
      taskId: `t-scene-${i + 1}`,
      sceneId: `sc-${i + 1}`,
      source: "SYRA Studio · render_frame",
    });
  }

  private async buildScene(i: number, lookId: string, aspect: NewProductionRequest["aspect"], attempt = 1): Promise<void> {
    const id = `t-scene-${i + 1}`;
    const sc = this.scenario.scenes[i]!;
    const n = this.scenario.scenes.length;
    await this.studioReady();
    this.emit({ type: "task.started", taskId: id, data: { attempt } });
    if (i === 0 && attempt === 1) this.emit({ type: "skill.loaded", taskId: id, data: { skill: SKILLS.motion } });
    const steps = ["Writing the composition", "Animating the headline", "Timing it to the narration"];
    for (const [k, label] of steps.entries()) {
      this.emit({ type: "task.progress", taskId: id, data: { fraction: (k + 0.5) / steps.length, label: `Scene ${i + 1} of ${n} · ${label.toLowerCase()}` } });
      if (k === 0) this.say(`Scene ${i + 1}: ${sc.title}. ${label}`, id);
      await this.wait(1500);
      await this.studioReady();
      if (this.takeOver === id) {
        this.takeOver = undefined;
        this.emit({ type: "studio.user_took_over", data: {} });
        this.emit({ type: "task.needs_review", taskId: id, data: { reason: "You took over in SYRA Studio while this scene was being built" } });
        const answer = await this.ask({
          kind: "choice",
          taskId: id,
          question: "You edited in SYRA Studio. How should I carry on?",
          why: "Your edits are kept in Studio's history either way.",
          options: [
            { id: "keep", label: "Keep my edits and carry on", recommended: true },
            { id: "undo", label: "Undo my edits, then carry on" },
          ],
          assetIds: [],
          allowNote: false,
        });
        this.emit({ type: "studio.connected", data: {} });
        this.say(answer.choice === "keep" ? "Reading your changes from the project, then finishing the scene around them" : "Taking your edits back with Studio's undo, then finishing the scene", id);
        this.emit({ type: "task.started", taskId: id, data: { attempt: attempt + 1 } });
        await this.wait(1600);
      }
    }
    const frame = this.frame(i, lookId, aspect);
    this.emit({ type: "studio.scene.updated", taskId: id, data: { sceneId: `sc-${i + 1}`, frameAssetId: frame } });
    this.emit({ type: "task.completed", taskId: id, data: { summary: `${sc.seconds.toFixed(1)} s · lint clean`, assetIds: [frame] } });
    this.emit({ type: "cost.recorded", data: { usd: 0.11, what: `Director: scene ${i + 1}` } });
  }

  private async build(aspect: NewProductionRequest["aspect"], lookId: string): Promise<void> {
    for (let i = 0; i < this.scenario.scenes.length; i++) await this.buildScene(i, lookId, aspect);
    await this.studioReady();
    this.emit({ type: "task.started", taskId: "t-mix", data: { attempt: 1 } });
    this.say("Adding a soft music bed and lowering it under the voice", "t-mix");
    await this.wait(2000);
    this.emit({ type: "task.completed", taskId: "t-mix", data: { summary: "Music ducked 12 dB under the narration" } });
  }

  private async review(): Promise<void> {
    this.emit({ type: "task.started", taskId: "t-review", data: { attempt: 1 } });
    this.emit({ type: "skill.loaded", taskId: "t-review", data: { skill: SKILLS.quality } });
    this.emit({ type: "quality_check.started", taskId: "t-review", data: {} });
    this.say("Watching a contact sheet of every scene", "t-review");
    await this.wait(2400);
    const n = Math.min(4, this.scenario.scenes.length);
    this.say(`Scene ${n}: the headline sits too close to the edge. Moving it in.`, "t-review");
    await this.wait(2000);
    this.say("Measuring loudness and checking the render rules", "t-review");
    await this.wait(1600);
    this.emit({
      type: "quality_check.completed",
      taskId: "t-review",
      data: {
        passed: true,
        findings: [
          { severity: "warning", message: "Headline was 12 px from the frame edge", where: `Scene ${n}`, fixed: true },
          { severity: "info", message: "Loudness −14.2 LUFS, peaks at −1.3 dB" },
          { severity: "info", message: "No render errors, no missing files" },
        ],
      },
    });
    this.emit({ type: "task.completed", taskId: "t-review", data: { summary: "1 issue found and fixed" } });
    this.emit({ type: "cost.recorded", data: { usd: 0.12, what: "Director: review" } });
  }

  private async revise(note: string, aspect: NewProductionRequest["aspect"], lookId: string): Promise<void> {
    const i = Math.min(2, this.scenario.scenes.length - 1);
    this.say(note ? `Got it: “${note}”. Reworking scene ${i + 1}.` : `Reworking scene ${i + 1}.`, "t-preview");
    for (const id of [`t-scene-${i + 1}`, "t-review", "t-preview"]) this.emit({ type: "task.stale", taskId: id, data: { reason: "You asked for a change" } });
    await this.wait(1000);
    await this.buildScene(i, lookId, aspect, 2);
    await this.review();
  }

  private async renderFinal(total: number): Promise<void> {
    await this.studioReady();
    this.emit({ type: "task.started", taskId: "t-render", data: { attempt: 1 } });
    this.emit({ type: "render.started", taskId: "t-render", data: {} });
    this.say("SYRA Studio is rendering the final video", "t-render");
    const frames = Math.round(total * 30);
    for (const f of [0.08, 0.22, 0.38, 0.55, 0.71, 0.86, 0.97]) {
      await this.wait(1400);
      const label = f < 0.95 ? `Rendering frame ${Math.round(f * frames)} of ${frames}` : "Encoding and balancing loudness";
      const left = Math.round((1 - f) * 70);
      this.emit({ type: "render.progress", taskId: "t-render", data: { fraction: f, label, timeLeftSec: left } });
      this.emit({ type: "task.progress", taskId: "t-render", data: { fraction: f, label } });
    }
    await this.wait(1200);
    const poster = this.production.scenes[0]?.frameAssetId;
    const posterUrl = this.production.assets.find((a) => a.id === poster)?.url ?? "";
    const video = this.addAsset({ kind: "video", title: `${this.scenario.title}.mp4`, url: posterUrl, mime: "video/mp4", taskId: "t-render", durationSec: total, source: "SYRA Studio · render (standard)" });
    this.emit({ type: "render.completed", taskId: "t-render", data: { videoAssetId: video } });
    this.emit({ type: "task.completed", taskId: "t-render", data: { summary: "1080p MP4 · loudness balanced", assetIds: [video] } });
    this.say("Done. The video is in your project's renders folder too.");
    this.emit({
      type: "production.completed",
      data: { videoAssetId: video, durationSec: total, studioRenderPath: `${this.production.studio.projectDir ?? ""}\\renders\\${this.scenario.title}.mp4` },
    });
  }
}

function task(id: string, stageId: string, kind: Task["kind"], title: string, why: string, deps: string[], executor: Task["executor"], skills: Task["skills"] = []): Task {
  return { id, stageId, kind, title, why, deps, status: "pending", executor, skills, attempts: [] };
}
