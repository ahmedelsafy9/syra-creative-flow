// Bulk production, step 3 (docs/03-bulk-production.md §3.3–3.6): a whole two-lesson course, from the folder to two
// rendered videos, driven the way a Claude worker drives it (flow_work → card → flow_work_submit over real MCP), with a
// stand-in SYRA Studio that also checks the writer never opens two Studio tasks on one project at once.

import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startHttp } from "../src/api/http.ts";
import { App } from "../src/app.ts";
import { StudioClient, type StudioResult, type StudioState } from "../src/studio/client.ts";

const skillsDir = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../skills");
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const ok = (json: unknown, images: StudioResult["images"] = []): StudioResult => ({ json, text: JSON.stringify(json), images });

/** A stand-in SYRA Studio: projects on disk, files written, jobs that finish at once. */
class FakeStudio extends StudioClient {
  readonly calls: { name: string; args: any }[] = [];
  readonly files = new Map<string, string>();
  readonly overlaps: string[] = [];
  private readonly task = new Map<string, string>();
  private jobs = new Map<string, any>();
  constructor(private readonly root: string) {
    super("unused");
  }
  override async connect(): Promise<StudioState> {
    this.state = "connected";
    return this.state;
  }
  override async call(name: string, args: any = {}): Promise<StudioResult> {
    this.calls.push({ name, args });
    const pid = String(args.projectId ?? "");
    await new Promise((r) => setTimeout(r, 2)); // let other work interleave, as real calls would
    switch (name) {
      case "create_project": {
        const dir = join(this.root, args.title);
        await mkdir(join(dir, "renders"), { recursive: true });
        return ok({ projectId: args.title, dir });
      }
      case "list_open_projects":
        return ok({ projects: [] });
      case "begin_task":
        if (this.task.get(pid)) this.overlaps.push(`${this.task.get(pid)} + ${args.label}`);
        this.task.set(pid, args.label);
        return ok({});
      case "end_task":
        this.task.delete(pid);
        return ok({});
      case "import_media":
        return ok({ imported: args.paths.map((p: string) => ({ path: `media/${basename(p)}` })) });
      case "get_style":
        return ok({ id: args.id, design: "# Calm Serif\nWarm paper ground, ink line drawings, slow eases." });
      case "add_font":
        // As SYRA Studio does: the font's @font-face rules go into the project's index.html.
        await writeFile(join(this.root, pid, "index.html"), `<style data-syra-fonts="">@font-face { font-family: "${args.family}"; src: url("fonts/readex.woff2") format("woff2"); }</style>`);
        return ok({ added: args.family });
      case "write_file": {
        if (String(args.content).includes("BREAKME")) return ok({ lint: { errors: 1, findings: [{ severity: "error", message: "Something is broken", fixHint: "Fix it" }] } });
        this.files.set(args.path, args.content);
        return ok({ lint: { errors: 0, findings: [] }, checks: { errors: 0, problems: [] } });
      }
      case "render_frame":
      case "contact_sheet":
        return ok({}, [{ data: PIXEL, mimeType: "image/png" }]);
      case "transcribe":
        this.jobs.set("t1", { status: "complete" });
        return ok({ job: "t1" });
      case "get_transcript": {
        const words = "Welcome to this lesson about speaking with confidence in any room you enter today".split(" ");
        return ok({ words: words.map((text, i) => ({ text, start: i * 0.7, end: i * 0.7 + 0.6 })) });
      }
      case "render": {
        const page = this.files.get(args.composition) ?? "";
        const total = page.match(/id="stage"[^>]*data-duration="([\d.]+)"/)?.[1] ?? "0";
        const file = `renders/${args.composition}.mp4`;
        await writeFile(join(this.root, pid, file), total);
        const id = `r-${args.composition}`;
        this.jobs.set(id, { status: "complete", file: { path: file } });
        return ok({ status: "started", job: id });
      }
      case "job_status":
        return ok(this.jobs.get(args.id) ?? { status: "failed", error: "unknown" });
      default:
        return ok({});
    }
  }
}

let app: App;
let server: Server;
let client: Client;
let studio: FakeStudio;
let dir: string;

async function tool(name: string, args: Record<string, unknown>): Promise<{ text: string; images: number; isError: boolean }> {
  const r = (await client.callTool({ name, arguments: args })) as { content: { type: string; text?: string }[]; isError?: boolean };
  return { text: r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n"), images: r.content.filter((c) => c.type === "image").length, isError: !!r.isError };
}

const SCRIPT = "Welcome to this lesson about speaking with confidence. In any room you enter today, stand still and breathe.";
const scene = (id: string, extra = "") => `<template id="${id}-template">\n<div data-composition-id="${id}" data-width="1920" data-height="1080" data-duration="5" style="position: relative; width: 1920px; height: 1080px; overflow: hidden;">${extra}<div id="${id}-t">Hello</div><script>window.__timelines = window.__timelines || {}; const tl = gsap.timeline({ paused: true }); window.__timelines["${id}"] = tl;</script></div>\n</template>`;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "flow-bulk-"));
  const dataDir = join(dir, "data");
  await mkdir(dataDir, { recursive: true });
  await mkdir(join(dir, "projects"), { recursive: true });
  const folder = join(dir, "in", "Speaking");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "Lesson 1 - Stand still.txt"), SCRIPT);
  await writeFile(join(folder, "Lesson 2 - Breathe.txt"), SCRIPT);
  await writeFile(
    join(dataDir, "settings.json"),
    JSON.stringify({ productionsFolder: join(dir, "productions"), coursesFolder: join(dir, "courses"), port: 0, voices: [{ id: "fatima", name: "Fatima", fishVoiceId: "0123456789abcdef0123456789abcdef", note: "warm" }] }),
  );
  studio = new FakeStudio(join(dir, "projects"));
  app = new App({
    paths: { dataDir, skillsDir, userSkillsDir: join(dir, "added"), claudeSkillsDir: join(dir, "claude"), webDist: join(dir, "web"), studioTokenFile: join(dir, "t"), studioExe: join(dir, "x.exe") },
    studio,
    engine: {
      joinVoice: async (_parts, out) => (await writeFile(out, "wav"), 10),
      probe: async (file) => Number(await readFile(file, "utf8")),
      download: async (_url, stem) => (await writeFile(`${stem}.mp3`, "mp3"), ".mp3"),
      logoFile: join(dir, "logo.png"),
    },
  });
  await app.init();
  server = await startHttp(app, 0);
  const token = app.connectCommand().match(/Bearer ([a-f0-9]+)/)![1]!;
  client = new Client({ name: "test-worker", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const [scan] = await app.scanCourses({ folders: [folder] });
  await app.createBatch({ courses: [{ folder, title: "Speaking", lessonFiles: scan!.lessons.map((l) => l.file) }], picks: { lookId: "calm-serif", lookName: "Calm Serif", voiceId: "fatima", theme: { primary: "#F0468E", secondary: "#5CC8C2" } } });
  await app.engine.start();
});

afterAll(async () => {
  app.engine.stop();
  await client.close();
  server.close();
});

describe("a whole course, the way a worker makes it", () => {
  it("runs from the folder to two rendered lessons", async () => {
    const seen: string[] = [];
    let reviews = 0;
    let card = (await tool("flow_work", { worker: "w1" })).text;
    for (let i = 0; i < 80 && !/No course is running/.test(card); i++) {
      const taskId = card.match(/taskId: (\S+)/)?.[1];
      const lease = card.match(/lease: (\S+)/)?.[1];
      if (!taskId || !lease) {
        card = (await tool("flow_work", { worker: "w1" })).text;
        continue;
      }
      const kind = taskId.split(":")[1]!;
      seen.push(kind);
      let output: Record<string, unknown>;
      if (kind === "plan") {
        output = { arc: "From a shaky start to a calm, clear speaker in two short lessons.", devices: [1, 2, 3].map((n) => ({ name: `Device ${n}`, principle: "Show it the same way", example: "A term lands big" })), lessons: [1, 2].map((n) => ({ n, point: `Point ${n}`, moments: ["stand still"], reserved: [`idea ${n}`] })) };
      } else if (kind === "frame") {
        expect(card).toMatch(/Calm Serif/); // the look's DESIGN.md came with the card
        const frame = { introSec: 4, outroSec: 4, background: scene("frame-background"), intro: scene("frame-intro", "{{lesson_title}} · {{lesson_label}}"), outro: scene("frame-outro", "{{next_label}}: {{next_title}}"), overlay: scene("frame-overlay"), styleMd: "x".repeat(220) };
        // A try that Studio refuses comes back with Studio's reason, and nothing is handed in.
        const broken = await tool("flow_work_try", { taskId, lease, output: { ...frame, intro: frame.intro + "BREAKME" } });
        expect(broken.isError).toBe(true);
        expect(broken.text).toMatch(/Something is broken \(fix: Fix it\)/);
        const tried = await tool("flow_work_try", { taskId, lease, output: frame });
        expect(tried.images).toBe(1);
        expect((await tool("flow_work_add_font", { taskId, lease, family: "Readex Pro" })).isError).toBe(false);
        output = frame;
      } else if (/-voice$/.test(kind)) {
        expect(card).toMatch(/0123456789abcdef0123456789abcdef/);
        const short = await tool("flow_work_submit", { taskId, lease, worker: "w1", output: { parts: [{ url: "https://fish.example/a.mp3", text: "Welcome" }] } });
        expect(short.text).toMatch(/cover only/);
        output = { parts: [{ url: "https://fish.example/a.mp3", text: SCRIPT.slice(0, 60) }, { url: "https://fish.example/b.mp3", text: SCRIPT.slice(60) }] };
      } else if (/-scenes$/.test(kind)) {
        expect(card).toMatch(/0@0\.00 Welcome/);
        // A recap placed after the narration (found in the live run) is refused, not squeezed to nothing.
        const late = await tool("flow_work_submit", { taskId, lease, worker: "w1", output: { scenes: [{ n: 1, start: 0, end: 9.6, says: "all", idea: "Everything", onScreen: [] }, { n: 2, start: 9.65, end: 12, says: "recap", idea: "Recap", onScreen: [] }] } });
        expect(late.text).toMatch(/scene 2 starts at 9\.65 s, but the narration ends/);
        output = { scenes: [{ n: 1, start: 0.1, end: 5, says: "Welcome…", idea: "A calm room", onScreen: ["Confidence"] }, { n: 2, start: 5, end: 9.6, says: "stand still", idea: "Feet planted", onScreen: ["Stand still"] }] };
      } else if (/-s\d\d$/.test(kind)) {
        const id = card.match(/data-composition-id="(L\d\d-s\d\d)"/)![1]!;
        expect((await tool("flow_work_try", { taskId, lease, output: { html: scene(id) } })).images).toBe(1);
        output = { html: scene(id) };
      } else if (/-review$/.test(kind)) {
        reviews++;
        // The first review of lesson 1 sends scene 1 back once; every other review passes.
        output = kind === "L01-review" && reviews === 1 ? { passed: false, redo: [{ scene: 1, why: "Make the title bigger" }] } : { passed: true, redo: [] };
      } else throw new Error(`Unexpected card ${kind}`);
      const r = await tool("flow_work_submit", { taskId, lease, worker: "w1", output });
      expect(r.isError, r.text).toBe(false);
      card = r.text.split("\n---\n")[1] ?? (await tool("flow_work", { worker: "w1" })).text;
    }

    const course = app.courses.all()[0]!;
    expect(course.status).toBe("done");
    expect(course.lessons.map((l) => l.state)).toEqual(["done", "done"]);
    for (const l of course.lessons) expect(existsSync(l.videoFile!)).toBe(true);
    expect(course.lessons[0]!.videoFile).toMatch(/output[\\/]L01 Stand still\.mp4$/);
    expect(course.tasks!.every((t) => t.status === "done")).toBe(true);
    // The order a worker gets: the plan and frame first, voices before scenes, lesson 1 before lesson 2.
    expect(seen[0]).toBe("plan");
    expect(seen.indexOf("frame")).toBeLessThan(seen.indexOf("L01-scenes"));
    expect(seen.indexOf("L01-render")).toBe(-1); // the server's own work never reaches a worker
    expect(seen.indexOf("L01-voice")).toBeLessThan(seen.indexOf("L01-scenes"));
    // The review sent scene 1 back once, and the lesson was checked again.
    expect(seen.filter((k) => k === "L01-s01")).toHaveLength(2);
    expect(course.lessons[0]!.reviewRounds).toBe(1);
    // One Studio project for the course, never two Studio tasks on it at once.
    expect(studio.calls.filter((c) => c.name === "create_project")).toHaveLength(1);
    expect(studio.overlaps).toEqual([]);
    // Each lesson rendered alone as its own page, with the narration after the intro.
    expect(studio.calls.filter((c) => c.name === "render").map((c) => c.args.composition)).toEqual(["lesson-01.html", "lesson-02.html"]);
    const page = studio.files.get("lesson-02.html")!;
    expect(page).toMatch(/id="L02-voice" src="media\/L02-voice\.wav" data-start="4"/);
    expect(page).toMatch(/data-composition-src="compositions\/L02-s02\.html"/);
    expect(page).toMatch(/data-track-index="20"/); // lesson 2 has its own tracks
    expect(studio.files.get("compositions/L02-intro.html")).toMatch(/Breathe · Lesson 2 of 2/);
    // The course font's @font-face rules were put into every scene, pointing at the project's fonts folder.
    expect(studio.files.get("compositions/L02-s01.html")).toMatch(/@font-face \{ font-family: "Readex Pro"; src: url\("\.\.\/fonts\/readex\.woff2"\)/);
    expect(studio.files.get("compositions/L02-outro.html")).toMatch(/Course complete: Speaking/);
  }, 120_000);

  it("refuses a lease that isn't the worker's", async () => {
    const r = await tool("flow_work_submit", { taskId: `${app.courses.all()[0]!.id}:plan`, lease: "nope1234", worker: "w1", output: {} });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/already done/);
  });
});
