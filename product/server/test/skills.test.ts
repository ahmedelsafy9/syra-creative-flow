// Adding skills from the app (from the person's Claude skills, an uploaded file or package, or written in the app),
// removing them, and choosing skills per production: what the task cards and the brief then carry.

import { mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync, strToU8 } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startHttp } from "../src/api/http.ts";
import { App } from "../src/app.ts";
import { StudioClient, type StudioState } from "../src/studio/client.ts";

class NoStudio extends StudioClient {
  constructor() {
    super("unused");
  }
  override async connect(): Promise<StudioState> {
    this.state = "not_running";
    return this.state;
  }
}

let app: App;
let dir: string;
let server: Server;
let base: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "flow-skills-"));
  const dataDir = join(dir, "data");
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, "settings.json"), JSON.stringify({ productionsFolder: join(dir, "productions") }));
  // A standard Claude skill: only name + description, with a script beside it and a node_modules that must not be copied.
  const claude = join(dir, "claude-skills");
  await mkdir(join(claude, "brand-voice", "scripts"), { recursive: true });
  await mkdir(join(claude, "brand-voice", "node_modules", "junk"), { recursive: true });
  await writeFile(join(claude, "brand-voice", "SKILL.md"), "---\nname: brand-voice\ndescription: How SYRA's brand speaks - warm, short sentences. Use for any script.\nlicense: MIT\n---\n\n# Brand voice\n\nAlways say BRAND-RULE-42.\n");
  await writeFile(join(claude, "brand-voice", "scripts", "check.py"), "print('hi')\n");
  await writeFile(join(claude, "brand-voice", "node_modules", "junk", "x.js"), "");
  await mkdir(join(claude, "not-a-skill"), { recursive: true });
  // Strict YAML refuses an unquoted ": " in a description; Claude accepts it, and so does SYRA.
  await mkdir(join(claude, "colon-skill"), { recursive: true });
  await writeFile(join(claude, "colon-skill", "SKILL.md"), "---\nname: colon-skill\ndescription: Whiteboard videos: a hand draws every element on its word.\n---\nDraw it.\n");

  const skillsDir = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../skills");
  app = new App({ paths: { dataDir, skillsDir, userSkillsDir: join(dir, "added"), claudeSkillsDir: claude, webDist: join(dir, "web"), studioTokenFile: join(dir, "t"), studioExe: join(dir, "x.exe") }, studio: new NoStudio() });
  await app.init();
  server = await startHttp(app, 0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

describe("adding skills", () => {
  it("reads the person's Claude skills in place: off until ticked, never changed, never removable here", async () => {
    const view = await app.skillsView();
    const s = view.skills.find((k) => k.id === "brand-voice")!;
    expect(s).toMatchObject({ source: "claude", title: "Brand voice", use: ["whole"], hasFiles: true, on: false });
    expect(view.skills.some((k) => k.id === "not-a-skill")).toBe(false); // a folder without SKILL.md is skipped quietly
    expect(view.skills.find((k) => k.id === "colon-skill")).toMatchObject({ source: "claude", description: "Whiteboard videos: a hand draws every element on its word." });
    expect(view.problems).toEqual([]);
    expect(app.skills.find("brand-voice")!.body).toContain("BRAND-RULE-42");

    expect((await fetch(`${base}/api/skills/brand-voice/default`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on: true }) })).status).toBe(200);
    expect(app.settings.get().enabledSkills).toContain("brand-voice");
    expect(app.skills.all().find((k) => k.id === "brand-voice")!.on).toBe(true);
    await app.setSkillDefault("brand-voice", false);
    expect(app.skills.all().find((k) => k.id === "brand-voice")!.on).toBe(false);

    expect((await fetch(`${base}/api/skills/brand-voice`, { method: "DELETE" })).status).toBe(400);
    expect(await readFile(join(dir, "claude-skills", "brand-voice", "SKILL.md"), "utf8")).not.toContain("title:");
  });

  it("takes an uploaded .md, a .zip package, and refuses a package that writes outside its folder", async () => {
    const md = await fetch(`${base}/api/skills/upload?use=review`, { method: "POST", headers: { "x-file-name": "caption-rules.md" }, body: "# Captions are short and never cover faces.\n\nKeep each caption under 7 words." });
    expect(md.status).toBe(201);
    const mdId = ((await md.json()) as { id: string }).id;
    expect(app.skills.find(mdId)).toMatchObject({ id: "caption-rules", appliesTo: ["review"] });

    const zip = zipSync({ "pack/kids-tone/SKILL.md": strToU8("---\nname: kids-tone\ndescription: Talking to children aged 6 to 9 in simple words.\n---\nUse short words."), "pack/kids-tone/references/words.md": strToU8("simple words") });
    const z = await fetch(`${base}/api/skills/upload?use=story,scenes`, { method: "POST", headers: { "x-file-name": "kids-tone.skill" }, body: zip });
    expect(z.status).toBe(201);
    expect(app.skills.find("kids-tone")).toMatchObject({ appliesTo: ["analyze_script", "plan_scenes", "build_scene", "assemble"], references: ["references/words.md"] });

    const evil = zipSync({ "SKILL.md": strToU8("---\nname: evil-pack\ndescription: Tries to write a file outside its own folder.\n---\nx"), "../../escaped.txt": strToU8("no") });
    const e = await fetch(`${base}/api/skills/upload`, { method: "POST", headers: { "x-file-name": "evil.zip" }, body: evil });
    expect(e.status).toBe(400);
    expect(app.skills.find("evil-pack")).toBeUndefined();
    await expect(stat(join(dir, "escaped.txt"))).rejects.toThrow();
  });

  it("writes a skill from the app, changes when it is used, and removes only added skills", async () => {
    const r = await fetch(`${base}/api/skills`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from: "write", title: "Egyptian jokes", description: "Light Egyptian humour in hooks, when the topic allows it.", instructions: "Open with one light joke an Egyptian viewer would smile at. JOKE-RULE.", use: ["story"] }) });
    expect(r.status).toBe(201);
    expect(app.skills.find("egyptian-jokes")).toMatchObject({ title: "Egyptian jokes", appliesTo: ["analyze_script", "plan_scenes"] });

    await fetch(`${base}/api/skills/egyptian-jokes/use`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ use: ["review"] }) });
    expect(app.skills.find("egyptian-jokes")!.appliesTo).toEqual(["review"]);

    expect((await fetch(`${base}/api/skills/script-analysis`, { method: "DELETE" })).status).toBe(400);
    expect((await fetch(`${base}/api/skills/egyptian-jokes`, { method: "DELETE" })).status).toBe(200);
    expect(app.skills.find("egyptian-jokes")).toBeUndefined();
  });
});

describe("skills chosen for a production", () => {
  it("the cards and the brief carry exactly the chosen skills, always with the charter", async () => {
    const id = await app.createProduction({ script: "مية جنيه زمان كانت بتجيب حاجات كتير.", aspect: "16:9", referenceAssetIds: [], approvals: "autopilot", skills: ["brand-voice", "script-analysis", "made-up"] });
    const p = app.store.get(id)!;
    expect(p.input.skills).toEqual(["director", "brand-voice", "script-analysis"]);

    const next = await app.tracker.next(id);
    if (next.state !== "task") throw new Error(next.state);
    expect(next.card).toContain("## Skill: Script analysis");
    expect(next.card).toContain("BRAND-RULE-42"); // whole-video skills come with the first task
    expect(next.card).toContain(join(dir, "claude-skills", "brand-voice")); // it has files, so the card says where
    expect(next.card).not.toContain("## Skill: Egyptian Arabic explainers"); // on by default, but not chosen here
    expect(next.brief.skills).toMatchObject({ chosen: ["brand-voice: Brand voice (whole video)", "script-analysis: Script analysis"] });
  });

  it("without a choice a production gets the skills that are on", async () => {
    await app.updateSettings({ disabledSkills: [...app.settings.get().disabledSkills, "explainer-video"] });
    const id = await app.createProduction({ script: "A short test script.", aspect: "9:16", referenceAssetIds: [], approvals: "autopilot" });
    const chosen = app.store.get(id)!.input.skills!;
    expect(chosen).toContain("script-analysis");
    expect(chosen).not.toContain("explainer-video");
    expect(chosen).not.toContain("brand-voice"); // the person's own skills start off: they are picked per production
  });
});
