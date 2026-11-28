// What the Director is asked to do for each kind of task: the task card, the tools, and the exact output.
// Phase 3 runs analyze_script and creative_direction for real; the other Director kinds arrive in Phase 4.

import { dirname, join } from "node:path";
import { z } from "zod";
import type { Approval, Asset, CreativeDirection, NewEvent, Production, Task } from "@syra-flow/shared";
import type { SkillCatalog } from "../skills/catalog.ts";
import type { StudioClient } from "../studio/client.ts";
import type { ToolCenter } from "../capabilities/registry.ts";
import { PlannedTask, planFromDirector } from "../engine/plan.ts";
import type { DirectorTool, ToolOutcome } from "./loop.ts";
import type { Effort } from "./model.ts";

export interface TaskServices {
  production(): Production;
  task: Task;
  emit(e: NewEvent): Promise<void>;
  skills: SkillCatalog;
  studio: StudioClient;
  tools: ToolCenter;
  /** Registers a file already written into the assets folder (or copies one in) and returns the asset. */
  addAsset(a: Omit<Asset, "id" | "createdAt" | "url"> & { copyFrom?: string; id?: string }): Promise<Asset>;
  newAssetId(): string;
  assetsDir: string;
  /** Opens a question for the person and waits for the answer. */
  askUser(a: Omit<Approval, "id" | "status" | "createdAt">, toolUseId: string): Promise<{ choice: string; note?: string }>;
  approvalsMode: "guided" | "autopilot";
}

export interface DirectorTaskSpec {
  effort: Effort;
  goal: string;
  tools: (s: TaskServices) => DirectorTool[];
}

// ------------------------------------------------------------------ tools every Director task has

function commonTools(s: TaskServices): DirectorTool[] {
  return [
    {
      name: "report",
      description: "Tell the person, in one short plain sentence, what you are doing now or just decided. Shown live in the app.",
      schema: z.object({ text: z.string().min(3).max(200) }),
      async run({ text }) {
        await s.emit({ type: "director.activity", taskId: s.task.id, data: { text } });
        return { content: "Shown." };
      },
    },
    {
      name: "record_decision",
      description: "Record an important creative decision (topic, choice, options weighed, why). Shown under 'Important decisions'. Not for trivia.",
      schema: z.object({ topic: z.string().min(2).max(40), choice: z.string().min(2).max(120), reason: z.string().min(5).max(300), options: z.array(z.string().max(80)).max(6).optional() }),
      async run(d) {
        const id = `d-${d.topic.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30)}`;
        await s.emit({ type: "decision.recorded", taskId: s.task.id, data: { decision: { id, at: new Date().toISOString(), ...d } } });
        return { content: "Recorded." };
      },
    },
    {
      name: "load_skill",
      description: "Load the full instructions of a skill from the skill index. Load only skills this task needs.",
      schema: z.object({ id: z.string() }),
      async run({ id }) {
        const sk = s.skills.get(id);
        if (!sk) return { content: `There is no enabled skill "${id}". Available:\n${s.skills.index()}`, isError: true };
        await s.emit({ type: "skill.loaded", taskId: s.task.id, data: { skill: s.skills.use(sk) } });
        return { content: `${sk.body}${sk.references.length ? `\n\nReference files (read_skill_file): ${sk.references.join(", ")}` : ""}` };
      },
    },
    {
      name: "read_skill_file",
      description: "Read one reference file of a loaded skill.",
      schema: z.object({ id: z.string(), path: z.string() }),
      async run({ id, path }) {
        return { content: await s.skills.readReference(id, path) };
      },
    },
    {
      name: "ask_user",
      description:
        "Ask the person one question and wait for the answer. Only when materially different options exist and their taste or knowledge decides. Give 2–4 options, mark the one you recommend, explain why it matters in one sentence, and attach assets that help them decide (look thumbnails, voice samples).",
      schema: z.object({
        question: z.string().min(5).max(160),
        why: z.string().min(5).max(240),
        options: z.array(z.object({ id: z.string().regex(/^[a-z0-9_-]{1,24}$/), label: z.string().min(1).max(48), description: z.string().max(160).optional(), recommended: z.boolean().optional() })).min(2).max(4),
        assetIds: z.array(z.string()).max(8).default([]),
        kind: z.enum(["direction", "choice"]).default("choice"),
      }),
      async run(q, toolUseId) {
        const known = new Set(s.production().assets.map((a) => a.id));
        const answer = await s.askUser({ kind: q.kind, taskId: s.task.id, question: q.question, why: q.why, options: q.options, assetIds: q.assetIds.filter((a: string) => known.has(a)), allowNote: true }, toolUseId);
        return { content: JSON.stringify(answer) };
      },
    },
  ];
}

function submit<T>(description: string, schema: z.ZodType<T>, check: (out: T) => Promise<string | null>): DirectorTool<T> {
  return {
    name: "submit_result",
    description,
    schema,
    async run(out) {
      const problem = await check(out);
      return problem ? { content: problem, isError: true } : { content: "Accepted.", done: out };
    },
  };
}

// ------------------------------------------------------------------ analyze_script

export const AnalysisOutput = z.object({
  title: z.string().min(2).max(80).describe("A short working title in the script's language"),
  summary: z.string().min(10).max(400).describe("The central idea and what the video does, 1–2 sentences, English"),
  keyPoints: z.array(z.string().min(3).max(120)).min(2).max(8),
  audience: z.string().min(3).max(160),
  language: z.string().min(2).max(40).describe('e.g. "Egyptian Arabic"'),
  languageCode: z.string().min(2).max(10).describe('e.g. "ar-EG", "en"'),
  estimatedDurationSec: z.number().min(3).max(1800),
  risks: z.array(z.string().max(200)).max(6).default([]),
  narration: z.string().min(1).describe("The script exactly as it will be spoken: the person's words, with numbers and symbols written out for a voice"),
  plan: z.object({ summary: z.string().min(5).max(160), tasks: z.array(PlannedTask).min(1).max(40) }),
});
export type AnalysisOutput = z.infer<typeof AnalysisOutput>;

export const ANALYZE: DirectorTaskSpec = {
  effort: "high",
  goal:
    "Analyse the script and plan the production. Load the skills you need (script-analysis first). Report progress in plain sentences. Then call submit_result with the analysis and the plan: every task after this one, from the task kinds in the script-analysis skill, with ids, dependencies and the skill ids each task should start with.",
  tools: (s) => [
    ...commonTools(s),
    submit("Finish: the analysis and the production plan.", AnalysisOutput, async (out) => {
      const p = s.production();
      try {
        planFromDirector(p.plan!, out.plan.tasks, out.plan.summary, (id) => {
          const sk = s.skills.get(id);
          return sk ? s.skills.use(sk) : undefined;
        });
      } catch (e) {
        return `The plan can't run: ${(e as Error).message} Fix it and submit again.`;
      }
      return null;
    }),
  ],
};

// ------------------------------------------------------------------ creative_direction

export const DirectionOutput = z.object({
  summary: z.string().min(10).max(240),
  why: z.string().min(10).max(300),
  tone: z.string().min(3).max(80),
  audience: z.string().min(3).max(160),
  pacing: z.string().min(3).max(120),
  durationTargetSec: z.number().min(3).max(1800),
  sceneCount: z.number().int().min(1).max(30),
  look: z.object({ styleIds: z.array(z.string()).min(1).max(3), name: z.string().min(2).max(60), note: z.string().min(3).max(200), thumbnailAssetId: z.string().optional() }),
  voice: z.object({ provider: z.string(), voiceId: z.string(), voiceName: z.string(), description: z.string().max(200), delivery: z.string().min(3).max(200), sampleAssetId: z.string().optional() }),
});
export type DirectionOutput = z.infer<typeof DirectionOutput>;

export function directionFrom(out: DirectionOutput): CreativeDirection {
  return {
    summary: out.summary,
    why: out.why,
    tone: out.tone,
    audience: out.audience,
    pacing: out.pacing,
    durationTargetSec: out.durationTargetSec,
    sceneCount: out.sceneCount,
    look: out.look,
    voice: { provider: out.voice.provider, voiceName: out.voice.voiceName, description: out.voice.description, sampleAssetId: out.voice.sampleAssetId, voiceId: out.voice.voiceId, delivery: out.voice.delivery },
  };
}

export const DIRECTION: DirectorTaskSpec = {
  effort: "high",
  goal:
    "Choose the creative direction: a look from SYRA Studio's style library (search_styles, read_style), tone, pacing, and a narration voice (list_voices, then audition_voice with the script's opening). Follow the creative-direction skill. In guided mode, show the person the chosen look and voice sample with ask_user (kind \"direction\") before submitting; if they want a change, make it and ask again. Then call submit_result.",
  tools: (s) => {
    let asked = false;
    return [
      ...commonTools(s).map((t) =>
        t.name !== "ask_user"
          ? t
          : {
              ...t,
              async run(input: any, id: string): Promise<ToolOutcome> {
                const r = await t.run(input, id);
                const choice = (JSON.parse(String(r.content)) as { choice: string }).choice;
                if (input.kind === "direction" && /^(continue|yes|ok|approve)/i.test(choice)) asked = true;
                return r;
              },
            },
      ),
      {
        name: "search_styles",
        description: "Search SYRA Studio's style library. Every word of the query must match a style's card or its hidden (Arabic) search words. Empty query lists everything.",
        schema: z.object({ query: z.string().max(80).default(""), family: z.string().max(40).optional() }),
        async run({ query, family }) {
          const r = await s.studio.call("list_styles", { ...(query ? { query } : {}), ...(family ? { family } : {}) }, 60_000);
          const list: any[] = Array.isArray(r.json) ? r.json : (r.json?.styles ?? r.json?.cards ?? []);
          if (!list.length) return { content: "No style matches. Try fewer or different words." };
          return { content: JSON.stringify(list.slice(0, 15).map((c) => ({ id: c.id, name: c.name, kind: c.kind, family: c.family, look: c.look, suits: c.suits }))) };
        },
      },
      {
        name: "read_style",
        description: "Read one style's full description (DESIGN.md) and get its thumbnail as an asset id you can show the person.",
        schema: z.object({ id: z.string().min(1).max(60) }),
        async run({ id }) {
          const r = await s.studio.call("get_style", { id }, 60_000);
          const design: string = r.json?.design ?? r.text;
          let thumbnailAssetId: string | undefined;
          const samplePath: string | undefined = r.json?.samplePath ?? r.json?.sourcePath;
          if (samplePath) {
            const styleDir = r.json?.samplePath ? dirname(samplePath) : dirname(dirname(samplePath));
            try {
              const a = await s.addAsset({ kind: "image", title: `${r.json?.name ?? id} look`, mime: "image/jpeg", copyFrom: join(styleDir, "thumbnail.jpg"), source: "SYRA Studio style library", taskId: s.task.id });
              thumbnailAssetId = a.id;
            } catch {
              /* a style without a thumbnail is still usable */
            }
          }
          return { content: JSON.stringify({ id, thumbnailAssetId, design: String(design).slice(0, 7000) }) };
        },
      },
      {
        name: "list_voices",
        description: "List narration voices you may use (the provider's official voices and the account's own), filtered by language code (e.g. \"ar\").",
        schema: z.object({ language: z.string().min(2).max(10) }),
        async run({ language }) {
          const r = await s.tools.listVoices(language);
          return { content: JSON.stringify({ provider: r.provider, voices: r.voices.slice(0, 25) }) };
        },
      },
      {
        name: "audition_voice",
        description: "Record a short sample (≤ 300 characters, use the script's opening) with one voice, so the person can hear it. Costs a little. Returns the sample's asset id and length.",
        schema: z.object({ voiceId: z.string().min(1), text: z.string().min(3).max(300), direction: z.string().max(200).optional(), language: z.string().min(2).max(10) }),
        async run({ voiceId, text, direction, language }) {
          const id = s.newAssetId();
          const r = await s.tools.generateVoice({ text, language, direction, voiceId }, { outDir: s.assetsDir, stem: id });
          await s.addAsset({ id, kind: "voice", title: `${r.output.voiceName}: sample`, mime: "audio/wav", file: r.files[0]!.file, durationSec: r.output.durationSec, source: `${r.providerName} · ${r.model}`, costUsd: r.costUsd, taskId: s.task.id });
          if (r.costUsd) await s.emit({ type: "cost.recorded", taskId: s.task.id, data: { usd: r.costUsd, what: `Voice sample (${r.output.voiceName})` } });
          return { content: JSON.stringify({ assetId: id, durationSec: r.output.durationSec, voiceName: r.output.voiceName, provider: r.provider }) };
        },
      },
      submit("Finish: the creative direction.", DirectionOutput, async (out) => {
        if (s.approvalsMode === "guided" && !asked) return "In guided mode, show the person this direction with ask_user (kind \"direction\") and get a yes before submitting.";
        const assets = new Set(s.production().assets.map((a) => a.id));
        if (out.voice.sampleAssetId && !assets.has(out.voice.sampleAssetId)) return `There is no asset ${out.voice.sampleAssetId}.`;
        if (out.look.thumbnailAssetId && !assets.has(out.look.thumbnailAssetId)) return `There is no asset ${out.look.thumbnailAssetId}.`;
        return null;
      }),
    ];
  },
};

export const DIRECTOR_TASKS: Partial<Record<Task["kind"], DirectorTaskSpec>> = {
  analyze_script: ANALYZE,
  creative_direction: DIRECTION,
};
