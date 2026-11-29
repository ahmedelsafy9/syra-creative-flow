// The skills the app ships (product/skills-library, copied from the owner's PC by scripts/sync-skills.mjs) go into the
// user's Claude (~/.claude/skills) when they are missing, so Claude has them in every chat and the Skill Center lists
// them. Rules, in order:
//   - a skill the user doesn't have is installed, with a note (.syra-skill.json) of the version it came as;
//   - a skill the app installed and the user hasn't changed is updated when a newer version ships;
//   - anything else (the user's own skills, or ones they changed) is never touched.
// What a PC adds to a skill by itself (node_modules, Python caches, config.local.json, its memory) is kept and doesn't
// count as a change.

import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";

export const MARKER = ".syra-skill.json";
const LOCAL_DIRS = new Set(["node_modules", ".venv", "venv", ".git", "__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache"]);

export interface LibrarySkill {
  id: string;
  name: string;
  description: string;
  hash: string;
  files: number;
  bytes: number;
}

export interface LibraryResult {
  installed: string[];
  updated: string[];
  /** Left as they are: the user's own, or changed since the app installed them. */
  kept: string[];
  problems: string[];
}

/** Whether a file is the PC's own addition to a skill (kept on update, left out of the hash). */
function local(rel: string[]): boolean {
  const name = rel[rel.length - 1]!;
  if (rel.slice(0, -1).some((d) => LOCAL_DIRS.has(d))) return true;
  if (name === MARKER || name === "config.local.json" || name.endsWith(".pyc") || /^\.env(\..*)?$/.test(name) || name === "Thumbs.db" || name === ".DS_Store") return true;
  return rel[0] === "memory" && name !== ".gitkeep";
}

/** A skill folder's identity: every shipped file's path and bytes (the same as the library's manifest hash). */
export async function hashSkill(dir: string): Promise<string> {
  const files: string[] = [];
  const walk = async (d: string) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      const rel = relative(dir, p).split(/[\\/]/);
      if (e.isDirectory()) {
        if (!LOCAL_DIRS.has(e.name)) await walk(p);
      } else if (!local(rel)) files.push(p);
    }
  };
  await walk(dir);
  files.sort();
  const h = createHash("sha256");
  for (const f of files) h.update(relative(dir, f).replace(/\\/g, "/")).update(await readFile(f));
  return h.digest("hex").slice(0, 16);
}

export async function readLibrary(libraryDir: string): Promise<LibrarySkill[]> {
  try {
    return (JSON.parse(await readFile(join(libraryDir, "manifest.json"), "utf8")) as { skills: LibrarySkill[] }).skills;
  } catch {
    return [];
  }
}

const exists = (p: string) => stat(p).then(() => true, () => false);

/** Installs the skills the user's Claude is missing, and updates the ones the app installed if they're unchanged. */
export async function installLibrary(libraryDir: string, claudeSkillsDir: string): Promise<LibraryResult> {
  const result: LibraryResult = { installed: [], updated: [], kept: [], problems: [] };
  const skills = await readLibrary(libraryDir);
  if (!skills.length) return result;
  await mkdir(claudeSkillsDir, { recursive: true });
  for (const s of skills) {
    const from = join(libraryDir, s.id);
    const to = join(claudeSkillsDir, s.id);
    try {
      if (!(await exists(to))) {
        await cp(from, to, { recursive: true });
        await writeFile(join(to, MARKER), JSON.stringify({ hash: s.hash, by: "SYRA Creative Flow", at: new Date().toISOString() }, null, 2));
        result.installed.push(s.id);
        continue;
      }
      const mark = await readFile(join(to, MARKER), "utf8").then((t) => JSON.parse(t) as { hash?: string }, () => null);
      // Not installed by the app (the user's own), already this version, or changed by the user: leave it.
      if (!mark?.hash || mark.hash === s.hash || (await hashSkill(to)) !== mark.hash) {
        result.kept.push(s.id);
        continue;
      }
      // Unchanged since the app installed it: replace the shipped files, keep what the PC added (node_modules…).
      for (const e of await readdir(to, { withFileTypes: true })) {
        if (LOCAL_DIRS.has(e.name) || e.name === MARKER || e.name === "config.local.json" || e.name === "memory") continue;
        await rm(join(to, e.name), { recursive: true, force: true });
      }
      await cp(from, to, { recursive: true, force: true });
      await writeFile(join(to, MARKER), JSON.stringify({ hash: s.hash, by: "SYRA Creative Flow", at: new Date().toISOString() }, null, 2));
      result.updated.push(s.id);
    } catch (e) {
      result.problems.push(`${s.id}: ${(e as Error).message}`);
    }
  }
  return result;
}
