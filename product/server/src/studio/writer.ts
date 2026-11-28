// The only writer to SYRA Studio projects in bulk production (docs/03-bulk-production.md §3.6). Studio allows one agent
// task per project, and a second begin_task silently ends the first (packages/gateway beginTask), so every change to a
// course project goes through this queue: one labelled Studio task at a time per project, end_task in a finally.
// Reads (frames, contact sheets, mix, lint) don't need a task and run alongside.

import { StudioClient, type StudioResult } from "./client.ts";
import { StudioSession } from "./session.ts";

export class StudioWriter {
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly opening = new Map<string, Promise<void>>();

  /** `locate` gives a project's folder, so a project Studio no longer has open can be opened again. */
  constructor(
    private readonly studio: StudioClient,
    private readonly locate?: (projectId: string) => string | undefined,
  ) {}

  /**
   * Opens the project again if SYRA Studio is running without it (Studio restarted or its window was closed: live run,
   * 2026-11-28, every scene was refused with "No project is open"). One check at a time per project.
   */
  ensureOpen(projectId: string): Promise<void> {
    const dir = this.locate?.(projectId);
    if (!dir) return Promise.resolve();
    const key = projectId.toLowerCase();
    const pending = this.opening.get(key);
    if (pending) return pending;
    const run = (async () => {
      const open = await this.studio.call("list_open_projects", {});
      const list: any[] = open.json?.projects ?? [];
      const here = list.some((p) => String(p.dir ?? "").toLowerCase() === dir.toLowerCase() || String(p.projectId ?? "").toLowerCase() === key);
      if (!here) await this.studio.call("open_project", { path: dir }, 180_000);
    })().finally(() => this.opening.delete(key));
    this.opening.set(key, run);
    return run;
  }

  /** Runs `fn` as one Studio task on `projectId`, after any change already queued for that project. */
  edit<T>(projectId: string, label: string, fn: (s: StudioSession) => Promise<T>): Promise<T> {
    const key = projectId.toLowerCase();
    const before = this.queues.get(key) ?? Promise.resolve();
    const run = before.then(async () => {
      await this.ensureOpen(projectId);
      const s = new StudioSession(this.studio, projectId);
      return s.withTask(label, () => fn(s));
    });
    this.queues.set(key, run.catch(() => undefined));
    return run;
  }

  /** A read on the project (no task, not queued). */
  async read(projectId: string, name: string, args: Record<string, unknown> = {}, timeoutMs?: number): Promise<StudioResult> {
    await this.ensureOpen(projectId);
    return new StudioSession(this.studio, projectId).call(name, args, timeoutMs);
  }

  session(projectId: string): StudioSession {
    return new StudioSession(this.studio, projectId);
  }
}
