// Adding and removing skills from the app. Added skills live in their own folder (C:\SYRA\Creative Flow\skills),
// apart from the built-in ones, which are never changed. (The person's own Claude skills, ~/.claude/skills, need no
// adding: the catalog reads them in place.) Two ways in:
//   - an uploaded SKILL.md, or a .zip / .skill package holding a skill folder;
//   - written in the app (title, when to use it, instructions).
// Every added SKILL.md gets SYRA's few extra fields (title, when it applies) in its frontmatter; the instructions are
// kept exactly as they were.

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, normalize, resolve, sep } from "node:path";
import { unzipSync } from "fflate";
import { stringify as stringifyYaml } from "yaml";
import { z } from "zod";
import type { TaskKind } from "@syra-flow/shared";
import { isInside } from "../config/paths.ts";
import { parseSkillFile, SkillError, titleFromName, type SkillCatalog } from "./catalog.ts";

export { SkillError };

/** When a skill is used, in the person's words, and the tasks each choice means. "whole" = the whole video. */
export const SKILL_USES = {
  whole: { label: "The whole video", kinds: [] as TaskKind[] },
  story: { label: "Writing and planning", kinds: ["analyze_script", "plan_scenes"] as TaskKind[] },
  look: { label: "Look and voice", kinds: ["creative_direction", "voice"] as TaskKind[] },
  scenes: { label: "Building scenes", kinds: ["plan_scenes", "build_scene", "assemble"] as TaskKind[] },
  review: { label: "Checking quality", kinds: ["review"] as TaskKind[] },
} as const;
export type SkillUseKey = keyof typeof SKILL_USES;
export const UseList = z.array(z.enum(Object.keys(SKILL_USES) as [SkillUseKey, ...SkillUseKey[]])).max(5).default(["whole"]);

/** The person's words for a skill's applies_to. */
export function useKeys(appliesTo: TaskKind[]): SkillUseKey[] {
  if (!appliesTo.length) return ["whole"];
  return (Object.keys(SKILL_USES) as SkillUseKey[]).filter((k) => k !== "whole" && SKILL_USES[k].kinds.some((x) => appliesTo.includes(x)));
}

function kindsFor(use: SkillUseKey[]): TaskKind[] {
  if (!use.length || use.includes("whole")) return [];
  return [...new Set(use.flatMap((k) => SKILL_USES[k].kinds))];
}

const SKIP = new Set(["node_modules", ".git", "__pycache__", ".venv", "venv", ".DS_Store"]);
const MAX_BYTES = 300 * 1024 * 1024;
const MAX_FILES = 5000;

export class SkillManager {
  constructor(private readonly catalog: SkillCatalog) {}

  private get dir(): string {
    const d = this.catalog.addedDir;
    if (!d) throw new SkillError("There is no folder for added skills.");
    return d;
  }

  /** An uploaded SKILL.md / .md, or a .zip / .skill package with a skill folder inside. */
  async addFromUpload(fileName: string, data: Buffer, use: SkillUseKey[]): Promise<string> {
    const name = decodeURIComponent(fileName).toLowerCase();
    if (/\.(zip|skill)$/.test(name)) return this.addZip(data, use);
    if (/\.md$/.test(name)) {
      const text = data.toString("utf8");
      let fmName: string;
      let content = text;
      try {
        fmName = parseSkillFile(text).fm.name;
      } catch {
        // A plain Markdown file: make it a skill named after the file, described by its first line.
        fmName = slug(name.replace(/\.md$/, "").replace(/^skill$/, "")) || `skill-${Date.now().toString(36)}`;
        const firstLine = text.split(/\r?\n/).map((l) => l.replace(/^#+\s*/, "").trim()).find(Boolean) ?? "";
        const description = firstLine.length >= 10 ? firstLine.slice(0, 300) : `Instructions from ${fileName}.`;
        content = `---\n${stringifyYaml({ name: fmName, description })}---\n\n${text}`;
      }
      this.checkFree(fmName);
      const dest = join(this.dir, fmName);
      await mkdir(dest, { recursive: true });
      await writeFile(join(dest, "SKILL.md"), content);
      await this.stamp(dest, { use, origin: `Uploaded file ${fileName}` }).catch(async (e) => {
        await rm(dest, { recursive: true, force: true });
        throw e;
      });
      await this.catalog.load();
      return fmName;
    }
    throw new SkillError("Add a SKILL.md file, or a .zip or .skill file with a skill folder inside.");
  }

  private async addZip(data: Buffer, use: SkillUseKey[]): Promise<string> {
    let files: Record<string, Uint8Array>;
    try {
      files = unzipSync(new Uint8Array(data), { filter: (f) => !f.name.split("/").some((part) => SKIP.has(part)) });
    } catch {
      throw new SkillError("That file couldn't be opened as a .zip.");
    }
    const names = Object.keys(files).filter((n) => !n.endsWith("/"));
    if (names.length > MAX_FILES) throw new SkillError("That package has too many files.");
    // The skill's folder is where the shallowest SKILL.md is.
    const skillMd = names.filter((n) => /(^|\/)SKILL\.md$/i.test(n)).sort((a, b) => a.split("/").length - b.split("/").length)[0];
    if (!skillMd) throw new SkillError("There is no SKILL.md in that package.");
    const prefix = skillMd.slice(0, skillMd.length - "SKILL.md".length);
    const { fm } = parseSkillFile(new TextDecoder().decode(files[skillMd]));
    this.checkFree(fm.name);
    const dest = join(this.dir, fm.name);
    let total = 0;
    try {
      for (const n of names) {
        if (!n.startsWith(prefix)) continue;
        const rel = normalize(n.slice(prefix.length));
        const out = resolve(dest, rel);
        if (!isInside(dest, out) || rel.startsWith(`..${sep}`)) throw new SkillError("That package has a file outside its folder.");
        total += files[n]!.length;
        if (total > MAX_BYTES) throw new SkillError("That package is too large (over 300 MB).");
        await mkdir(dirname(out), { recursive: true });
        await writeFile(out, files[n]!);
      }
      await this.stamp(dest, { use, origin: "Uploaded package" });
    } catch (e) {
      await rm(dest, { recursive: true, force: true });
      throw e;
    }
    await this.catalog.load();
    return fm.name;
  }

  /** A skill written in the app. */
  async create(input: { title: string; description: string; instructions: string; use: SkillUseKey[] }): Promise<string> {
    const name = slug(input.title) || `skill-${Date.now().toString(36)}`;
    const id = this.catalog.find(name) ? `${name.slice(0, 58)}-${Math.random().toString(36).slice(2, 6)}` : name;
    const dest = join(this.dir, id);
    await mkdir(dest, { recursive: true });
    await writeFile(join(dest, "SKILL.md"), `---\n${stringifyYaml({ name: id, description: input.description.trim() })}---\n\n${input.instructions.trim()}\n`);
    await this.stamp(dest, { use: input.use, title: input.title.trim(), origin: "Written in SYRA Creative Flow" });
    await this.catalog.load();
    return id;
  }

  /** Changes when an added skill is used. */
  async setUse(id: string, use: SkillUseKey[]): Promise<void> {
    const s = this.added(id);
    await this.stamp(s.dir, { use });
    await this.catalog.load();
  }

  /** Removes a skill the person added. Built-in skills can only be turned off. */
  async remove(id: string): Promise<void> {
    const s = this.added(id);
    if (!isInside(this.dir, s.dir) || resolve(s.dir) === resolve(this.dir)) throw new SkillError("That skill can't be removed.");
    await rm(s.dir, { recursive: true, force: true });
    await this.catalog.load();
  }

  private added(id: string) {
    const s = this.catalog.find(id);
    if (!s) throw new SkillError(`There is no skill "${id}".`);
    if (s.source === "claude") throw new SkillError("This is one of your Claude skills: change or remove it in Claude itself. Here you can only tick it.");
    if (s.source !== "added") throw new SkillError("Skills that come with SYRA Creative Flow can't be changed or removed; turn it off instead.");
    return s;
  }

  private checkFree(name: string) {
    if (this.catalog.find(name)) throw new SkillError(`A skill called "${name}" is already installed. Remove it first to replace it.`);
  }

  /** Writes SYRA's fields into the skill's frontmatter, keeping its other fields and its instructions as they were. */
  private async stamp(dir: string, o: { use?: SkillUseKey[]; title?: string; origin?: string }): Promise<void> {
    const file = join(dir, "SKILL.md");
    const text = await readFile(file, "utf8");
    const { fm, body, raw } = parseSkillFile(text);
    const next: Record<string, unknown> = { ...raw, name: fm.name, description: fm.description };
    next.title = o.title ?? fm.title ?? titleFromName(fm.name);
    if (o.use) next.applies_to = kindsFor(o.use);
    if (o.origin) next["syra-added-from"] = o.origin;
    delete next.always; // only the built-in charter is loaded into every task
    await writeFile(file, `---\n${stringifyYaml(next, { lineWidth: 0 })}---\n\n${body}\n`);
  }
}

function slug(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}
