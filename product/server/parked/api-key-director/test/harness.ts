import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Production } from "@syra-flow/shared";
import { App } from "../../src/app.ts";
import { ToolCenter } from "../../src/capabilities/registry.ts";
import { Secrets } from "../../src/config/secrets.ts";
import type { ModelClient } from "../../src/director/model.ts";
import { FakeStudio, FakeVoice } from "./fakes.ts";

const skillsDir = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../../skills");

export async function makeApp(model: ModelClient, o: { dir?: string; studio?: FakeStudio; voice?: FakeVoice; settings?: Record<string, unknown> } = {}) {
  const dir = o.dir ?? (await mkdtemp(join(tmpdir(), "flow-test-")));
  const studio = o.studio ?? new FakeStudio();
  const voice = o.voice ?? new FakeVoice();
  const dataDir = join(dir, "data");
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, "settings.json"), JSON.stringify({ productionsFolder: join(dir, "productions"), ...o.settings }));
  const paths = { dataDir, skillsDir, webDist: join(dir, "web"), studioTokenFile: join(dir, "token"), studioExe: join(dir, "nope.exe") };
  let app!: App;
  const tools = new ToolCenter([voice], () => app.settings.get());
  app = new App({ paths, secrets: new Secrets(async () => null), model, studio, tools });
  await app.init();
  return { app, dir, studio, voice };
}

/** Waits until the production matches, or fails with its last state. */
export async function until(app: App, id: string, ok: (p: Production) => boolean, ms = 10_000): Promise<Production> {
  const end = Date.now() + ms;
  for (;;) {
    const p = app.store.get(id)!;
    if (ok(p)) return p;
    if (Date.now() > end) throw new Error(`timed out; errors=${JSON.stringify(p.plan?.tasks.flatMap((t) => t.attempts.map((a) => a.error?.message)).filter(Boolean))} status=${p.status} tasks=${p.plan?.tasks.map((t) => `${t.id}:${t.status}`).join(", ")} activity=${p.activity.at(-1)?.text} error=${p.error?.message}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}
