// The installed app's start-up setup: the skills it ships go into the user's Claude when missing (and are updated only
// when the user hasn't changed them), and Claude is connected to this app and to Google Flow when it isn't yet.

import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { hashSkill, installLibrary, MARKER, readLibrary } from "../src/skills/library.ts";
import { setupClaude } from "../src/setup/claude.ts";

async function makeLibrary(root: string, version: string) {
  const lib = join(root, `lib-${version}`);
  await mkdir(join(lib, "talking-heads", "references"), { recursive: true });
  await writeFile(join(lib, "talking-heads", "SKILL.md"), `---\nname: talking-heads\ndescription: test ${version}\n---\nVersion ${version}.`);
  await writeFile(join(lib, "talking-heads", "references", "guide.md"), `Guide ${version}`);
  await mkdir(join(lib, "mine"), { recursive: true });
  await writeFile(join(lib, "mine", "SKILL.md"), "---\nname: mine\n---\nThe app's version.");
  const skills = [];
  for (const id of ["talking-heads", "mine"]) skills.push({ id, name: id, description: "", hash: await hashSkill(join(lib, id)), files: 1, bytes: 1, ...(id === "talking-heads" ? { emptyDirs: ["memory", "templates/audio"] } : {}) });
  await writeFile(join(lib, "manifest.json"), JSON.stringify({ skills }));
  return lib;
}

describe("the skills the app ships", () => {
  it("installs what's missing, updates only untouched skills, and never touches the user's own", async () => {
    const root = await mkdtemp(join(tmpdir(), "flow-lib-"));
    const claude = join(root, "claude-skills");
    // The user already has their own "mine" skill.
    await mkdir(join(claude, "mine"), { recursive: true });
    await writeFile(join(claude, "mine", "SKILL.md"), "---\nname: mine\n---\nThe user's own.");

    const v1 = await makeLibrary(root, "1");
    expect(await installLibrary(v1, claude)).toMatchObject({ installed: ["talking-heads"], updated: [], kept: ["mine"], problems: [] });
    expect(await readFile(join(claude, "talking-heads", "references", "guide.md"), "utf8")).toBe("Guide 1");
    // Its empty folders (nothing ships them) are made on install.
    expect(existsSync(join(claude, "talking-heads", "memory")) && existsSync(join(claude, "talking-heads", "templates", "audio"))).toBe(true);
    expect(JSON.parse(await readFile(join(claude, "talking-heads", MARKER), "utf8")).hash).toBe((await readLibrary(v1))[0]!.hash);
    expect(await readFile(join(claude, "mine", "SKILL.md"), "utf8")).toMatch(/user's own/);
    // A skill the user added in the app (not in Claude's folder) is theirs too: not installed again.
    await mkdir(join(root, "added", "talking-heads"), { recursive: true });
    await writeFile(join(root, "added", "talking-heads", "SKILL.md"), "---\nname: talking-heads\n---\nAdded in the app.");
    const fresh = join(root, "claude-fresh");
    expect(await installLibrary(v1, fresh, [join(root, "added")])).toMatchObject({ installed: ["mine"], kept: ["talking-heads"] });
    expect(existsSync(join(fresh, "talking-heads"))).toBe(false);
    // A second start: nothing to do.
    expect(await installLibrary(v1, claude)).toMatchObject({ installed: [], updated: [], kept: ["talking-heads", "mine"] });

    // The PC added packages and its own settings to the skill (Claude ran npm install): that is not a change.
    await mkdir(join(claude, "talking-heads", "node_modules", "x"), { recursive: true });
    await writeFile(join(claude, "talking-heads", "node_modules", "x", "index.js"), "x");
    await writeFile(join(claude, "talking-heads", "config.local.json"), "{}");
    const v2 = await makeLibrary(root, "2");
    expect(await installLibrary(v2, claude)).toMatchObject({ installed: [], updated: ["talking-heads"], kept: ["mine"] });
    expect(await readFile(join(claude, "talking-heads", "references", "guide.md"), "utf8")).toBe("Guide 2");
    expect(existsSync(join(claude, "talking-heads", "node_modules", "x", "index.js"))).toBe(true);
    expect(existsSync(join(claude, "talking-heads", "config.local.json"))).toBe(true);

    // The user edits the skill: the next version leaves it alone.
    await writeFile(join(claude, "talking-heads", "SKILL.md"), "---\nname: talking-heads\n---\nMy edits.");
    const v3 = await makeLibrary(root, "3");
    expect(await installLibrary(v3, claude)).toMatchObject({ installed: [], updated: [], kept: ["talking-heads", "mine"] });
    expect(await readFile(join(claude, "talking-heads", "SKILL.md"), "utf8")).toMatch(/My edits/);
  });

  it("ships skills whose fingerprints the installer reads the same way", async () => {
    const lib = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../skills-library");
    const skills = await readLibrary(lib);
    expect(skills.length).toBeGreaterThan(5);
    for (const s of skills) expect(await hashSkill(join(lib, s.id)), s.id).toBe(s.hash);
    // Nothing machine-only or secret was shipped.
    const reels = await readFile(join(lib, "reels-auto", "scripts", "common.py"), "utf8");
    expect(reels).toMatch(/"freesound_api_key": ""/);
    expect(skills.some((s) => existsSync(join(lib, s.id, "config.local.json")))).toBe(false);
    expect(skills.some((s) => existsSync(join(lib, s.id, "node_modules")))).toBe(false);
  });
});

describe("connecting the user's Claude", () => {
  const base = { claudeExe: "claude.exe", url: "http://127.0.0.1:4310", token: "t0k3n", googleFlow: { command: "SYRA Creative Flow.exe", args: ["C:/app/google-flow-mcp/dist/cli.js"], env: { ELECTRON_RUN_AS_NODE: "1" } } };

  it("adds SYRA Creative Flow and Google Flow on a PC that has neither", async () => {
    const calls: string[][] = [];
    const r = await setupClaude({ ...base, exec: async (_e, a) => void calls.push(a), servers: async () => ({}) });
    expect(r).toMatchObject({ claude: "found", flow: "added", googleFlow: "added", problems: [] });
    expect(calls).toEqual([
      ["mcp", "add", "--scope", "user", "--transport", "http", "syra-creative-flow", "http://127.0.0.1:4310/mcp", "--header", "Authorization: Bearer t0k3n"],
      ["mcp", "add", "--scope", "user", "-e", "ELECTRON_RUN_AS_NODE=1", "google-flow", "--", "SYRA Creative Flow.exe", "C:/app/google-flow-mcp/dist/cli.js"],
    ]);
  });

  it("changes nothing that is already right, replaces only its own out-of-date entry, and never the user's Google Flow", async () => {
    const calls: string[][] = [];
    const exec = async (_e: string, a: string[]) => void calls.push(a);
    const ok = await setupClaude({ ...base, exec, servers: async () => ({ "syra-creative-flow": { type: "http", url: "http://127.0.0.1:4310/mcp", headers: { Authorization: "Bearer t0k3n" } }, "google-flow": { command: "node", args: ["their/cli.js"] } }) });
    expect(ok).toMatchObject({ flow: "ok", googleFlow: "left" });
    expect(calls).toEqual([]);
    const stale = await setupClaude({ ...base, exec, servers: async () => ({ "syra-creative-flow": { type: "http", url: "http://127.0.0.1:4310/mcp", headers: { Authorization: "Bearer old" } } }) });
    expect(stale.flow).toBe("updated");
    expect(calls[0]).toEqual(["mcp", "remove", "syra-creative-flow", "--scope", "user"]);
  });

  it("says so plainly when Claude Code isn't installed", async () => {
    expect(await setupClaude({ ...base, claudeExe: undefined })).toMatchObject({ claude: "missing", flow: "skipped", googleFlow: "skipped" });
  });
});
