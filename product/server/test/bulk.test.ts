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
  /** The projects open in a window (projectId → folder). */
  readonly open = new Map<string, string>();
  constructor(private readonly root: string) {
    super("unused");
  }
  /** SYRA Studio closed and opened again: no project windows. */
  restart(): void {
    this.open.clear();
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
        this.open.set(args.title, dir);
        return ok({ projectId: args.title, dir });
      }
      case "list_open_projects":
        return ok({ projects: [...this.open].map(([projectId, dir]) => ({ projectId, dir })) });
      case "open_project":
        this.open.set(basename(args.path), args.path);
        return ok({ projectId: basename(args.path), dir: args.path });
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
    JSON.stringify({ productionsFolder: join(dir, "productions"), coursesFolder: join(dir, "courses"), port: 0 }),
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
  await app.createBatch({ courses: [{ folder, title: "Speaking", lessonFiles: scan!.lessons.map((l) => l.file) }], picks: { lookId: "calm-serif", lookName: "Calm Serif", voice: "fish", aspect: "16:9", theme: { primary: "#F0468E", secondary: "#5CC8C2" }, saveFolder: join(dir, "Team share"), realScenes: { budget: 30 } } });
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
    const cards = new Map<string, string[]>();
    let reviews = 0;
    let checks = 0;
    // The team in the app: listens to each narration before anything of the lesson goes into SYRA Studio. Lesson 2's
    // first narration is sent back once with a note; everything else sounds good.
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const heard: string[] = [];
    let answering = false;
    const post = (path: string, b: unknown) => fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
    const looked: string[] = [];
    // One answer at a time: the team marks itself busy before anything it awaits, so two ticks never overlap (on a
    // slower machine a tick can outlast the 20 ms between them: GitHub's build, 2026-12-01).
    const team = setInterval(async () => {
      if (answering || !app.courses.all()[0]) return;
      answering = true;
      try {
        await answerOnce();
      } finally {
        answering = false;
      }
    }, 20);
    const answerOnce = async () => {
      // The master session's checkpoints, on the course page: the frame is sent back once with a note, then approved;
      // the sample is played and approved.
      const cps = (((await (await fetch(`${base}/api/courses`)).json()) as any).courses[0].checkpoints ?? []) as any[];
      const c = app.courses.all()[0]!;
      const frame = cps.find((x) => x.kind === "frame" && x.state === "ready");
      const sample = cps.find((x) => x.kind === "sample" && x.state === "ready");
      if (frame || sample) {
        // The frame and the sample are made without stopping and come to the team together (owner, 2026-12-02).
        expect(frame && sample).toBeTruthy();
        expect(frame.stills).toBe(2);
        const still = await fetch(`${base}/api/courses/${c.id}/frame/1`);
        expect(still.headers.get("content-type")).toBe("image/png");
        await still.arrayBuffer();
        expect(sample.video).toBe(true);
        const v = await fetch(`${base}/api/courses/${c.id}/sample`);
        expect(v.headers.get("content-type")).toBe("video/mp4");
        await v.arrayBuffer();
        // Nothing of any lesson was designed before the team's yes.
        expect(c.tasks!.some((t) => t.kind === "lesson_scenes" && t.status !== "waiting")).toBe(false);
        if (!looked.includes("preview")) {
          // Notes go to the frame, which remakes the sample too.
          looked.push("preview");
          expect((await post(`/api/courses/${c.id}/checkpoint/course`, { redo: "Make the logo corner quieter" })).status).toBe(200);
        } else {
          looked.push("preview-ok");
          expect((await post(`/api/courses/${c.id}/checkpoint/course`, { ok: true })).status).toBe(200);
        }
        return;
      }
      const ready = c.lessons.filter((l) => l.state === "listen");
      if (!ready.length) return;
      {
        for (const l of ready) {
          // Nothing of the lesson is in SYRA Studio yet.
          expect(studio.calls.some((x) => x.name === "import_media" && String(x.args.paths?.[0]).includes(`${l.code}-voice`))).toBe(false);
          const audio = await fetch(`${base}/api/courses/${c.id}/voice/${l.n}`);
          expect(audio.headers.get("content-type")).toBe("audio/wav");
          await audio.arrayBuffer();
          heard.push(l.code);
        }
        const redo = !heard.includes("L02-redo") && ready.find((l) => l.n === 2);
        if (redo) {
          heard.push("L02-redo");
          const r = await fetch(`${base}/api/courses/${c.id}/voice/2`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ redo: "Slower, and warmer on the last line" }) });
          expect(r.status).toBe(200);
          expect(app.courses.all()[0]!.lessons[1]!.voiceRedo).toBe("Slower, and warmer on the last line");
        }
        // "Sounds good" for exactly the voices it listened to: another can arrive meanwhile, and it is heard next round.
        for (const l of ready) {
          if (redo && l.n === 2) continue;
          const r = await fetch(`${base}/api/courses/${c.id}/voice/${l.n}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ok: true }) });
          expect(await r.json()).toEqual({ approved: 1 });
        }
      }
    };
    // The course's sessions, the way the app runs them: the master and one per lesson, each taking only its own work.
    const courseId = app.courses.all()[0]!.id;
    const sessions = [`${courseId}.master`, `${courseId}.L01`, `${courseId}.L02`];
    const ran: string[] = [];
    for (let round = 0; round < 600 && app.courses.all()[0]!.status !== "done"; round++) {
      const ready = new Set(app.engine.demand().ready.map((r) => r.name));
      const worker = sessions.find((n) => ready.has(n));
      if (!worker) {
        await new Promise((r) => setTimeout(r, 15));
        continue;
      }
      ran.push(worker);
      let card = (await tool("flow_work", { worker })).text;
      for (let i = 0; i < 60; i++) {
      const taskId = card.match(/taskId: (\S+)/)?.[1];
      const lease = card.match(/lease: (\S+)/)?.[1];
      if (!taskId || !lease) break;
      const kind = taskId.split(":")[1]!;
      seen.push(kind);
      cards.set(kind, [...(cards.get(kind) ?? []), card]);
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
        expect(tried.images).toBe(2); // lesson 1's intro and outro
        expect((await tool("flow_work_add_font", { taskId, lease, family: "Readex Pro" })).isError).toBe(false);
        output = frame;
      } else if (kind === "voice") {
        // The course's one narrator, chosen once from the team's voice choice (Fish Audio here).
        expect(card).toMatch(/The team chose Fish Audio/);
        const wrong = await tool("flow_work_submit", { taskId, lease, worker, output: { provider: "ai-studio", voice: "Kore", name: "Kore", style: "calm" } });
        expect(wrong.text).toMatch(/The team chose Fish Audio/);
        output = { provider: "fish", voice: "0123456789ABCDEF0123456789abcdef", name: "Jordan", style: "calm, measured" };
      } else if (/-voice$/.test(kind)) {
        expect(card).toMatch(/0123456789abcdef0123456789abcdef/);
        const short = await tool("flow_work_submit", { taskId, lease, worker, output: { parts: [{ url: "https://fish.example/a.mp3", text: "Welcome" }] } });
        expect(short.text).toMatch(/cover only/);
        output = { parts: [{ url: "https://fish.example/a.mp3", text: SCRIPT.slice(0, 60) }, { url: "https://fish.example/b.mp3", text: SCRIPT.slice(60) }] };
      } else if (/-scenes$/.test(kind)) {
        expect(card).toMatch(/0@0\.00 Welcome/);
        // A recap placed after the narration (found in the live run) is refused, not squeezed to nothing.
        const late = await tool("flow_work_submit", { taskId, lease, worker, output: { scenes: [{ n: 1, start: 0, end: 9.6, says: "all", idea: "Everything", onScreen: [] }, { n: 2, start: 9.65, end: 12, says: "recap", idea: "Recap", onScreen: [] }] } });
        expect(late.text).toMatch(/scene 2 starts at 9\.65 s, but the narration ends/);
        const plan = (clips: number) => ({ scenes: [{ n: 1, start: 0.1, end: 5, says: "Welcome…", idea: "A calm room", onScreen: ["Confidence"], ...(clips > 0 ? { clip: "A wide shot of an empty meeting room at dawn, slow push in" } : {}) }, { n: 2, start: 5, end: 9.6, says: "stand still", idea: "Feet planted", onScreen: ["Stand still"], ...(clips > 1 ? { clip: "Close-up of shoes on a wooden stage" } : {}) }] });
        if (kind === "L01-scenes") {
          // Realistic scenes are on (30 credits ≈ 2 clips, shared by 2 lessons): this lesson's share is one.
          expect(card).toMatch(/Realistic scenes are on for this course.*up to 1 scene/);
          const greedy = await tool("flow_work_submit", { taskId, lease, worker, output: plan(2) });
          expect(greedy.text).toMatch(/Mark at most 1 scene/);
        }
        output = plan(kind === "L01-scenes" ? 1 : 0);
      } else if (/-c\d\d$/.test(kind)) {
        // The realistic clip: priced, booked inside the course's budget, made, handed in.
        expect(card).toMatch(/A wide shot of an empty meeting room/);
        expect(card).toMatch(/flow_work_spend\(credits = credit_estimate/);
        expect((await tool("flow_work_spend", { taskId, lease, worker, credits: 31, what: "L01 scene 1: too dear" })).text).toMatch(/Not booked: that needs 31 credits and 30 of the course's 30 are left/);
        expect((await tool("flow_work_spend", { taskId, lease, worker, credits: 12, what: "L01 scene 1: empty room" })).text).toMatch(/Booked 12 credits.*18 of 30 left/);
        const clip = join(dir, "clips", "flow_room.mp4");
        await mkdir(join(dir, "clips"), { recursive: true });
        await writeFile(clip, Buffer.alloc(4096, 1));
        output = { path: clip };
      } else if (/-s\d\d$/.test(kind)) {
        if (kind === "L01-s01") expect(card).toMatch(/Realistic clip: this scene is built around footage.*src="\.\.\/media\/flow_room\.mp4"/);
        const id = card.match(/data-composition-id="(L\d\d-s\d\d)"/)![1]!;
        expect((await tool("flow_work_try", { taskId, lease, output: { html: scene(id) } })).images).toBe(1);
        output = { html: scene(id) };
      } else if (/-review$/.test(kind)) {
        reviews++;
        // The first review of lesson 1 sends scene 1 back once; every other review passes.
        output = kind === "L01-review" && reviews === 1 ? { passed: false, redo: [{ scene: 1, why: "Make the title bigger" }] } : { passed: true, redo: [] };
      } else if (kind === "sample") {
        // The master's 3-second sample: a real moment of lesson 1, inside its narration (10 s here).
        expect(worker).toBe(`${courseId}.master`);
        expect(card).toMatch(/0@0\.00 Welcome/);
        const late = await tool("flow_work_submit", { taskId, lease, worker, output: { start: 8, html: scene("sample-scene") } });
        expect(late.text).toMatch(/must start by 7\.00 s/);
        const wrongId = await tool("flow_work_submit", { taskId, lease, worker, output: { start: 2.1, html: scene("L01-s01") } });
        expect(wrongId.text).toMatch(/must be the composition "sample-scene"/);
        expect((await tool("flow_work_try", { taskId, lease, output: { start: 2.1, html: scene("sample-scene") } })).images).toBe(1);
        output = { start: 2.1, html: scene("sample-scene") };
      } else if (kind === "check") {
        // The master's final check: one contact sheet per lesson; one round of fixes for lesson 2.
        expect(worker).toBe(`${courseId}.master`);
        checks++;
        output = checks === 1 ? { passed: false, fixes: [{ lesson: 2, scenes: [{ scene: 2, why: "Use the course's step device, as lesson 1 does" }] }] } : { passed: true, fixes: [] };
      } else throw new Error(`Unexpected card ${kind}`);
      // Every card goes to its own session: the master's to the master, a lesson's to that lesson's session.
      expect(worker).toBe(/^L(\d\d)-/.test(kind) ? `${courseId}.${kind.slice(0, 3)}` : `${courseId}.master`);
      const r = await tool("flow_work_submit", { taskId, lease, worker, output });
      expect(r.isError, r.text).toBe(false);
      card = r.text.split("\n---\n")[1] ?? "";
      }
    }
    clearInterval(team);

    const course = app.courses.all()[0]!;
    // Both narrations were listened to, lesson 2's twice: its second recording came with the team's note.
    expect(heard.filter((h) => h === "L01")).toHaveLength(1);
    expect(heard.filter((h) => h === "L02")).toHaveLength(2);
    expect(cards.get("L02-voice")).toHaveLength(2);
    expect(cards.get("L02-voice")![1]).toMatch(/asked for it again: "Slower, and warmer on the last line"/);
    expect(course.lessons[1]!.voiceRedo).toBeUndefined();
    // The realistic scene: its clip was made first, booked inside the budget, and brought into the course's project.
    expect(seen.indexOf("L01-c01")).toBeLessThan(seen.indexOf("L01-s01"));
    expect(course.flowCredits).toEqual({ spent: 12 });
    expect(course.lessons[0]!.scenes![0]).toMatchObject({ clip: expect.stringMatching(/empty meeting room/), clipMedia: "media/flow_room.mp4" });
    expect(studio.calls.some((x) => x.name === "import_media" && String(x.args.paths?.[0]).endsWith("flow_room.mp4"))).toBe(true);
    expect(course.status).toBe("done");
    expect(course.lessons.map((l) => l.state)).toEqual(["done", "done"]);
    for (const l of course.lessons) expect(existsSync(l.videoFile!)).toBe(true);
    // Every narration and video was also saved by itself into the folder the team chose, under the course's name.
    for (const f of ["Voices/L01 Stand still.wav", "Voices/L02 Breathe.wav", "L01 Stand still.mp4", "L02 Breathe.mp4"]) expect(existsSync(join(dir, "Team share", "Speaking", f)), f).toBe(true);
    expect(course.lessons[0]!.videoFile).toMatch(/output[\\/]L01 Stand still\.mp4$/);
    expect(course.tasks!.every((t) => t.status === "done")).toBe(true);
    // The order a worker gets: the plan and frame first, voices before scenes, lesson 1 before lesson 2.
    expect(seen[0]).toBe("plan");
    expect(seen.indexOf("frame")).toBeLessThan(seen.indexOf("L01-scenes"));
    expect(seen.indexOf("L01-render")).toBe(-1); // the server's own work never reaches a worker
    expect(seen.indexOf("L01-voice")).toBeLessThan(seen.indexOf("L01-scenes"));
    // The review sent scene 1 back once, and the lesson was checked again.
    expect(seen.filter((k) => k === "L01-s01")).toHaveLength(2);
    // ...and lesson 1 was checked a second time, and rendered only after the redone scene was written.
    expect(seen.filter((k) => k === "L01-review")).toHaveLength(2);
    const lastS01 = studio.calls.findLastIndex((x) => x.name === "write_file" && x.args.path === "compositions/L01-s01.html");
    const render1 = studio.calls.findIndex((x) => x.name === "render" && x.args.composition === "lesson-01.html");
    expect(render1).toBeGreaterThan(lastS01);
    expect(course.lessons[0]!.reviewRounds).toBe(1);
    // One Studio project for the course, never two Studio tasks on it at once.
    expect(studio.calls.filter((c) => c.name === "create_project")).toHaveLength(1);
    expect(studio.overlaps).toEqual([]);
    // Each lesson rendered alone as its own page, with the narration after the intro.
    // (Either may render first: lesson 1 is checked twice, so lesson 2 can be ready before it.)
    // The sample rendered first, and again after the team's notes remade the frame and the sample; lesson 2 rendered
    // again after the master's final check sent it a fix.
    const renders = studio.calls.filter((c) => c.name === "render").map((c) => c.args.composition);
    expect(renders.slice(0, 2)).toEqual(["sample.html", "sample.html"]);
    expect(renders.slice(2).sort()).toEqual(["lesson-01.html", "lesson-02.html", "lesson-02.html"]);
    const page = studio.files.get("lesson-02.html")!;
    expect(page).toMatch(/id="L02-voice" src="media\/L02-voice\.wav" data-start="4"/);
    expect(page).toMatch(/data-composition-src="compositions\/L02-s02\.html"/);
    expect(page).toMatch(/data-track-index="20"/); // lesson 2 has its own tracks
    expect(studio.files.get("compositions/L02-intro.html")).toMatch(/Breathe · Lesson 2 of 2/);
    // The course font's @font-face rules were put into every scene, pointing at the project's fonts folder.
    expect(studio.files.get("compositions/L02-s01.html")).toMatch(/@font-face \{ font-family: "Readex Pro"; src: url\("\.\.\/fonts\/readex\.woff2"\)/);
    expect(studio.files.get("compositions/L02-outro.html")).toMatch(/Course complete: Speaking/);

    // The master session's preview: the frame and sample went back once with the team's note (both were made again),
    // then both were approved together.
    expect(looked).toEqual(["preview", "preview-ok"]);
    expect(cards.get("frame")).toHaveLength(2);
    expect(cards.get("frame")![1]).toMatch(/asked: "Make the logo corner quieter"/);
    expect(cards.get("sample")).toHaveLength(2);
    expect(course.frame!.stills).toHaveLength(2);
    // The sample: lesson 1's narration from 2.1 s, between the course background and the logo overlay.
    expect(course.sample).toMatchObject({ lesson: 1, start: 2.1, duration: 3, page: "sample.html" });
    expect(studio.files.get("sample.html")).toMatch(/id="sample-voice" src="media\/L01-voice\.wav" data-start="0" data-duration="3" data-media-start="2\.1"/);
    expect(seen.indexOf("sample")).toBeLessThan(seen.indexOf("L01-scenes"));
    expect(seen.indexOf("sample")).toBeLessThan(seen.indexOf("L02-scenes"));
    // The final check came last, once; its fix rebuilt lesson 2's scene 2 and lesson 2 was checked and rendered again.
    expect(seen.filter((k) => k === "check")).toHaveLength(1);
    expect(seen.filter((k) => k === "L02-s02")).toHaveLength(2);
    expect(cards.get("L02-s02")![1]).toMatch(/master session compared every lesson and asked: Use the course's step device/);
    expect(course.checkRounds).toBe(1);
    // The scene cards after the first in a session's conversation don't repeat the skills.
    expect(cards.get("L02-s02")![0]).toMatch(/Skills: the same as on your first card of this kind/);
    // Only the course's own sessions worked: a master and one per lesson.
    expect(new Set(ran)).toEqual(new Set(sessions));
  }, 120_000);

  it("tells the course page who works on it and what happened, in plain words", async () => {
    const course = app.courses.all()[0]!;
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const r = await fetch(`${base}/api/courses/${course.id}/activity`);
    const a = (await r.json()) as any;
    expect(a.working).toEqual([]); // the course is done: nobody holds a task
    const lines: string[] = a.activity.map((x: any) => x.text);
    expect(lines.some((t) => /^You asked for L02's voice again: “Slower, and warmer on the last line”$/.test(t))).toBe(true);
    expect(lines.some((t) => /^You approved the voice of L0[12]/.test(t))).toBe(true);
    expect(lines.some((t) => /^Done: L02: render the video$/.test(t))).toBe(true);
    expect(lines.some((t) => /^The master session started: Check the whole course$/.test(t))).toBe(true);
    expect(lines.some((t) => /^L02's session started: L02: plan the scenes$/.test(t))).toBe(true);
    expect(lines.some((t) => /^You sent the course frame back: “Make the logo corner quieter”$/.test(t))).toBe(true);
    expect(lines.some((t) => /^You approved the sample: the lessons are designed now\.$/.test(t))).toBe(true);
    // Newest first.
    expect(Date.parse(a.activity[0].at)).toBeGreaterThanOrEqual(Date.parse(a.activity.at(-1).at));
    expect((await fetch(`${base}/api/courses/nope/activity`)).status).toBe(404);
  });

  it("opens the course's project again when SYRA Studio restarted without it", async () => {
    const course = app.courses.all()[0]!;
    const pid = course.studio!.projectId!;
    // The whole course ran with its project open: it was never opened a second time.
    expect(studio.calls.filter((c) => c.name === "open_project")).toHaveLength(0);
    studio.restart();
    await app.writer.read(pid, "render_frame", { time: 1, composition: "lesson-01.html" });
    await app.writer.edit(pid, "A change", (s) => s.call("write_file", { path: "x.html", content: "x" }));
    expect(studio.calls.filter((c) => c.name === "open_project").map((c) => c.args.path)).toEqual([course.studio!.dir]);
    expect(studio.open.has(pid)).toBe(true);
  });

  it("refuses a lease that isn't the worker's", async () => {
    const r = await tool("flow_work_submit", { taskId: `${app.courses.all()[0]!.id}:plan`, lease: "nope1234", worker: "w1", output: {} });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/already done/);
  });
});
