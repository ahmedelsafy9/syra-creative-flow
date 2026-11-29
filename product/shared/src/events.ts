// The event contract (docs/01-architecture.md §7.4). Every change to a production is one of these, appended to
// events.jsonl with a monotonic seq and streamed to the UI over SSE. The UI never guesses state: it reduces events.

import type {
  ActivityLine,
  Approval,
  Asset,
  CreativeDirection,
  Decision,
  Plan,
  Production,
  ProductionStatus,
  QualityFinding,
  SceneSummary,
  SkillUse,
  StudioConnection,
  TaskStatus,
  UserFacingError,
} from "./model.ts";

interface EventMap {
  "production.created": { production: Production };
  "production.updated": { title?: string; status?: ProductionStatus };
  "production.paused": { reason?: string };
  "production.resumed": Record<string, never>;
  "production.cancelled": Record<string, never>;
  "instructions.changed": { text: string };
  "production.failed": { error: UserFacingError };
  "production.completed": { videoAssetId: string; durationSec: number; studioRenderPath: string };

  "director.started": Record<string, never>;
  "director.activity": { text: string };
  "director.analysis.completed": NonNullable<Production["analysis"]>;
  "director.direction.chosen": { direction: CreativeDirection };
  "decision.recorded": { decision: Decision };
  "skill.loaded": { skill: SkillUse };

  "plan.created": { plan: Plan };
  "plan.updated": { plan: Plan };
  "scenes.planned": { scenes: SceneSummary[] };

  "task.queued": Record<string, never>;
  "task.started": { attempt: number };
  "task.progress": { fraction?: number; label: string };
  "task.completed": { summary?: string; assetIds?: string[]; costUsd?: number };
  "task.failed": { error: UserFacingError };
  "task.stale": { reason: string };
  "task.needs_review": { reason: string };

  "asset.created": { asset: Asset };
  "asset.replaced": { oldAssetId: string; asset: Asset };

  "studio.connected": Record<string, never>;
  "studio.unavailable": { reason: Exclude<StudioConnection, "connected" | "unknown"> };
  "studio.project.created": { projectTitle: string; projectDir: string; projectId: string };
  "studio.media.imported": { assetId: string; path: string };
  "studio.transcript.ready": { assetId: string; words: number };
  "studio.scene.updated": { sceneId: string; frameAssetId?: string };
  "studio.preview.updated": { frameAssetId: string };
  "studio.user_took_over": Record<string, never>;

  "approval.required": { approval: Approval };
  "approval.resolved": { approvalId: string; choice: string; note?: string };

  "quality_check.started": Record<string, never>;
  "quality_check.completed": { passed: boolean; findings: QualityFinding[] };

  "render.started": Record<string, never>;
  "render.progress": { fraction: number; label: string; timeLeftSec?: number };
  "render.completed": { videoAssetId: string };
  "render.failed": { error: UserFacingError };

  "cost.recorded": { usd: number; what: string };
  /** Google Flow credits booked for a realistic scene, inside the budget the person approved (flow_spend). */
  "credits.booked": { credits: number; what: string };
}

export type EventType = keyof EventMap;
export type EventData<T extends EventType> = EventMap[T];

export type FlowEvent = {
  [T in EventType]: {
    seq: number;
    at: string;
    productionId: string;
    type: T;
    taskId?: string;
    data: EventMap[T];
  };
}[EventType];

/** An event before the store gives it a seq and time. */
export type NewEvent = {
  [T in EventType]: { type: T; taskId?: string; data: EventMap[T] };
}[EventType];

/** Task status each task.* event moves to. */
export const TASK_EVENT_STATUS: Partial<Record<EventType, TaskStatus>> = {
  "task.queued": "queued",
  "task.started": "running",
  "task.completed": "completed",
  "task.failed": "failed",
  "task.stale": "stale",
  "task.needs_review": "needs_review",
};

export type { ActivityLine };
