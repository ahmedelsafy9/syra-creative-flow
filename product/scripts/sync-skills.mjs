// Copies every skill on this PC into product/skills-library: the skills the app ships to every user and installs into
// their Claude when it's missing (server/src/skills/library.ts). Run it on the owner's PC when skills change, then
// commit and push: the next release carries them.
//
//   node scripts/sync-skills.mjs            (from product/)
//
// Sources: the owner's Claude skills (~/.claude/skills, linked folders followed) and the skills added in the app
// (C:\SYRA\Creative Flow\skills). Left out: anything a PC rebuilds or keeps for itself (node_modules, Python caches and
// virtual environments, git folders, config.local.json, a skill's memory). Secrets are blanked; if anything key-like is
// still there afterwards, the script stops and nothing is written.

import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const product = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(product, "skills-library");
const sources = [join(homedir(), ".claude", "skills"), join(process.env.SystemDrive ?? "C:", "\\", "SYRA", "Creative Flow", "skills")];

const SKIP_DIRS = new Set(["node_modules", ".venv", "venv", ".git", "__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache"]);
// .gitkeep placeholders aren't shipped (the installer builder drops dot-files): empty folders are listed in the manifest
// instead and made by the installer.
const SKIP_FILE = (name) => name === "config.local.json" || name.endsWith(".pyc") || /^\.env(\..*)?$/.test(name) || name === "Thumbs.db" || name === ".DS_Store" || name === ".gitkeep";
// A skill's memory is the owner's own history (reels made, notes): the folder ships empty.
const MEMORY = "memory";

/** Known secrets in the owner's skills, blanked in the copy (the owner's own files keep them). */
const SCRUB = [{ file: /reels-auto[\\/]scripts[\\/]common\.py$/, find: /("freesound_api_key"\s*:\s*")[^"]*(")/g, to: "$1$2" }];
/** Anything that still looks like a key stops the sync. */
const KEYLIKE = /(sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|gho_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|Bearer [a-f0-9]{40,}|"(?:[a-z_]*api[_-]?key|token|secret)"\s*:\s*"[A-Za-z0-9_\-]{16,}")/i;
const TEXT = /\.(md|txt|json|jsonl|ya?ml|py|mjs|cjs|js|ts|tsx|html|css|svg|toml|ini|cfg|sh|ps1|bat)$/i;

function skillsIn(root) {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .map((d) => join(root, d.name))
    .map((p) => {
      try {
        return realpathSync(p); // a linked skill folder (find-skills) is copied from where it really is
      } catch {
        return null;
      }
    })
    .filter((p) => p && statSync(p).isDirectory() && existsSync(join(p, "SKILL.md")));
}

const picked = new Map(); // id → folder (the first source with a name wins, as in the app's Skill Center)
for (const root of sources) for (const dir of skillsIn(root)) {
  const id = basename(dir);
  if (!picked.has(id)) picked.set(id, dir);
}
if (!picked.size) throw new Error("No skills found to copy.");

const staging = `${out}.staging`;
rmSync(staging, { recursive: true, force: true });
mkdirSync(staging, { recursive: true });
const manifest = [];
const problems = [];

for (const [id, src] of [...picked].sort()) {
  const dest = join(staging, id);
  cpSync(src, dest, {
    recursive: true,
    dereference: true,
    filter: (from) => {
      const name = basename(from);
      if (statSync(from).isDirectory()) return !SKIP_DIRS.has(name);
      if (SKIP_FILE(name)) return false;
      const rel = relative(src, from).split(/[\\/]/);
      // A skill's packaged copy of itself (<id>.zip at its top level) is redundant.
      if (rel.length === 1 && /\.zip$/i.test(name)) return false;
      return rel[0] !== MEMORY;
    },
  });
  // Git and the installer builder keep no empty folders, and a skill may expect its own (memory/, a template's audio/):
  // they are listed in the manifest and the installer makes them.
  const emptyDirs = [];
  const findEmpty = (d) => {
    const entries = readdirSync(d, { withFileTypes: true });
    if (!entries.length && d !== dest) emptyDirs.push(relative(dest, d).replace(/\\/g, "/"));
    for (const e of entries) if (e.isDirectory()) findEmpty(join(d, e.name));
  };
  findEmpty(dest);
  const files = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else files.push(p);
    }
  };
  walk(dest);
  files.sort();
  const hash = createHash("sha256");
  let bytes = 0;
  for (const f of files) {
    if (TEXT.test(f)) {
      let text = readFileSync(f, "utf8");
      for (const s of SCRUB) if (s.file.test(f)) text = text.replace(s.find, s.to);
      writeFileSync(f, text);
      const m = text.match(KEYLIKE);
      if (m) problems.push(`${relative(staging, f)}: ${m[0].slice(0, 24)}…`);
    }
    const data = readFileSync(f);
    bytes += data.length;
    hash.update(relative(dest, f).replace(/\\/g, "/")).update(data);
  }
  const head = readFileSync(join(dest, "SKILL.md"), "utf8").match(/^---\s*\n([\s\S]*?)\n---/)?.[1] ?? "";
  const field = (k) => head.match(new RegExp(`^${k}:\\s*(.*)$`, "m"))?.[1]?.trim().replace(/^["']|["']$/g, "");
  manifest.push({ id, name: field("name") ?? id, description: (field("description") ?? "").slice(0, 300), hash: hash.digest("hex").slice(0, 16), files: files.length, bytes, ...(emptyDirs.length ? { emptyDirs: emptyDirs.sort() } : {}) });
}

if (problems.length) {
  rmSync(staging, { recursive: true, force: true });
  console.error("Stopped: these still look like secrets. Blank them (add a rule to SCRUB) and run again:\n  " + problems.join("\n  "));
  process.exit(1);
}

writeFileSync(join(staging, "manifest.json"), JSON.stringify({ skills: manifest }, null, 2) + "\n");
rmSync(out, { recursive: true, force: true });
cpSync(staging, out, { recursive: true });
rmSync(staging, { recursive: true, force: true });
for (const s of manifest) console.log(`${s.id.padEnd(30)} ${(s.bytes / 1e6).toFixed(1).padStart(6)} MB  ${String(s.files).padStart(4)} files  ${s.hash}`);
console.log(`${manifest.length} skills → ${relative(process.cwd(), out) || out}`);
