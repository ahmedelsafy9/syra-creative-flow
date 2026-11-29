// The one reducer: production + event → production. The server uses it to keep production.json in step with
// events.jsonl; the UI uses it to apply the SSE stream to the snapshot. Pure and immutable (returns new objects).

import { TASK_EVENT_STATUS, type FlowEvent } from "./events.ts";
import type { Production, Task } from "./model.ts";

const ACTIVITY_KEEP = 60;

function withTask(p: Production, taskId: string | undefined, f: (t: Task) => Task): Production {
  if (!p.plan || !taskId) return p;
  let found = false;
  const tasks = p.plan.tasks.map((t) => {
    if (t.id !== taskId) return t;
    found = true;
    return f(t);
  });
  return found ? { ...p, plan: { ...p.plan, tasks } } : p;
}

function endOpenAttempt(t: Task, at: string, extra: Partial<Task["attempts"][number]> = {}): Task["attempts"] {
  const attempts = t.attempts.slice();
  const last = attempts.at(-1);
  if (last && !last.endedAt) attempts[attempts.length - 1] = { ...last, endedAt: at, ...extra };
  return attempts;
}

export function applyEvent(prev: Production, e: FlowEvent): Production {
  if (e.type === "production.created") return { ...e.data.production, seq: e.seq, updatedAt: e.at };
  if (e.seq <= prev.seq) return prev; // already applied (replay after reconnect)

  let p: Production = { ...prev, seq: e.seq, updatedAt: e.at };

  const taskStatus = TASK_EVENT_STATUS[e.type];
  if (taskStatus) {
    p = withTask(p, e.taskId, (t) => {
      const next: Task = { ...t, status: taskStatus };
      if (e.type === "task.started") {
        next.attempts = [...t.attempts, { n: e.data.attempt, startedAt: e.at }];
        next.startedAt = t.startedAt ?? e.at;
        next.endedAt = undefined;
        next.progress = undefined;
      } else if (e.type === "task.completed") {
        next.attempts = endOpenAttempt(t, e.at, e.data.costUsd != null ? { costUsd: e.data.costUsd } : {});
        next.endedAt = e.at;
        next.progress = undefined;
        next.output = { summary: e.data.summary, assetIds: e.data.assetIds };
      } else if (e.type === "task.failed") {
        next.attempts = endOpenAttempt(t, e.at, { error: e.data.error });
        next.endedAt = e.at;
        next.progress = undefined;
      } else if (e.type === "task.stale") {
        next.output = undefined;
        next.endedAt = undefined;
      } else if (e.type === "task.needs_review") {
        next.attempts = endOpenAttempt(t, e.at, { error: { message: e.data.reason, retryable: true } });
        next.progress = undefined;
      }
      return next;
    });
    return p;
  }

  switch (e.type) {
    case "production.updated":
      return { ...p, ...(e.data.title ? { title: e.data.title } : {}), ...(e.data.status ? { status: e.data.status } : {}) };
    case "production.paused":
      return { ...p, status: "paused", pauseReason: e.data.reason };
    case "production.resumed":
      return { ...p, status: "running", error: undefined, pauseReason: undefined };
    case "instructions.changed": {
      const before = p.input.instructions?.trim();
      return { ...p, input: { ...p.input, instructions: before ? `${before}
${e.data.text}` : e.data.text } };
    }
    case "production.cancelled":
      return { ...p, status: "cancelled", directorState: "idle" };
    case "production.failed":
      return { ...p, status: "failed", error: e.data.error, directorState: "idle" };
    case "production.completed":
      return {
        ...p,
        status: "completed",
        directorState: "done",
        output: { videoAssetId: e.data.videoAssetId, durationSec: e.data.durationSec, renderedAt: e.at, studioRenderPath: e.data.studioRenderPath },
      };

    case "director.started":
      return { ...p, status: p.status === "draft" ? "running" : p.status, directorState: "thinking" };
    case "director.activity":
      return {
        ...p,
        directorState: p.directorState === "done" ? "done" : "working",
        activity: [...p.activity, { at: e.at, text: e.data.text, taskId: e.taskId }].slice(-ACTIVITY_KEEP),
      };
    case "director.analysis.completed":
      return { ...p, analysis: { ...e.data } };
    case "director.direction.chosen":
      return { ...p, direction: e.data.direction };
    case "decision.recorded":
      return { ...p, decisions: [...p.decisions.filter((d) => d.id !== e.data.decision.id), e.data.decision] };
    case "skill.loaded":
      return p.skillsLoaded.some((s) => s.id === e.data.skill.id) ? p : { ...p, skillsLoaded: [...p.skillsLoaded, e.data.skill] };

    case "plan.created":
    case "plan.updated":
      return { ...p, plan: e.data.plan };
    case "scenes.planned":
      return { ...p, scenes: e.data.scenes };

    case "task.progress":
      return withTask(p, e.taskId, (t) => ({ ...t, progress: { fraction: e.data.fraction, label: e.data.label } }));

    case "asset.created":
      return { ...p, assets: [...p.assets.filter((a) => a.id !== e.data.asset.id), e.data.asset] };
    case "asset.replaced":
      return { ...p, assets: [...p.assets.filter((a) => a.id !== e.data.asset.id), e.data.asset] };

    case "studio.connected":
      return { ...p, studio: { ...p.studio, connection: "connected", userTookOver: false } };
    case "studio.unavailable":
      return { ...p, studio: { ...p.studio, connection: e.data.reason } };
    case "studio.project.created":
      return { ...p, studio: { ...p.studio, connection: "connected", ...e.data } };
    case "studio.media.imported":
      return { ...p, studio: { ...p.studio, media: [...(p.studio.media ?? []).filter((m) => m.assetId !== e.data.assetId), { assetId: e.data.assetId, path: e.data.path }] } };
    case "studio.transcript.ready":
      return { ...p, studio: { ...p.studio, transcriptAssetId: e.data.assetId } };
    case "studio.scene.updated": {
      const frame = e.data.frameAssetId;
      return {
        ...p,
        scenes: p.scenes.map((s) => (s.id === e.data.sceneId && frame ? { ...s, frameAssetId: frame } : s)),
        studio: frame ? { ...p.studio, lastFrameAssetId: frame } : p.studio,
      };
    }
    case "studio.preview.updated":
      return { ...p, studio: { ...p.studio, lastFrameAssetId: e.data.frameAssetId } };
    case "studio.user_took_over":
      return { ...p, studio: { ...p.studio, userTookOver: true } };

    case "approval.required": {
      const q: Production = {
        ...p,
        status: "waiting_for_user",
        directorState: "waiting",
        approvals: [...p.approvals.filter((a) => a.id !== e.data.approval.id), e.data.approval],
      };
      return withTask(q, e.data.approval.taskId, (t) => ({ ...t, status: "waiting_for_approval", progress: undefined }));
    }
    case "approval.resolved": {
      const target = p.approvals.find((a) => a.id === e.data.approvalId);
      const approvals = p.approvals.map((a) =>
        a.id === e.data.approvalId ? { ...a, status: "resolved" as const, resolution: { choice: e.data.choice, note: e.data.note, at: e.at } } : a,
      );
      const stillOpen = approvals.some((a) => a.status === "open");
      const q: Production = { ...p, approvals, status: stillOpen ? p.status : "running", directorState: stillOpen ? p.directorState : "working" };
      return withTask(q, target?.taskId, (t) => (t.status === "waiting_for_approval" ? { ...t, status: "running" } : t));
    }

    case "quality_check.started":
      return { ...p, quality: { status: "running", findings: [] } };
    case "quality_check.completed":
      return { ...p, quality: { status: e.data.passed ? "passed" : "issues", findings: e.data.findings } };

    case "render.started":
      return { ...p, render: { status: "running", label: "Starting the render" } };
    case "render.progress":
      return { ...p, render: { status: "running", fraction: e.data.fraction, label: e.data.label, timeLeftSec: e.data.timeLeftSec } };
    case "render.completed":
      return { ...p, render: { status: "completed", fraction: 1 } };
    case "render.failed":
      return { ...p, render: { status: "failed" }, error: e.data.error };

    case "credits.booked":
      return { ...p, flowCredits: { spent: (p.flowCredits?.spent ?? 0) + e.data.credits } };
    case "cost.recorded":
      return { ...p, cost: { ...p.cost, spentUsd: Math.round((p.cost.spentUsd + e.data.usd) * 100) / 100 } };

    default:
      return p;
  }
}

export function replay(events: FlowEvent[], from?: Production): Production {
  const first = events[0];
  let p = from;
  for (const e of events) {
    if (!p) {
      if (e.type !== "production.created") throw new Error("replay: the first event must be production.created");
      p = applyEvent({} as Production, e);
    } else p = applyEvent(p, e);
  }
  if (!p) throw new Error(first ? "replay: nothing applied" : "replay: no events");
  return p;
}
