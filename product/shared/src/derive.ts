// What the UI derives from a production, so every screen answers the same questions the same way:
// what is done, what is happening now, what is next, is something waiting for me, is the video ready.

import type { Approval, Asset, Production, Stage, StageState, Task } from "./model.ts";

export function tasksOf(p: Production, stage: Stage): Task[] {
  const byId = new Map((p.plan?.tasks ?? []).map((t) => [t.id, t]));
  return stage.taskIds.map((id) => byId.get(id)).filter((t): t is Task => !!t);
}

/** A stage's state from its tasks: the most urgent state wins. */
export function stageState(tasks: Task[]): StageState {
  const live = tasks.filter((t) => t.status !== "skipped" && t.status !== "cancelled");
  if (live.length === 0) return tasks.length ? "completed" : "not_started";
  const has = (s: Task["status"]) => live.some((t) => t.status === s);
  if (has("failed")) return "failed";
  if (has("waiting_for_approval")) return "waiting_for_approval";
  if (has("needs_review")) return "needs_review";
  if (has("running")) return "running";
  if (live.every((t) => t.status === "completed")) return "completed";
  if (has("queued") || (has("completed") && live.some((t) => t.status === "pending" || t.status === "stale"))) {
    return has("completed") ? "running" : "queued";
  }
  return "not_started";
}

export interface StageView {
  stage: Stage;
  tasks: Task[];
  state: StageState;
  /** Fraction done from real signals: finished tasks, or the running task's own progress. */
  fraction?: number;
  /** One line under the title: the running task's progress label, the output summary, or the blurb. */
  line: string;
  startedAt?: string;
  endedAt?: string;
  error?: Task["attempts"][number]["error"];
}

export function stageViews(p: Production): StageView[] {
  return (p.plan?.stages ?? []).map((stage) => {
    const tasks = tasksOf(p, stage);
    const state = stageState(tasks);
    const running = tasks.find((t) => t.status === "running");
    const done = tasks.filter((t) => t.status === "completed").length;
    const failed = tasks.find((t) => t.status === "failed" || t.status === "needs_review");
    const starts = tasks.map((t) => t.startedAt).filter((x): x is string => !!x).sort();
    const ends = tasks.map((t) => t.endedAt).filter((x): x is string => !!x).sort();
    let fraction: number | undefined;
    if (tasks.length > 1 && (state === "running" || state === "needs_review")) {
      const inner = running?.progress?.fraction ?? 0;
      fraction = (done + inner) / tasks.length;
    } else if (running?.progress?.fraction != null) fraction = running.progress.fraction;
    let line = stage.blurb;
    if (failed) line = failed.attempts.at(-1)?.error?.message ?? line;
    else if (running?.progress?.label) line = running.progress.label;
    else if (running) line = running.title;
    else if (state === "completed") line = tasks.at(-1)?.output?.summary ?? stage.blurb;
    else if (state === "waiting_for_approval") line = "Waiting for your answer";
    return {
      stage,
      tasks,
      state,
      fraction,
      line,
      startedAt: starts[0],
      endedAt: state === "completed" ? ends.at(-1) : undefined,
      error: failed?.attempts.at(-1)?.error,
    };
  });
}

export function openApproval(p: Production): Approval | undefined {
  return p.approvals.find((a) => a.status === "open");
}

export function asset(p: Production, id: string | undefined): Asset | undefined {
  return id ? p.assets.find((a) => a.id === id) : undefined;
}

export function overallProgress(p: Production): { done: number; total: number } {
  const views = stageViews(p);
  return { done: views.filter((v) => v.state === "completed").length, total: views.length };
}

/** The Director's status line, in plain words. */
export function directorHeadline(p: Production): string {
  switch (p.status) {
    case "draft":
      return "Waiting for Claude";
    case "paused":
      return "Paused. Nothing is running until you resume.";
    case "cancelled":
      return "This production was cancelled";
    case "failed":
      return p.error?.message ?? "The production stopped";
    case "completed":
      return "Your video is ready";
    case "waiting_for_user":
      return openApproval(p) ? "Waiting for your answer" : "Waiting for you";
  }
  if (p.studio.connection === "not_running") return "Waiting for SYRA Studio";
  if (p.studio.connection === "needs_update") return "SYRA Studio needs an update";
  const views = stageViews(p);
  const now = views.find((v) => v.state === "running" || v.state === "needs_review");
  if (now) return now.stage.title;
  if (!p.plan) return p.analysis ? "Planning the production" : "Reading your script";
  return "Working";
}

export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  return m ? `${m}:${String(s % 60).padStart(2, "0")}` : `0:${String(s).padStart(2, "0")}`;
}

/** Elapsed time between two ISO stamps, short ("12s", "1m 40s"). */
export function elapsed(from?: string, to?: string): string | undefined {
  if (!from) return undefined;
  const ms = (to ? Date.parse(to) : Date.now()) - Date.parse(from);
  if (!Number.isFinite(ms) || ms < 0) return undefined;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${String(s % 60).padStart(2, "0")}s`;
}
