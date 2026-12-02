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

const line = (max: number) => z.string().trim().min(3).max(max);

/** The creative concept (creative-direction skill 2.0, its "written direction"): what scene planning and building follow. */
export const ConceptOutput = z.object({
  idea: z.string().trim().min(10).max(300).describe("The central concept in one sentence: a specific idea about this script, not a topic or a look"),
  interpretation: z.string().trim().min(10).max(600).describe("What the script is really saying and doing to the viewer, beyond its words"),
  journey: z.array(line(160)).min(2).max(8).describe("The viewer's emotional path, one short line per stage"),
  motifs: z.array(z.object({ name: line(60), meaning: line(200), inStyle: line(260).describe("How it is drawn and moves in the chosen look") })).min(1).max(4),
  styleGrammar: z.string().trim().min(10).max(700).describe("What of the look's DESIGN.md this video uses (signature transition, components, motion verbs) and what it avoids"),
  camera: line(400).describe("The shot and camera language, and the one rule it never breaks"),
  motion: line(400).describe("The motion language, and the one rule it never breaks"),
  hook: line(300).describe("The opening image and the question it raises"),
  peaks: z.array(line(240)).max(3).default([]).describe("1–3 moments built to be remembered"),
  payoff: line(300).describe("The ending that answers the hook, changed"),
  variety: line(400).describe("How scenes stay different while staying one film"),
  beats: z
    .array(
      z.object({
        beat: line(200).describe("Which part of the script"),
        purpose: line(200).describe("What the viewer understands from it"),
        feel: line(120),
        image: line(300).describe("What is seen and what it does, specific enough to draw"),
        treatment: z.enum(["literal", "metaphor", "symbol", "abstract", "data"]),
        shot: line(160),
        transition: line(160).describe("How it hands over to the next beat"),
      }),
    )
    .min(2)
    .max(30),
  rejected: z.array(z.object({ idea: line(240), why: line(240) })).min(1).max(4).describe("The runner-up concepts and why they lost"),
  production: z.string().trim().max(400).optional().describe("How it is built (motion graphics, stills, clips) and anything risky"),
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
  concept: ConceptOutput,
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
        purpose: z.string().trim().min(3).max(200).describe("What the viewer understands or feels from this scene (from the direction's beat intention)"),
        composition: z.string().trim().min(3).max(40).describe('Its composition in a few words, e.g. "split frame", "close detail", "wide stage", "big number", "character action", "timeline", "map", "text card"'),
        camera: z.string().trim().min(3).max(40).describe('Its camera move, e.g. "still", "push-in", "pull-out reveal", "pan", "rack focus", "parallax drift"'),
        transition: z.string().trim().min(2).max(60).describe('How it hands over to the next scene, e.g. "match cut on the coin", "shadow swallow", "wipe by the train"; "end" for the last'),
        metaphor: z.string().trim().max(60).optional().describe("The metaphor it uses in a few words, if any"),
        motif: z.string().trim().max(60).optional().describe("The direction's motif it carries, by name, if any"),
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
