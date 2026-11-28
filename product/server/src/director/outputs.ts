// What Claude hands back for each kind of task (flow_submit). The server checks every output against these before it
// records anything, and refuses a bad one with the reason, so Claude can fix it.

import { z } from "zod";
import type { TaskKind } from "@syra-flow/shared";
import { PlannedTask } from "../engine/plan.ts";

export const AnalysisOutput = z.object({
  title: z.string().min(2).max(80).describe("A short working title in the script's language"),
  summary: z.string().min(10).max(400).describe("The central idea and what the video does, 1–2 sentences, English"),
  keyPoints: z.array(z.string().min(3).max(120)).min(2).max(8),
  audience: z.string().min(3).max(160),
  language: z.string().min(2).max(40).describe('e.g. "Egyptian Arabic"'),
  languageCode: z.string().min(2).max(10).describe('e.g. "ar-EG", "en"'),
  estimatedDurationSec: z.number().min(3).max(1800),
  risks: z.array(z.string().max(200)).max(6).default([]),
  narration: z.string().min(1).describe("The script exactly as it will be spoken: the person's words, numbers and symbols written out for a voice"),
  plan: z.object({ summary: z.string().min(5).max(160), tasks: z.array(PlannedTask).min(1).max(40) }),
});

export const DirectionOutput = z.object({
  summary: z.string().min(10).max(240),
  why: z.string().min(10).max(300),
  tone: z.string().min(3).max(80),
  audience: z.string().min(3).max(160),
  pacing: z.string().min(3).max(120),
  durationTargetSec: z.number().min(3).max(1800),
  sceneCount: z.number().int().min(1).max(30),
  look: z.object({ styleIds: z.array(z.string()).min(1).max(3), name: z.string().min(2).max(60), note: z.string().min(3).max(200), thumbnailAssetId: z.string().optional() }),
  voice: z.object({
    route: z.enum(["fish", "ai-studio", "own"]).describe("fish = Fish Audio connector, ai-studio = Google AI Studio in the browser, own = the person's recording"),
    voiceId: z.string().optional(),
    voiceName: z.string().min(1).max(80),
    description: z.string().max(200),
    delivery: z.string().min(3).max(200),
    sampleAssetId: z.string().optional(),
  }),
});

export const VoiceOutput = z.object({ assetId: z.string().describe("The narration, registered with flow_add_asset (kind voice)"), durationSec: z.number().min(0.5) });

export const StudioSetupOutput = z.object({
  projectId: z.string().min(1),
  projectDir: z.string().min(3),
  narrationMediaPath: z.string().min(1).describe('The narration\'s path inside the project, as import_media returned it, e.g. "media/narration.wav"'),
});

export const TranscribeOutput = z.object({ words: z.number().int().min(1), transcriptAssetId: z.string().optional() });

export const ScenesOutput = z.object({
  scenes: z
    .array(
      z.object({
        title: z.string().min(2).max(60),
        line: z.string().min(1).max(600).describe("The narration words this scene covers"),
        startSec: z.number().min(0),
        endSec: z.number().min(0.5),
        fromWord: z.string().optional(),
        toWord: z.string().optional(),
        visual: z.string().min(5).max(400).describe("The one picture or idea the viewer sees"),
        onScreen: z.string().max(120).default("").describe("Key words on screen (≤ 6 per line)"),
        motion: z.string().min(3).max(240),
        media: z.enum(["motion", "image", "clip"]).default("motion"),
      }),
    )
    .min(1)
    .max(30),
});

export const ImageOutput = z.object({ assetIds: z.array(z.string()).min(1).max(12), studioPaths: z.array(z.string()).default([]) });

export const BuildSceneOutput = z.object({ sceneIndex: z.number().int().min(1), compositionPath: z.string().min(3), summary: z.string().min(3).max(240) });

export const AssembleOutput = z.object({ summary: z.string().min(3).max(240) });

export const ReviewOutput = z.object({
  passed: z.boolean(),
  findings: z.array(z.object({ severity: z.enum(["info", "warning", "error"]), message: z.string().min(3).max(240), where: z.string().max(60).optional(), fixed: z.boolean().optional() })).max(30),
});

export const VoiceReviewOutput = z.object({
  approved: z.literal(true),
  assetId: z.string().describe("The narration the person approved (the newest one if you recorded it again)"),
  durationSec: z.number().min(0.5),
});

export const PreviewOutput = z.object({ approved: z.literal(true), note: z.string().max(400).optional() });

export const RenderOutput = z.object({ videoAssetId: z.string(), durationSec: z.number().min(0.5), studioRenderPath: z.string().min(3) });

export const OUTPUTS: Record<TaskKind, z.ZodType> = {
  analyze_script: AnalysisOutput,
  creative_direction: DirectionOutput,
  voice: VoiceOutput,
  voice_review: VoiceReviewOutput,
  studio_setup: StudioSetupOutput,
  transcribe_voice: TranscribeOutput,
  plan_scenes: ScenesOutput,
  image: ImageOutput,
  build_scene: BuildSceneOutput,
  assemble: AssembleOutput,
  review: ReviewOutput,
  preview_gate: PreviewOutput,
  render: RenderOutput,
};

export function outputShape(kind: TaskKind): unknown {
  const { $schema: _s, ...schema } = z.toJSONSchema(OUTPUTS[kind], { io: "input" }) as Record<string, unknown>;
  return schema;
}
