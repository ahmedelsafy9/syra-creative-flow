// The Skill Center (docs/01-architecture.md §5). A skill is a folder: SKILL.md (Agent Skills frontmatter + instructions)
// and optional references/*.md. Adding expertise is adding a folder; nothing in the app changes.
// Two folders are read: the skills that come with the app (built-in) and the ones the person added from the app
// (skills/manage.ts). A standard Claude skill (only name + description) is accepted as it is.
// The Director only ever sees the index (name + one line); bodies load on demand.

import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import type { SkillUse, TaskKind } from "@syra-flow/shared";
import { isInside } from "../config/paths.ts";

export const TASK_KINDS = ["analyze_script", "creative_direction", "plan_scenes", "voice", "voice_review", "transcribe_voice", "image", "studio_setup", "build_scene", "assemble", "review", "preview_gate", "render"] as const;
export const CATEGORIES = ["core", "creative", "story", "visual", "motion", "audio", "language", "quality", "studio", "general"] as const;
export const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** "egyptian-arabic-explainer" → "Egyptian arabic explainer" */
export function titleFromName(name: string): string {
  const t = name.replace(/-/g, " ").trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const Frontmatter = z.object({
  name: z.string().regex(SKILL_NAME, "name must be lowercase letters, numbers and dashes"),
  // Claude accepts longer descriptions than its documented 1,024 characters, so a long one is shortened, not refused.
  description: z
    .string()
    .min(10, "description must say when to use the skill")
    .transform((d) => (d.length > 1024 ? `${d.slice(0, 1020).trimEnd()}…` : d)),
  title: z.string().min(2).max(80).optional(),
  category: z.enum(CATEGORIES).catch("general").default("general"),
  version: z.coerce.string().regex(/^\d+(\.\d+){0,2}$/).catch("1.0.0").default("1.0.0"),
  enabled: z.boolean().default(true),
  applies_to: z.array(z.enum(TASK_KINDS)).catch([]).default([]),
  uses: z.array(z.string()).catch([]).default([]),
  always: z.boolean().default(false),
});

/** built-in: comes with the app. added: added in the app (a copy we own). claude: the person's own Claude skills folder, read in place, never changed. */
export type SkillSource = "built-in" | "added" | "claude";

/** What decides whether a skill is ticked for new videos. */
export interface SkillDefaults {
  /** Built-in skills switched off. */
  disabled: string[];
  /** The person's own skills (added or Claude) switched on. */
  enabled: string[];
}

/** A plain refusal about a skill, shown to the person as it is. */
export class SkillError extends Error {}

export interface Skill {
  id: string;
  title: string;
  description: string;
  category: string;
  version: string;
  enabled: boolean;
  appliesTo: TaskKind[];
  uses: string[];
  /** Loaded into every Director task (only the core charter extension should be). */
  always: boolean;
  /** Came with the app, added in the app (only those can be removed), or read from the person's Claude skills. */
  source: SkillSource;
  /** True when the folder holds more than SKILL.md and references (scripts, assets…), which the skill may point to. */
  hasFiles: boolean;
  hash: string;
  dir: string;
  body: string;
  references: string[];
}

export interface SkillProblem {
  folder: string;
  problem: string;
}

/** Parses a SKILL.md. Throws a plain message when it can't be used. */
export function parseSkillFile(text: string): { fm: z.infer<typeof Frontmatter>; body: string; raw: Record<string, unknown> } {
  const m = text.replace(/^\uFEFF/, "").match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) throw new SkillError("SKILL.md must start with a --- frontmatter block (name and description).");
  let raw: Record<string, unknown>;
  try {
    raw = (parseYaml(m[1]!) ?? {}) as Record<string, unknown>;
  } catch {
    // Claude itself accepts frontmatter that strict YAML refuses (a description with an unquoted ": "), so do the same:
    // read each top-level "key: value" line as plain text.
    raw = looseFrontmatter(m[1]!);
    if (!raw.name || !raw.description) throw new SkillError("The frontmatter at the top of SKILL.md isn't valid YAML.");
  }
  const fm = Frontmatter.safeParse(raw);
  if (!fm.success) throw new SkillError(`SKILL.md: ${fm.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  return { fm: fm.data, body: m[2]!.trim(), raw };
}

function looseFrontmatter(text: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!m) continue;
    const v = m[2]!.trim().replace(/^(["'])(.*)\1$/, "$2");
    out[m[1]!] = v === "true" ? true : v === "false" ? false : v;
  }
  return out;
}

export class SkillCatalog {
  private skills = new Map<string, Skill>();
  problems: SkillProblem[] = [];
  private readonly roots: { dir: string; source: SkillSource }[];

  /** `dirs`: the built-in skills folder, then the folder of skills added in the app, then the person's Claude skills. */
  constructor(
    dirs: string | string[],
    private readonly defaults: () => SkillDefaults = () => ({ disabled: [], enabled: [] }),
  ) {
    const list = Array.isArray(dirs) ? dirs : [dirs];
    const sources: SkillSource[] = ["built-in", "added", "claude"];
    this.roots = list.map((dir, i) => ({ dir, source: sources[i] ?? "added" }));
  }

  /** Where skills the person adds go. */
  get addedDir(): string | undefined {
    return this.roots.find((r) => r.source === "added")?.dir;
  }

  /** Scans the skills folders. A broken skill is listed with its problem and skipped; the app still starts. */
  async load(): Promise<void> {
    const next = new Map<string, Skill>();
    const problems: SkillProblem[] = [];
    // Built-in first, then the person's Claude skills, then copies added in the app: the first with a name wins.
    const order: SkillSource[] = ["built-in", "claude", "added"];
    for (const root of [...this.roots].sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source))) {
      let folders: string[] = [];
      try {
        // Folders, and links to folders (skills installed by a skills manager are often links).
        folders = (await readdir(root.dir, { withFileTypes: true })).filter((d) => d.isDirectory() || d.isSymbolicLink()).map((d) => d.name);
      } catch {
        if (root.source === "built-in") problems.push({ folder: root.dir, problem: "The skills folder doesn't exist." });
      }
      for (const folder of folders.sort()) {
        const dir = join(root.dir, folder);
        try {
          let text: string;
          try {
            text = await readFile(join(dir, "SKILL.md"), "utf8");
          } catch (e) {
            if (root.source === "claude") continue; // not a skill folder
            throw e;
          }
          const { fm, body } = parseSkillFile(text);
          // The person's Claude skills are read as they are: the folder name is the id when the two differ.
          if (fm.name !== folder && root.source !== "claude") throw new Error(`name "${fm.name}" must match the folder name "${folder}".`);
          if (root.source === "claude") fm.name = folder;
          if (next.has(fm.name)) {
            // An app copy of a Claude skill (or a Claude skill named like a built-in): the first one is used, quietly.
            if (root.source !== "built-in") continue;
            throw new Error(`a skill called "${fm.name}" is already installed.`);
          }
          const refs = await listRefs(join(dir, "references")).catch(() => []);
          const entries = await readdir(dir).catch(() => [] as string[]);
          next.set(fm.name, {
            id: fm.name,
            title: fm.title ?? titleFromName(fm.name),
            description: fm.description,
            category: fm.category,
            version: fm.version,
            enabled: fm.enabled,
            appliesTo: fm.applies_to as TaskKind[],
            uses: fm.uses,
            always: fm.always,
            source: root.source,
            hasFiles: entries.some((e) => e !== "SKILL.md" && e !== "references"),
            hash: createHash("sha256").update(text).digest("hex").slice(0, 12),
            dir,
            body,
            references: refs.map((r) => relative(dir, r).replace(/\\/g, "/")),
          });
        } catch (e) {
          const msg = e instanceof z.ZodError ? e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") : (e as Error).message;
          problems.push({ folder: root.source === "built-in" ? folder : `${folder} (${root.source === "claude" ? "your Claude skills" : "added"})`, problem: msg });
        }
      }
    }
    this.skills = next;
    this.problems = problems;
  }

  /** On = used by default in new productions (Settings). The charter is always on. */
  private isOn(s: Skill): boolean {
    if (s.always) return true;
    const d = this.defaults();
    return s.source === "built-in" ? s.enabled && !d.disabled.includes(s.id) : d.enabled.includes(s.id);
  }

  all(): (Skill & { on: boolean })[] {
    return [...this.skills.values()].map((s) => ({ ...s, on: this.isOn(s) }));
  }

  /** A skill that is on (used by default). */
  get(id: string): Skill | undefined {
    const s = this.skills.get(id);
    return s && this.isOn(s) ? s : undefined;
  }

  /** Any installed skill, on or off (a production may have chosen one that is off by default). */
  find(id: string): Skill | undefined {
    return this.skills.get(id);
  }

  /** The skills a new production gets when nobody chose: every skill that is on. */
  defaultIds(): string[] {
    return [...this.skills.values()].filter((s) => this.isOn(s)).map((s) => s.id);
  }

  /** A production's skill choice made valid: only installed skills, always with the charter (always-skills). */
  resolveChoice(ids: string[] | undefined): string[] {
    if (!ids) return this.defaultIds();
    const always = [...this.skills.values()].filter((s) => s.always).map((s) => s.id);
    return [...new Set([...always, ...ids.filter((id) => this.skills.has(id))])];
  }

  /** What the Director sees about skills: never the bodies. With `ids`, only those (a production's choice). */
  index(ids?: string[]): string {
    return [...this.skills.values()]
      .filter((s) => (ids ? ids.includes(s.id) : this.isOn(s)))
      .map((s) => `- ${s.id} (${s.category}): ${s.description}`)
      .join("\n");
  }

  /**
   * Skills a task card brings for a task kind: those whose applies_to names it, from the production's chosen skills
   * (or the default set). Chosen skills with no applies_to are for the whole video: they come with the first task.
   */
  forKind(kind: TaskKind, chosen?: string[]): Skill[] {
    const ok = (s: Skill) => (chosen ? chosen.includes(s.id) : this.isOn(s));
    return [...this.skills.values()].filter((s) => ok(s) && (s.always || s.appliesTo.includes(kind) || (kind === "analyze_script" && !s.appliesTo.length)));
  }

  use(s: Skill): SkillUse {
    return { id: s.id, title: s.title, version: s.version };
  }

  /** One reference file of a skill, confined to the skill's folder. */
  async readReference(id: string, path: string): Promise<string> {
    const s = this.find(id);
    if (!s) throw new Error(`There is no skill "${id}".`);
    const file = resolve(s.dir, path);
    if (!isInside(s.dir, file) || !s.references.includes(relative(s.dir, file).replace(/\\/g, "/"))) {
      throw new Error(`"${path}" is not one of ${id}'s reference files: ${s.references.join(", ") || "it has none"}.`);
    }
    return readFile(file, "utf8");
  }
}

async function listRefs(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const d of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, d.name);
    if (d.isDirectory()) out.push(...(await listRefs(p)));
    else if (/\.(md|txt|json|ya?ml)$/i.test(d.name)) out.push(p);
  }
  return out;
}
