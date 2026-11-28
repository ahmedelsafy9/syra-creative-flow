// SYRA's data moved out of AppData (Windows redirects AppData writes from Claude's packaged app into a private copy).
// On first start the old folder's token, settings and added skills are copied over, so Claude's connection keeps working.

import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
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

const skillsDir = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../skills");

describe("moving the data folder", () => {
  it("copies the old token, settings and added skills once, and keeps them on later starts", async () => {
    const dir = await mkdtemp(join(tmpdir(), "flow-migrate-"));
    const old = join(dir, "old");
    await mkdir(join(old, "skills", "my-tone"), { recursive: true });
    await writeFile(join(old, "mcp-token"), "a".repeat(64));
    await writeFile(join(old, "settings.json"), JSON.stringify({ productionsFolder: join(dir, "productions"), enabledSkills: ["my-tone"] }));
    await writeFile(join(old, "skills", "my-tone", "SKILL.md"), "---\nname: my-tone\ndescription: Our warm, short-sentence tone of voice.\n---\nBe warm.\n");
    const dataDir = join(dir, "new");
    const paths = { dataDir, legacyDataDir: old, skillsDir, userSkillsDir: join(dataDir, "skills"), claudeSkillsDir: join(dir, "none"), webDist: join(dir, "web"), studioTokenFile: join(dir, "t"), studioExe: join(dir, "x.exe") };

    const app = new App({ paths, studio: new NoStudio() });
    await app.init();
    expect(app.checkMcpToken(`Bearer ${"a".repeat(64)}`)).toBe(true);
    expect(app.settings.get().enabledSkills).toEqual(["my-tone"]);
    expect(app.skills.find("my-tone")).toMatchObject({ source: "added" });

    // Later changes in the old folder don't matter any more.
    await writeFile(join(old, "mcp-token"), "b".repeat(64));
    const again = new App({ paths, studio: new NoStudio() });
    await again.init();
    expect(await readFile(join(dataDir, "mcp-token"), "utf8")).toBe("a".repeat(64));
  });
});
