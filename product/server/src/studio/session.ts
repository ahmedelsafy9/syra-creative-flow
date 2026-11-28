// Studio work for one production, with the rules the Director must never get wrong (architecture §8.3):
//   1. every call is pinned to the production's project (projectId), never "the window used last";
//   2. every edit runs inside begin_task / end_task, and end_task runs in a finally (Studio has no auto-unlock);
//   3. "interrupted_by_user" ends the step as needs-review and is never retried;
//   4. Studio jobs are followed with job_status here, so the UI never polls.

import { StudioClient, StudioError, type StudioResult } from "./client.ts";

export interface JobUpdate {
  fraction: number;
  label: string;
  timeLeftSec?: number;
}

export interface JobResult {
  status: "complete" | "failed" | "cancelled";
  file?: { path: string; name?: string; bytes?: number };
  error?: string;
  raw: any;
}

export class StudioSession {
  constructor(
    readonly studio: StudioClient,
    public projectId: string | undefined,
  ) {}

  /** A call pinned to this production's project (tools that take no project are passed as they are). */
  call(name: string, args: Record<string, unknown> = {}, timeoutMs?: number): Promise<StudioResult> {
    const pinned = this.projectId && !NO_PROJECT.has(name) ? { projectId: this.projectId, ...args } : args;
    return this.studio.call(name, pinned, timeoutMs);
  }

  /** Runs `fn` as one labelled task in Studio's history, with the person locked out of editing meanwhile. */
  async withTask<T>(label: string, fn: () => Promise<T>): Promise<T> {
    await this.call("begin_task", { label: `SYRA Flow · ${label}` });
    try {
      return await fn();
    } finally {
      await this.call("end_task", {}).catch(() => {
        /* Studio closed or the person took over: nothing left to unlock */
      });
    }
  }

  /** Follows a Studio job until it ends. Studio keeps job ids in memory only: an unknown id means Studio restarted. */
  async followJob(id: string, onUpdate: (u: JobUpdate) => void, signal?: AbortSignal, everyMs = 2_000): Promise<JobResult> {
    const epoch = this.studio.epoch;
    for (;;) {
      if (signal?.aborted) throw new StudioError("refused", "Stopped.");
      let r: StudioResult;
      try {
        r = await this.studio.call("job_status", { id }, 30_000);
      } catch (e) {
        if (e instanceof StudioError && e.code === "refused" && /unknown|no job|not found/i.test(e.message)) {
          throw new StudioError("connection_lost", "SYRA Studio restarted and lost track of this job.");
        }
        throw e;
      }
      if (this.studio.epoch !== epoch) throw new StudioError("connection_lost", "SYRA Studio restarted and lost track of this job.");
      const j = r.json ?? {};
      const status = String(j.status ?? "");
      if (status === "complete" || status === "failed" || status === "cancelled") {
        return { status, file: j.file, error: j.error ? String(j.error) : undefined, raw: j } as JobResult;
      }
      const pct = typeof j.progress === "number" ? j.progress : 0;
      onUpdate({ fraction: Math.max(0, Math.min(1, pct / 100)), label: String(j.stage ?? (status === "queued" ? "Waiting for SYRA Studio" : "Working")), timeLeftSec: typeof j.timeLeftSeconds === "number" ? j.timeLeftSeconds : undefined });
      await new Promise((ok) => setTimeout(ok, everyMs));
    }
  }
}

/** Studio tools that take no projectId (docs/00-audit.md §2). */
const NO_PROJECT = new Set(["get_app_info", "list_open_projects", "create_project", "open_project", "job_status", "list_styles", "get_style", "show_styles", "get_style_picks"]);
