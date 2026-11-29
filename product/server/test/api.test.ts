// The application API over real HTTP: creating a production, the snapshot, the SSE stream with Last-Event-ID replay,
// commands, file serving, and the local-only protections.

import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import { startHttp } from "../src/api/http.ts";
import type { App } from "../src/app.ts";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { App as FlowApp } from "../src/app.ts";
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
let server: Server;
let base: string;

beforeAll(async () => {
  const dir = await mkdtemp(join(tmpdir(), "flow-api-"));
  const dataDir = join(dir, "data");
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, "settings.json"), JSON.stringify({ productionsFolder: join(dir, "productions") }));
  const skillsDir = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../skills");
  app = new FlowApp({ paths: { dataDir, skillsDir, userSkillsDir: join(dir, "added-skills"), claudeSkillsDir: join(dir, "claude-skills"), webDist: join(dir, "web"), studioTokenFile: join(dir, "t"), studioExe: join(dir, "x.exe") }, studio: new NoStudio() });
  await app.init();
  server = await startHttp(app, 0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

function raw(path: string, headers: Record<string, string>, method = "GET"): Promise<{ status: number; body: string }> {
  return new Promise((ok, bad) => {
    const r = request(`${base}${path}`, { method, headers }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => ok({ status: res.statusCode ?? 0, body }));
    });
    r.on("error", bad);
    r.end();
  });
}

/** Reads SSE messages until `count` arrive (or 3 s pass). */
async function sse(path: string, count: number, headers: Record<string, string> = {}): Promise<{ event: string; id?: string; data: any }[]> {
  const ctl = new AbortController();
  const res = await fetch(`${base}${path}`, { headers, signal: ctl.signal });
  const out: { event: string; id?: string; data: any }[] = [];
  const reader = res.body!.getReader();
  let buf = "";
  const timer = setTimeout(() => ctl.abort(), 3000);
  try {
    while (out.length < count) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += new TextDecoder().decode(value);
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const lines = block.split("\n");
        const data = lines.filter((l) => l.startsWith("data: ")).map((l) => l.slice(6)).join("\n");
        if (!data) continue;
        out.push({ event: lines.find((l) => l.startsWith("event: "))?.slice(7) ?? "message", id: lines.find((l) => l.startsWith("id: "))?.slice(4), data: JSON.parse(data) });
      }
    }
  } catch {
    /* aborted by the timer */
  } finally {
    clearTimeout(timer);
    ctl.abort();
  }
  return out;
}

describe("application API", () => {
  let id: string;

  it("prepares a production for Claude and returns its snapshot", async () => {
    const r = await fetch(`${base}/api/productions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ script: "سطر واحد للتجربة", aspect: "9:16" }) });
    expect(r.status).toBe(201);
    id = ((await r.json()) as any).id;
    const p = (await (await fetch(`${base}/api/productions/${id}`)).json()) as any;
    expect(p.input.aspect).toBe("9:16");
    expect(p.plan.tasks[0].id).toBe("t-analyze");
    const list = (await (await fetch(`${base}/api/productions`)).json()) as any;
    expect(list.map((x: { id: string }) => x.id)).toContain(id);
  });

  it("refuses an empty script with a plain reason", async () => {
    const r = await fetch(`${base}/api/productions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ script: "   " }) });
    expect(r.status).toBe(400);
    expect(((await r.json()) as any).error).toBe("Add a script first.");
  });

  it("streams a snapshot first, then only the missed events after Last-Event-ID", async () => {
    const first = await sse(`/api/productions/${id}/events`, 1);
    expect(first[0]!.event).toBe("snapshot");
    const seq = Number(first[0]!.id);
    expect(first[0]!.data.seq).toBe(seq);

    await app.tracker.command(id, { type: "change_instructions", text: "خليه أقصر" });
    const missed = await sse(`/api/productions/${id}/events`, 2, { "Last-Event-ID": String(seq) });
    expect(missed.every((m) => m.event === "message")).toBe(true);
    expect(missed[0]!.data.seq).toBe(seq + 1);
    expect(missed.map((m) => m.data.type)).toContain("instructions.changed");
  });

  it("takes commands", async () => {
    let r = await fetch(`${base}/api/productions/${id}/pause`, { method: "POST" });
    expect(r.status).toBe(200);
    expect(app.store.get(id)!.status).toBe("paused");
    r = await fetch(`${base}/api/productions/${id}/render`, { method: "POST" });
    expect(r.status).toBe(409); // nothing to render yet: a plain reason, not a crash
    expect(((await r.json()) as any).error).toMatch(/no preview/);
    r = await fetch(`${base}/api/productions/${id}/cancel`, { method: "POST" });
    expect(app.store.get(id)!.status).toBe("cancelled");
  });

  it("refuses foreign hosts (DNS rebinding) and foreign origins (other sites)", async () => {
    expect((await raw(`/api/productions`, { Host: "evil.example:4310" })).status).toBe(403);
    expect((await raw(`/api/productions`, { Origin: "https://evil.example" }, "POST")).status).toBe(403);
    expect((await raw(`/api/status`, { Origin: "http://127.0.0.1:5317" })).status).toBe(200);
  });

  it("serves only a production's own assets, by id", async () => {
    expect((await fetch(`${base}/api/productions/${id}/files/..%2F..%2Fsettings.json`)).status).toBe(404);
    expect((await fetch(`${base}/api/productions/nope/files/x`)).status).toBe(404);
  });

  it("accepts image uploads and refuses other types", async () => {
    const ok = await fetch(`${base}/api/uploads`, { method: "POST", headers: { "Content-Type": "image/png", "X-File-Name": "ref.png" }, body: new Uint8Array([137, 80, 78, 71]) });
    expect(ok.status).toBe(200);
    const bad = await fetch(`${base}/api/uploads`, { method: "POST", headers: { "Content-Type": "application/x-msdownload", "X-File-Name": "a.exe" }, body: new Uint8Array([77, 90]) });
    expect(bad.status).toBe(400);
  });

  it("takes a reference image with a very long file name all the way into a production", async () => {
    const long = "ca9_0sQlCnPQMMp2pquMmzoEIOKF22wCGs76gYiN_pjLSuYMGRxFWKDzlthIhXbukLrwa3Zy7gCL.jpg";
    const up = await fetch(`${base}/api/uploads`, { method: "POST", headers: { "Content-Type": "image/jpeg", "X-File-Name": encodeURIComponent(long) }, body: new Uint8Array([255, 216, 255]) });
    expect(up.status).toBe(200);
    const { id } = (await up.json()) as { id: string };
    expect(id.length).toBeLessThanOrEqual(60);
    expect(id).toMatch(/\.jpg$/);
    const r = await fetch(`${base}/api/productions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ script: "A test with a reference image.", referenceAssetIds: [id] }) });
    expect(r.status).toBe(201);
    const p = app.store.get(((await r.json()) as { id: string }).id)!;
    expect(p.assets.some((a) => a.kind === "reference")).toBe(true);
  });

  it("takes the person's own voice-over with the production, and Claude's voice steps use it as it is", async () => {
    // A phone recording (M4A) uploads like any other file.
    const up = await fetch(`${base}/api/uploads`, { method: "POST", headers: { "Content-Type": "audio/x-m4a", "X-File-Name": encodeURIComponent("My voice-over.m4a") }, body: new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]) });
    expect(up.status).toBe(200);
    const { id: voiceUploadId } = (await up.json()) as { id: string };
    const r = await fetch(`${base}/api/productions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ script: "A test read in my own voice.", voice: "own", voiceUploadId }) });
    expect(r.status).toBe(201);
    const p = app.store.get(((await r.json()) as { id: string }).id)!;
    const rec = p.assets.find((a) => a.kind === "voice");
    expect(rec).toMatchObject({ title: "Your recording", source: "You" });
    expect(rec!.file).toMatch(/\.m4a$/);

    // The voice and direction cards point Claude at that file and say not to ask or record another voice.
    const { taskCard, ownRecording } = await import("../src/director/cards.ts");
    expect(ownRecording(p)?.id).toBe(rec!.id);
    const ctx = (kind: "voice" | "creative_direction") => ({ p, t: { id: "t1", kind, title: kind, why: "test", status: "running", deps: [] } as any, inboxDir: "C:/inbox", assetsDir: "C:/assets", voiceRoute: "own" as const });
    const voice = taskCard(ctx("voice"), []);
    expect(voice).toContain(`asset ${rec!.id} "Your recording"`);
    expect(voice).toMatch(/never ask for it, never record another voice/);
    expect(voice).not.toMatch(/drop the voice-over file into the production's inbox/);
    expect(taskCard(ctx("creative_direction"), [])).toMatch(/no voice to choose or audition/);
  });

  it("lets realistic scenes spend Google Flow credits only inside the budget approved up front", async () => {
    const r = await fetch(`${base}/api/productions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ script: "A video with a few real shots.", realScenes: { budget: 30 } }) });
    const id = ((await r.json()) as { id: string }).id;
    expect(app.store.get(id)!.input.realScenes).toEqual({ budget: 30 });
    expect(await app.tracker.bookCredits(id, 12, "scene 2: hands on a keyboard")).toMatch(/18 of 30 left/);
    await expect(app.tracker.bookCredits(id, 20, "scene 4: a busy street")).rejects.toThrow(/18 of the 30 approved are left\. Make this scene as motion graphics/);
    expect(await app.tracker.bookCredits(id, 18, "scene 4: a quieter shot")).toMatch(/0 of 30 left/);
    expect(app.store.get(id)!.flowCredits).toEqual({ spent: 30 });
    // Without the option, nothing can be spent.
    const plain = ((await (await fetch(`${base}/api/productions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ script: "Motion graphics only." }) })).json()) as { id: string }).id;
    await expect(app.tracker.bookCredits(plain, 5, "a clip")).rejects.toThrow(/Realistic scenes aren't on/);
    // The cards carry the budget and the way to pay for a clip.
    const { taskCard } = await import("../src/director/cards.ts");
    const p = app.store.get(id)!;
    const card = (kind: string) => taskCard({ p, t: { id: "t", kind, title: kind, why: "test", status: "running", deps: [] } as any, inboxDir: "C:/in", assetsDir: "C:/a", voiceRoute: "fish" }, []);
    expect(card("plan_scenes")).toMatch(/mark at most 2 scene\(s\).*as "clip"/);
    expect(card("image")).toMatch(/flow_spend\(credits = credit_estimate/);
    expect(card("build_scene")).toMatch(/never the look itself/);
    const off = app.store.get(plain)!;
    expect(taskCard({ p: off, t: { id: "t", kind: "plan_scenes", title: "x", why: "x", status: "running", deps: [] } as any, inboxDir: "", assetsDir: "", voiceRoute: "fish" }, [])).toMatch(/Realistic scenes are off: no clips/);
  });

  it("saves the narration and the final video by themselves into the folder the person chose", async () => {
    const save = await mkdtemp(join(tmpdir(), "flow-save-"));
    const r = await fetch(`${base}/api/productions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ script: "Saved where I want it.", saveFolder: save }) });
    const id = ((await r.json()) as { id: string }).id;
    const src = join(save, "src.wav");
    await writeFile(src, "RIFF-narration");
    await app.tracker.addAsset(id, { path: src, kind: "voice", title: "Narration" });
    await writeFile(join(save, "src.mp4"), "mp4-final");
    await app.tracker.addAsset(id, { path: join(save, "src.mp4"), kind: "video", title: "Final video" });
    await app.tracker.addAsset(id, { path: src, kind: "voice", title: "Jordan: sample" }); // a sample isn't saved
    // The folder is named after the production, cleaned for Windows (no trailing dot).
    const { safeFileName } = await import("../src/courses/assemble.ts");
    const title = safeFileName(app.store.get(id)!.title);
    expect(title).toBe("Saved where I want it");
    const { readdir, readFile } = await import("node:fs/promises");
    expect((await readdir(join(save, title))).sort()).toEqual(["Narration.wav", "Video.mp4"]);
    expect(await readFile(join(save, title, "Video.mp4"), "utf8")).toBe("mp4-final");
  });
});
