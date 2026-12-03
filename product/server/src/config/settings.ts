// The person's settings: one small JSON file. There are no API keys anywhere: Claude is the Director (docs/02).

import { readFile } from "node:fs/promises";
import { totalmem } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { writeJsonAtomic } from "../store/atomic.ts";

/** Five courses of twelve lessons, each with its master: every session of a full batch at once. */
export const MAX_SESSIONS = 65;

export const SettingsSchema = z.object({
  productionsFolder: z.string().default("C:\\SYRA\\Productions"),
  approvals: z.enum(["guided", "autopilot"]).default("guided"),
  /** How Claude makes the narration by default. */
  voiceRoute: z.enum(["fish", "ai-studio", "own"]).default("fish"),
  /** Built-in skills switched off for new videos. */
  disabledSkills: z.array(z.string()).default([]),
  /** The person's own skills (their Claude skills, or added in the app) ticked for every new video. */
  enabledSkills: z.array(z.string()).default([]),
  port: z.number().int().default(4310),
  /** Bulk production: where courses are kept (docs/03-bulk-production.md §3.2). */
  coursesFolder: z.string().default("C:\\SYRA\\Courses"),
  /** Where Chrome saves downloads (AI Studio narrations are picked up from there). Empty: the user's Downloads. */
  downloadsFolder: z.string().optional(),
  /** Saved primary + secondary pairs (§3.7). */
  themes: z.array(z.object({ name: z.string(), primary: z.string(), secondary: z.string() })).default([]),
  /**
   * The Claude sessions of bulk production (docs/04-course-sessions.md): a master session per course and a session per
   * lesson, at most `sessions` running at once (`auto`: as many as this PC's memory holds, `defaultSessions()`; unset or
   * 0: none, the team's own agents run them from the one sentence, owner 2026-12-03). `max` is the old worker count, no longer used. `claudePath` when the Claude CLI
   * isn't found by itself; `model` to choose one (empty: Claude's default).
   */
  workers: z
    .object({
      max: z.number().int().min(0).max(12).default(4),
      sessions: z.number().int().min(0).max(MAX_SESSIONS).optional(),
      auto: z.boolean().optional(),
      model: z.string().max(60).optional(),
      claudePath: z.string().max(400).optional(),
    })
    .default({ max: 4 }),
});
export type Settings = z.infer<typeof SettingsSchema>;

/**
 * How many Claude sessions this PC holds at once: about 0.5 GB each, after ~12 GB for Windows, SYRA Studio (its
 * renders) and the app (live run 2026-11-28, 16 GB laptop: 4 sessions left ~3 GB free). 16 GB → 8, 32 GB → 40.
 */
export function defaultSessions(totalBytes = totalmem()): number {
  const gb = totalBytes / 1024 ** 3;
  return Math.max(2, Math.min(MAX_SESSIONS, Math.floor((gb - 12) / 0.5)));
}

/**
 * The app's own sessions allowed at once: the team's number, this PC's default when the team chose Automatic, else none
 * (owner, 2026-12-03: the agent chat given the one sentence leads the courses and starts their sessions).
 */
export function sessionsAtOnce(s: Settings): number {
  return s.workers.sessions ?? (s.workers.auto ? defaultSessions() : 0);
}

export class SettingsStore {
  private value: Settings = SettingsSchema.parse({});
  private readonly file: string;

  constructor(dataDir: string) {
    this.file = join(dataDir, "settings.json");
  }

  async load(): Promise<Settings> {
    try {
      this.value = SettingsSchema.parse(JSON.parse(await readFile(this.file, "utf8")));
    } catch {
      this.value = SettingsSchema.parse({});
    }
    return this.value;
  }

  get(): Settings {
    return this.value;
  }

  async update(patch: Partial<Settings>): Promise<Settings> {
    this.value = SettingsSchema.parse({ ...this.value, ...patch });
    await writeJsonAtomic(this.file, this.value);
    return this.value;
  }
}
