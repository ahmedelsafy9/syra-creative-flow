// What each non-Director task does, and what the engine records after a Director task finishes.
// Phase 3: voice (Tool Center), studio_setup and transcribe_voice (SYRA Studio). Scenes, review and render: Phase 4.

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Asset, NewEvent, Production, Task } from "@syra-flow/shared";
import type { ToolCenter } from "../capabilities/registry.ts";
import { AnalysisOutput, DirectionOutput, directionFrom } from "../director/tasks.ts";
import type { SkillCatalog } from "../skills/catalog.ts";
import { StudioError, type StudioClient } from "../studio/client.ts";
import { StudioSession } from "../studio/session.ts";
import { planFromDirector } from "./plan.ts";

export interface ExecContext {
  production(): Production;
  task: Task;
  emit(e: NewEvent): Promise<void>;
  studio: StudioClient;
  tools: ToolCenter;
  assetsDir: string;
  newAssetId(): string;
  addAsset(a: Omit<Asset, "id" | "createdAt" | "url"> & { copyFrom?: string; id?: string }): Promise<Asset>;
  signal: AbortSignal;
  skills?: SkillCatalog;
}

type Out = { summary?: string; assetIds?: string[] };
type Executor = (ctx: ExecContext) => Promise<Out>;

const say = (ctx: ExecContext, text: string) => ctx.emit({ type: "director.activity", taskId: ctx.task.id, data: { text } });

// ---------------------------------------------------------------- after a Director task

export async function afterDirector(ctx: ExecContext, output: unknown): Promise<Out> {
  const p = ctx.production();
  if (ctx.task.kind === "analyze_script") {
    const a = AnalysisOutput.parse(output);
    await ctx.emit({
      type: "director.analysis.completed",
      taskId: ctx.task.id,
      data: { summary: a.summary, keyPoints: a.keyPoints, estimatedDurationSec: a.estimatedDurationSec, language: a.language, languageCode: a.languageCode, audience: a.audience, narration: a.narration, risks: a.risks },
    });
    await ctx.emit({ type: "production.updated", data: { title: a.title } });
    const plan = planFromDirector(p.plan!, a.plan.tasks, a.plan.summary, (id) => {
      const sk = ctx.skills?.get(id);
      return sk ? ctx.skills!.use(sk) : undefined;
    });
    await ctx.emit({ type: "plan.updated", data: { plan } });
    const words = p.input.script.trim().split(/\s+/).length;
    return { summary: `${words} words · ${a.keyPoints.length} key points · about ${Math.round(a.estimatedDurationSec)} s` };
  }
  if (ctx.task.kind === "creative_direction") {
    const d = directionFrom(DirectionOutput.parse(output));
    await ctx.emit({ type: "director.direction.chosen", taskId: ctx.task.id, data: { direction: d } });
    return { summary: `${d.look.name} · ${d.voice.voiceName}`, assetIds: [d.look.thumbnailAssetId, d.voice.sampleAssetId].filter((x): x is string => !!x) };
  }
  return { summary: "Done" };
}

// ---------------------------------------------------------------- voice (Tool Center)

const voice: Executor = async (ctx) => {
  const p = ctx.production();
  const d = p.direction;
  const text = (p.analysis?.narration ?? p.input.script).trim();
  await say(ctx, `Recording the narration with ${d?.voice.voiceName ?? "the chosen voice"}`);
  const id = ctx.newAssetId();
  const r = await ctx.tools.generateVoice(
    { text, language: p.analysis?.languageCode ?? "ar-EG", direction: d?.voice.delivery, voiceId: d?.voice.voiceId },
    { outDir: ctx.assetsDir, stem: id, signal: ctx.signal },
    d?.voice.provider,
  );
  await ctx.addAsset({ id, kind: "voice", title: "Narration", mime: "audio/wav", file: r.files[0]!.file, durationSec: r.output.durationSec, source: `${r.providerName} · ${r.output.voiceName} · ${r.model}`, costUsd: r.costUsd, taskId: ctx.task.id });
  if (r.costUsd) await ctx.emit({ type: "cost.recorded", taskId: ctx.task.id, data: { usd: r.costUsd, what: "Voice: narration" } });
  return { summary: `${r.output.durationSec.toFixed(1)} s of narration`, assetIds: [id] };
};

// ---------------------------------------------------------------- SYRA Studio

const FORMAT = { "16:9": "landscape", "9:16": "vertical", "1:1": "square" } as const;

function narrationAsset(p: Production): Asset {
  const a = [...p.assets].reverse().find((x) => x.kind === "voice" && x.title === "Narration" && x.file);
  if (!a) throw new StudioError("refused", "There is no narration to bring into SYRA Studio yet.");
  return a;
}

const studioSetup: Executor = async (ctx) => {
  const p = ctx.production();
  let projectId = p.studio.projectId;
  let projectDir = p.studio.projectDir;
  if (!projectId) {
    await say(ctx, "Creating your project in SYRA Studio");
    const picks = await ctx.studio.call("get_style_picks", {}, 30_000).catch(() => null);
    if (Array.isArray(picks?.json?.styles) && picks!.json.styles.length) {
      await say(ctx, "Note: SYRA Studio had looks picked from an earlier session; they are attached to this project's look references too.");
    }
    // Studio refuses an existing folder name, so the title carries a short unique tail.
    const title = `${p.title.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 50)} ${p.id.slice(-4)}`;
    const r = await ctx.studio.call("create_project", { title, format: FORMAT[p.input.aspect], fps: 30 }, 180_000);
    projectId = r.json?.projectId;
    projectDir = r.json?.dir;
    if (!projectId || !projectDir) throw new StudioError("refused", `SYRA Studio didn't return the new project: ${r.text.slice(0, 200)}`);
    await ctx.emit({ type: "studio.project.created", taskId: ctx.task.id, data: { projectTitle: title, projectDir, projectId } });
  }
  const s = new StudioSession(ctx.studio, projectId);
  const voiceAsset = narrationAsset(ctx.production());
  if (!ctx.production().studio.media?.some((m) => m.assetId === voiceAsset.id)) {
    await say(ctx, "Bringing the narration into the project");
    await s.withTask("Bringing in the narration", async () => {
      const r = await s.call("import_media", { paths: [join(ctx.assetsDir, voiceAsset.file!)] }, 600_000);
      const path: string | undefined = r.json?.imported?.[0]?.path;
      if (!path) throw new StudioError("refused", `SYRA Studio didn't import the narration: ${r.text.slice(0, 200)}`);
      await ctx.emit({ type: "studio.media.imported", taskId: ctx.task.id, data: { assetId: voiceAsset.id, path } });
    });
  }
  return { summary: "Project ready, narration imported" };
};

const transcribeVoice: Executor = async (ctx) => {
  const p = ctx.production();
  if (!p.studio.projectId) throw new StudioError("refused", "There is no SYRA Studio project yet.");
  const s = new StudioSession(ctx.studio, p.studio.projectId);
  const voiceAsset = narrationAsset(p);
  const media = p.studio.media?.find((m) => m.assetId === voiceAsset.id);
  if (!media) throw new StudioError("refused", "The narration isn't in the SYRA Studio project yet.");
  await say(ctx, "SYRA Studio is listening to the narration to time every word");
  const started = await s.call("transcribe", { mediaId: media.path }, 120_000);
  const status = String(started.json?.status ?? "");
  if (status === "refused") throw new StudioError("refused", String(started.json?.message ?? "SYRA Studio refused to transcribe the narration."));
  const jobId: string | undefined = typeof started.json?.job === "string" ? started.json.job : undefined;
  if (status !== "ready" && jobId) {
    const done = await s.followJob(jobId, (u) => void ctx.emit({ type: "task.progress", taskId: ctx.task.id, data: { fraction: u.fraction, label: `SYRA Studio is listening: ${Math.round(u.fraction * 100)}%` } }), ctx.signal);
    if (done.status !== "complete") throw new StudioError("refused", done.error ?? "SYRA Studio couldn't transcribe the narration.");
  }
  const t = await s.call("get_transcript", { mediaId: media.path }, 60_000);
  const words: unknown[] = Array.isArray(t.json?.words) ? t.json.words : [];
  if (!words.length) throw new StudioError("refused", "SYRA Studio heard no words in the narration.");
  const id = ctx.newAssetId();
  const file = `${id}.json`;
  await writeFile(join(ctx.assetsDir, file), JSON.stringify(t.json, null, 1));
  await ctx.addAsset({ id, kind: "data", title: "Word timing", mime: "application/json", file, source: "SYRA Studio · transcribe", taskId: ctx.task.id });
  await ctx.emit({ type: "studio.transcript.ready", taskId: ctx.task.id, data: { assetId: id, words: words.length } });
  return { summary: `${words.length} words timed` };
};

export const EXECUTORS: Partial<Record<Task["kind"], Executor>> = {
  voice,
  studio_setup: studioSetup,
  transcribe_voice: transcribeVoice,
};
