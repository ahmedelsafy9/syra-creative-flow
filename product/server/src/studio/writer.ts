// The only writer to SYRA Studio projects in bulk production (docs/03-bulk-production.md §3.6). Studio allows one agent
// task per project, and a second begin_task silently ends the first (packages/gateway beginTask), so every change to a
// course project goes through this queue: one labelled Studio task at a time per project, end_task in a finally.
// Reads (frames, contact sheets, mix, lint) don't need a task and run alongside.

import { StudioClient, type StudioResult } from "./client.ts";
import { StudioSession } from "./session.ts";

export class StudioWriter {
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(private readonly studio: StudioClient) {}

  /** Runs `fn` as one Studio task on `projectId`, after any change already queued for that project. */
  edit<T>(projectId: string, label: string, fn: (s: StudioSession) => Promise<T>): Promise<T> {
    const key = projectId.toLowerCase();
    const before = this.queues.get(key) ?? Promise.resolve();
    const run = before.then(() => {
      const s = new StudioSession(this.studio, projectId);
      return s.withTask(label, () => fn(s));
    });
    this.queues.set(key, run.catch(() => undefined));
    return run;
  }

  /** A read on the project (no task, not queued). */
  read(projectId: string, name: string, args: Record<string, unknown> = {}, timeoutMs?: number): Promise<StudioResult> {
    return new StudioSession(this.studio, projectId).call(name, args, timeoutMs);
  }

  session(projectId: string): StudioSession {
    return new StudioSession(this.studio, projectId);
  }
}
