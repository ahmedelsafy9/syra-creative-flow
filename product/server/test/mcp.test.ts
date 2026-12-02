// A whole production driven the way Claude drives it: a real MCP client over HTTP with the connection token, against
// the real Flow Server, with a stand-in SYRA Studio. From the script to "completed", through every kind of task.

import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startHttp } from "../src/api/http.ts";
import { App } from "../src/app.ts";
import { StudioClient, type StudioResult, type StudioState } from "../src/studio/client.ts";
import { toneWav } from "./helpers/wav.ts";

const skillsDir = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../skills");
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

class FakeStudio extends StudioClient {
  constructor(private readonly styleDir: string) {
    super("unused");
  }
  override async connect(): Promise<StudioState> {
    this.state = "connected";
    this.info = { version: "test", contractVersion: "0", tools: [] };
    return this.state;
  }
  /** Renders started, and how many to fail first (the app's own render and its Try again). */
  renders = 0;
  failRenders = 0;
  override async call(name: string): Promise<StudioResult> {
    if (name === "render") return (this.renders++, { json: { status: "started", job: `r${this.renders}`, output: "renders/final.mp4" }, text: "", images: [] });
    if (name === "job_status") {
      const failed = this.failRenders > 0 && this.renders <= this.failRenders;
      return { json: failed ? { status: "failed", error: "out of memory" } : { status: "complete", fraction: 1, file: { path: "renders/final.mp4" } }, text: "", images: [] };
    }
    if (name === "get_style") return { json: { name: "Calm Serif", samplePath: join(this.styleDir, "sample.mp4") }, text: "", images: [] };
    if (name === "render_frame") return { json: { time: 1 }, text: "", images: [{ data: PIXEL, mimeType: "image/png" }] };
    if (name === "list_styles") return { json: { styles: [{ id: "calm-serif", name: "Calm Serif" }] }, text: "", images: [] };
    return { json: {}, text: "{}", images: [] };
  }
}

let app: App;
let studio: FakeStudio;
let server: Server;
let client: Client;
let dir: string;
let base: string;

async function call(name: string, args: Record<string, unknown>): Promise<any> {
  const r = (await client.callTool({ name, arguments: args })) as { content: { type: string; text?: string }[]; isError?: boolean };
  const text = r.content.find((c) => c.type === "text")?.text ?? "";
  if (r.isError) throw new Error(text);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "flow-mcp-"));
  const dataDir = join(dir, "data");
  const styleDir = join(dir, "style");
  await mkdir(dataDir, { recursive: true });
  await mkdir(styleDir, { recursive: true });
  await writeFile(join(styleDir, "thumbnail.jpg"), Buffer.from(PIXEL, "base64"));
  await writeFile(join(dataDir, "settings.json"), JSON.stringify({ productionsFolder: join(dir, "productions"), port: 0 }));
  app = new App({ paths: { dataDir, skillsDir, userSkillsDir: join(dir, "added-skills"), claudeSkillsDir: join(dir, "claude-skills"), webDist: join(dir, "web"), studioTokenFile: join(dir, "t"), studioExe: join(dir, "x.exe") }, studio: (studio = new FakeStudio(styleDir)) });
  await app.init();
  server = await startHttp(app, 0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const token = app.connectCommand().match(/Bearer ([a-f0-9]+)/)![1]!;
  client = new Client({ name: "test-director", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
});
afterAll(async () => {
  await client.close();
  server.close();
});

describe("courses for any agent (owner, 2026-12-02: Antigravity found no course to claim)", () => {
  it("flow_courses says what to take, and flow_work without a session name points there", async () => {
    const r = await call("flow_courses", {});
    // No course runs here. (On a PC with an older SYRA Creative Flow, its courses are brought over, paused.)
    const none = r.courses.length ? /the courses are paused/ : /No course is in production: the team starts courses/;
    expect(r).toMatchObject({ freeSessions: [], howTo: expect.stringMatching(none) });
    expect(r.courses.map((c: any) => [c.status, c.appLink])).toEqual(r.courses.map((c: any) => ["paused", expect.stringContaining(`#/c/${c.courseId}`)]));
    // The app's sentence names one course: "Make my SYRA Creative Flow course “…”".
    if (r.courses.length) {
      const title = r.courses[0].title as string;
      const one = await call("flow_courses", { course: `“${title.toLowerCase()}”` });
      expect(one.courses.map((c: any) => c.title)).toEqual([title]);
    }
    expect((await call("flow_courses", { course: "Nope" })).howTo).toMatch(/There is no course in production called “Nope”/);
    const w = await call("flow_work", {});
    expect(w).toMatch(/"worker" isn't a course session/);
    expect(w).toMatch(none);
  });
});

describe("SYRA Creative Flow over MCP", () => {
  it("refuses a connection without the token", async () => {
    const r = await fetch(`${base}/mcp`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
    expect(r.status).toBe(401);
  });

  it("lists the Director's tools, the instructions and the produce prompt", async () => {
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).toEqual(expect.arrayContaining(["flow_start", "flow_next", "flow_submit", "flow_ask", "flow_wait", "flow_add_asset", "flow_capture_frame"]));
    expect(client.getInstructions()).toContain("you are its Director");
    expect((await client.listPrompts()).prompts.map((p) => p.name)).toContain("produce");
  });

  it("runs a production from the script to the finished video", async () => {
    const started = await call("flow_start", { script: "تخيّل إن معاك مية جنيه النهارده.\nالفلوس ما اتغيّرتش… اللي اتغيّر هو قيمتها.", aspect: "9:16" });
    const id: string = started.productionId;
    expect(started.appLink).toContain(`/#/p/${id}`);
    expect(started.next.task.kind).toBe("analyze_script");
    expect(started.next.card).toContain("script-analysis");

    // A wrong output is refused with the reason, and nothing is recorded.
    await expect(call("flow_submit", { productionId: id, taskId: "t-analyze", output: { title: "x" } })).rejects.toThrow(/doesn't match/);

    await call("flow_report", { productionId: id, text: "Reading the script line by line" });
    let next = await call("flow_submit", {
      productionId: id,
      taskId: "t-analyze",
      output: {
        title: "ليه الفلوس بتفقد قيمتها؟", summary: "A friendly explainer of inflation.", keyPoints: ["Same money, less value", "Prices rise together"],
        audience: "Young Egyptians", language: "Egyptian Arabic", languageCode: "ar-EG", estimatedDurationSec: 9, narration: "تخيّل إن معاك مية جنيه النهارده.",
        plan: {
          summary: "Direction, narration, scenes, review, render",
          tasks: [
            { id: "direction", kind: "creative_direction", title: "Look and voice", why: "One direction", deps: ["analyze"] },
            { id: "voice", kind: "voice", title: "Narration", why: "Timing", deps: ["direction"] },
            { id: "setup", kind: "studio_setup", title: "Studio project", why: "Build there", deps: ["voice"] },
            { id: "timing", kind: "transcribe_voice", title: "Word timing", why: "Anchors", deps: ["setup"] },
            { id: "scenes", kind: "plan_scenes", title: "Scenes", why: "Beats", deps: ["timing"] },
            { id: "build", kind: "build_scene", title: "Build", why: "Studio", deps: ["scenes"], scene: 1 },
            { id: "review", kind: "review", title: "Review", why: "Quality", deps: ["build"] },
            { id: "preview", kind: "preview_gate", title: "Preview", why: "The person sees it", deps: ["review"] },
            { id: "render", kind: "render", title: "Render", why: "The video", deps: ["preview"] },
          ],
        },
      },
    });
    expect(next.task.kind).toBe("creative_direction");
    expect(next.card).toMatch(/list_styles/);
    // Creative direction 2.0: the card asks for a concept and points at the skill's reference files.
    expect(next.card).toMatch(/references\/…/);
    expect(next.card).toMatch(/at least five candidate concepts/);
    expect(next.brief.analysis.narration).toBeTruthy();

    // Direction: a look thumbnail and a voice sample, then the person's yes in the app.
    const look = await call("flow_capture_style", { productionId: id, styleId: "calm-serif" });
    const sampleFile = join(dir, "sample.wav");
    await writeFile(sampleFile, toneWav(2, 300));
    const sample = await call("flow_add_asset", { productionId: id, kind: "voice", title: "Cairo voice: sample", path: sampleFile });
    const direction = { summary: "A calm, warm explainer.", why: "Calm keeps it approachable.", tone: "Warm", audience: "Young Egyptians", pacing: "Unhurried", durationTargetSec: 9, sceneCount: 2, look: { styleIds: ["calm-serif"], name: "Calm Serif", note: "Pearl grounds", thumbnailAssetId: look.assetId }, voice: { route: "fish", voiceId: "v1", voiceName: "Cairo voice", description: "warm", delivery: "warm Cairene narrator", sampleAssetId: sample.assetId } };
    // A direction without a concept (the old shape) is refused: the concept is what every scene is planned from.
    await expect(call("flow_submit", { productionId: id, taskId: "t-direction", output: direction })).rejects.toThrow(/concept/);
    const concept = {
      idea: "The hundred-pound note is a melting ice block in your hand: it is still a hundred, but it holds less every day.",
      interpretation: "Not a lesson on inflation numbers: it wants the viewer to feel that waiting costs them, and to act.",
      journey: ["recognition: that's my note", "unease: it is melting", "the turn: it's value, not the number", "resolve: keep it from melting"],
      motifs: [{ name: "melting note", meaning: "value leaking away while the number stays", inStyle: "a pearl-white note with a teal edge that softens and drips in the calm serif world" }],
      styleGrammar: "Calm Serif's pearl stages and one deep-teal stage for the turn; its white chips for the numbers; avoids its isometric rooms.",
      camera: "Close on the note, then pull back to reveal the shrinking basket; never move during a number.",
      motion: "Slow, liquid melt; the one sharp move is the scale tipping at the turn.",
      hook: "A hand holds a crisp hundred: a single drop falls from its edge.",
      peaks: ["the basket that held ten items now holds six"],
      payoff: "The same hand, the same note, now frozen into a savings card: it stops dripping.",
      variety: "Close detail, wide stage, data, split frame in turn; the melt is the only thing that repeats, always further along.",
      beats: [
        { beat: "تخيّل إن معاك مية جنيه", purpose: "the viewer recognises their own money", feel: "recognition", image: "a hand holds a crisp note; a drop forms on its edge", treatment: "symbol", shot: "close detail, still", transition: "the drop falls into the next scene" },
        { beat: "اللي اتغيّر هو قيمتها", purpose: "the number stayed, the value didn't", feel: "the turn", image: "a scale tips: the note on one side, a shrinking basket on the other", treatment: "metaphor", shot: "wide stage, pull-out", transition: "end" },
      ],
      rejected: [{ idea: "Coins stacking down like a bar chart", why: "a cliché; it shows the number, not the feeling" }],
    };
    const withConcept = { ...direction, concept };
    await expect(call("flow_submit", { productionId: id, taskId: "t-direction", output: withConcept })).rejects.toThrow(/Guided mode/);
    const ask = await call("flow_ask", { productionId: id, kind: "direction", question: "Is this the right direction?", why: "It shapes every scene.", options: [{ id: "continue", label: "Yes, continue", recommended: true }, { id: "look", label: "Try another look" }], assetIds: [look.assetId, sample.assetId] });
    expect(app.store.get(id)!.status).toBe("waiting_for_user");
    const waiting = call("flow_wait", { productionId: id, approvalId: ask.approvalId, seconds: 20 });
    await app.tracker.command(id, { type: "resolve_approval", approvalId: ask.approvalId, choice: "continue" }); // the person, in the app
    expect((await waiting).answer.choice).toBe("continue");
    next = await call("flow_submit", { productionId: id, taskId: "t-direction", output: withConcept });
    expect(next.task.kind).toBe("voice");
    expect(app.store.get(id)!.direction!.concept).toMatchObject({ idea: concept.idea, motifs: [{ name: "melting note" }] });
    expect(next.card).toMatch(/text_to_speech/);

    // Narration, Studio project, word timing.
    const narrationFile = join(dir, "narration.wav");
    await writeFile(narrationFile, toneWav(3, 220));
    const narration = await call("flow_add_asset", { productionId: id, kind: "voice", title: "Narration", path: narrationFile, durationSec: 3 });
    expect(narration.path).toContain(join("productions", id, "assets"));
    next = await call("flow_submit", { productionId: id, taskId: "t-voice", output: { assetId: narration.assetId, durationSec: 3 } });

    // The person hears the whole narration before anything is built on it: the plan got this step by itself.
    expect(next.task.kind).toBe("voice_review");
    expect(app.store.get(id)!.plan!.tasks.find((t) => t.id === "t-setup")!.deps).toEqual(["t-voice-review"]);
    await expect(call("flow_submit", { productionId: id, taskId: "t-voice-review", output: { approved: true, assetId: narration.assetId, durationSec: 3 } })).rejects.toThrow(/approved the narration/);
    const listen = await call("flow_ask", { productionId: id, kind: "voice", question: "Listen to the narration", why: "Everything is timed to this voice.", options: [{ id: "continue", label: "Sounds good, continue", recommended: true }, { id: "redo", label: "Record it again" }], assetIds: [narration.assetId] });
    await app.tracker.command(id, { type: "resolve_approval", approvalId: listen.approvalId, choice: "redo", note: "A little slower" });
    expect((await call("flow_wait", { productionId: id, approvalId: listen.approvalId, seconds: 5 })).answer).toMatchObject({ choice: "redo", note: "A little slower" });
    const again = await call("flow_ask", { productionId: id, kind: "voice", question: "Listen to the narration", why: "Recorded again, slower.", options: [{ id: "continue", label: "Sounds good, continue", recommended: true }, { id: "redo", label: "Record it again" }], assetIds: [narration.assetId] });
    await app.tracker.command(id, { type: "resolve_approval", approvalId: again.approvalId, choice: "continue" });
    next = await call("flow_submit", { productionId: id, taskId: "t-voice-review", output: { approved: true, assetId: narration.assetId, durationSec: 3 } });
    expect(next.task.kind).toBe("studio_setup");
    const projectDir = join(dir, "SYRA project");
    await mkdir(projectDir);
    next = await call("flow_submit", { productionId: id, taskId: "t-setup", output: { projectId: "SYRA project", projectDir, narrationMediaPath: "media/narration.wav" } });
    const words = await call("flow_add_asset", { productionId: id, kind: "data", title: "Word timing", text: JSON.stringify({ words: [{ id: "w1", text: "تخيّل" }] }) });
    next = await call("flow_submit", { productionId: id, taskId: "t-timing", output: { words: 9, transcriptAssetId: words.assetId } });
    expect(next.task.kind).toBe("plan_scenes");
    expect(next.card).toMatch(/Plan from the direction's concept/);

    // A plan that repeats itself is refused with the reasons; the variety tags come with every scene.
    const sc = (extra: Record<string, unknown>) => [
      { title: "The hundred pounds", line: "تخيّل إن معاك مية جنيه", startSec: 0, endSec: 4, visual: "A banknote shrinking", onScreen: "١٠٠ جنيه", motion: "shrink", purpose: "recognise your own money", composition: "close detail", camera: "push-in", transition: "the drop falls", motif: "melting note" },
      { title: "Value changed", line: "اللي اتغيّر هو قيمتها", startSec: 4, endSec: 9, visual: "Scale tipping", onScreen: "القيمة", motion: "tip", purpose: "the value changed", composition: "wide stage", camera: "pull-out", transition: "end", ...extra },
    ];
    await expect(call("flow_submit", { productionId: id, taskId: "t-scenes", output: { scenes: sc({ composition: "Close detail", camera: "Push-in" }) } })).rejects.toThrow(/scene plan repeats itself.*both use the composition "Close detail".*both use the camera move "Push-in"/);
    await expect(call("flow_submit", { productionId: id, taskId: "t-scenes", output: { scenes: sc({ motif: "a ticking clock" }) } })).rejects.toThrow(/isn't one of the direction's motifs \(melting note\)/);

    // Two scenes: the plan grows to one build task per scene.
    next = await call("flow_submit", { productionId: id, taskId: "t-scenes", output: { scenes: sc({}) } });
    // Everything the plan said about a scene is kept for whoever builds it.
    expect(app.store.get(id)!.scenes[1]).toMatchObject({ visual: "Scale tipping", purpose: "the value changed", composition: "wide stage", camera: "pull-out", transition: "end" });
    expect(next.brief.scenes[0]).toMatchObject({ visual: "A banknote shrinking", motif: "melting note" });
    const plan = app.store.get(id)!.plan!;
    expect(plan.tasks.filter((t) => t.kind === "build_scene").map((t) => t.id)).toEqual(["t-scene-1", "t-scene-2"]);
    expect(plan.tasks.find((t) => t.kind === "review")!.deps).toContain("t-scene-2");
    expect(next.task.id).toBe("t-scene-1");
    expect(next.card).toMatch(/hyperframes-motion-design|write_file/);

    for (const n of [1, 2]) {
      const frame = (await client.callTool({ name: "flow_capture_frame", arguments: { productionId: id, time: n * 2, sceneIndex: n } })) as { content: { type: string }[] };
      expect(frame.content[0]!.type).toBe("image");
      next = await call("flow_submit", { productionId: id, taskId: `t-scene-${n}`, output: { sceneIndex: n, compositionPath: `compositions/scene-${n}.html`, summary: "Built" } });
    }
    expect(app.store.get(id)!.scenes.every((s) => s.frameAssetId)).toBe(true);

    // The person pauses in the app: Claude sees it, waits, and carries on when they resume.
    await app.tracker.command(id, { type: "pause" });
    expect((await call("flow_next", { productionId: id })).state).toBe("paused");
    const resumed = call("flow_wait", { productionId: id, seconds: 20 });
    await app.tracker.command(id, { type: "resume" });
    expect((await resumed).next.task.kind).toBe("review");

    next = await call("flow_submit", { productionId: id, taskId: "t-review", output: { passed: true, findings: [{ severity: "warning", message: "Headline too close to the edge", where: "Scene 2", fixed: true }] } });
    expect(next.task.kind).toBe("preview_gate");
    const preview = await call("flow_ask", { productionId: id, kind: "preview", question: "Have a look in SYRA Studio before the final render", why: "Changes now cost nothing.", options: [{ id: "render", label: "Looks good, render it", recommended: true }, { id: "change", label: "Change something" }] });
    // "Looks good, render it" in the app: the app renders in SYRA Studio itself, no Claude needed. Studio's first
    // render fails; the production waits with the reason, and Try again renders again.
    await mkdir(join(projectDir, "renders"), { recursive: true });
    await writeFile(join(projectDir, "renders", "final.mp4"), Buffer.alloc(2048));
    studio.failRenders = 1;
    await app.tracker.command(id, { type: "render" });
    expect((await call("flow_wait", { productionId: id, approvalId: preview.approvalId, seconds: 5 })).answer.choice).toBe("render");
    const until = async (ok: () => boolean) => {
      for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 50));
      expect(ok()).toBe(true);
    };
    await until(() => app.store.get(id)!.plan!.tasks.find((t) => t.id === "t-render")!.status === "failed");
    expect(app.store.get(id)!.status).toBe("waiting_for_user");
    expect(app.store.get(id)!.plan!.tasks.find((t) => t.id === "t-preview")!.status).toBe("completed");
    // Claude handing in the preview step late isn't an error: it is told what's going on.
    next = await call("flow_submit", { productionId: id, taskId: "t-preview", output: { approved: true } });
    expect(next.state).toBe("waiting_for_person");
    await app.tracker.command(id, { type: "retry_task", taskId: "t-render" });
    await until(() => app.store.get(id)!.status === "completed");
    expect(studio.renders).toBe(2);
    next = await call("flow_next", { productionId: id });
    expect(next.state).toBe("done");
    const p = app.store.get(id)!;
    const video = p.assets.find((a) => a.kind === "video" && a.title === "Final video")!;
    expect(video.source).toBe("SYRA Studio");
    expect(p.output?.videoAssetId).toBe(video.id);
    expect(p.output?.studioRenderPath).toBe(join(projectDir, "renders", "final.mp4"));
    expect(p.quality?.findings[0]?.fixed).toBe(true);
    expect(p.activity.map((a) => a.text)).toContain("Reading the script line by line");
  });

  it("hands a failed task back once, then waits for the person's Try again", async () => {
    const { productionId: id } = await call("flow_start", { script: "سطر واحد", aspect: "16:9" });
    let r = await call("flow_fail", { productionId: id, taskId: "t-analyze", message: "Lost the connection", retryable: true });
    expect(r.state).toBe("task");
    r = await call("flow_fail", { productionId: id, taskId: "t-analyze", message: "Lost it again", retryable: true });
    expect(r.state).toBe("waiting_for_person");
    expect(app.store.get(id)!.status).toBe("waiting_for_user");
    const waiting = call("flow_wait", { productionId: id, seconds: 20 });
    await app.tracker.command(id, { type: "retry_task", taskId: "t-analyze" });
    expect((await waiting).next.task.id).toBe("t-analyze");
  });

  it("lets Claude claim a production prepared in the app, and stops when the person stops it", async () => {
    const id = await app.createProduction({ script: "سطر", aspect: "1:1", referenceAssetIds: [], approvals: "autopilot" });
    const drafts = (await call("flow_status", {})).filter((x: any) => x.status === "draft");
    expect(drafts.map((x: any) => x.productionId)).toContain(id);
    expect((await call("flow_claim", { productionId: id })).next.task.kind).toBe("analyze_script");
    await app.tracker.command(id, { type: "cancel" });
    expect((await call("flow_next", { productionId: id })).state).toBe("stopped");
  });

  it("refuses files it shouldn't keep", async () => {
    const { productionId: id } = await call("flow_start", { script: "سطر", aspect: "16:9" });
    await expect(call("flow_add_asset", { productionId: id, title: "A file", path: "C:\\Windows\\notepad.exe" })).rejects.toThrow(/isn't a type/);
    await expect(call("flow_add_asset", { productionId: id, title: "A file", url: "http://127.0.0.1:4310/x.wav" })).rejects.toThrow(/https/);
    await expect(call("flow_add_asset", { productionId: id, title: "A file", url: "https://localhost/x.wav" })).rejects.toThrow(/private/);
  });
});
