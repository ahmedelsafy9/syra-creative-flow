// The person's settings: one small JSON file. There are no API keys anywhere: Claude is the Director (docs/02).

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { writeJsonAtomic } from "../store/atomic.ts";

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
  /** The voice list: narrators the team uses for courses (§3.8). */
  voices: z
    .array(z.object({ id: z.string(), name: z.string(), fishVoiceId: z.string(), note: z.string().optional() }))
    .default([]),
  /** Saved primary + secondary pairs (§3.7). */
  themes: z.array(z.object({ name: z.string(), primary: z.string(), secondary: z.string() })).default([]),
});
export type Settings = z.infer<typeof SettingsSchema>;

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
