// SYRA Creative Flow's MCP server: how Claude (the Director) runs a production. Streamable HTTP on the Flow Server's own
// port (127.0.0.1:4310/mcp), stateless, behind a bearer token kept in the app's data folder.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type { App } from "../app.ts";
import { parseSession } from "@syra-flow/shared";
import { WorkError, type Image, type WorkResult } from "../courses/engine.ts";
import { FlowError } from "../engine/tracker.ts";

const INSTRUCTIONS = `SYRA Creative Flow makes videos from scripts, and you are its Director. The person watches each production live in the SYRA Creative Flow app (give them the link flow_start returns) and answers your questions there or in the chat.

At the start of a chat, read the Director's charter once: flow_skill(id "director"). When the person gives you a script for a video, call flow_start with it. When they say "Make my SYRA Creative Flow production “…”" (a video they prepared in the app), call flow_status and then flow_claim; a course is different (see Bulk production below). Then loop until done: flow_next gives one task card (what, why, which tools, which skills, what to submit); do it with the tools it names (SYRA Studio's own MCP "syra-studio", the Fish Audio connector, the google-flow MCP, your browser tools), then flow_submit its output. flow_submit returns the next card.

- Say what you are doing in one plain sentence with flow_report (the person sees it live); record real creative choices with flow_decide.
- Register every file you make or download (voice, images, renders, data) with flow_add_asset; it returns the file's path for SYRA Studio's import_media.
- Questions: flow_ask, then tell the person in the chat too, then flow_wait. If they answer in the chat, flow_answer.
- If flow_next says paused, stopped or waiting for the person, do exactly that; flow_wait resumes when they act in the app.
- If a task can't be done, flow_fail with the reason. Never spend credits (Flow, Fish) beyond what the person approved: book every paid Google Flow clip with flow_spend first.
- No API keys are used anywhere; never ask the person for one. A new chat continues a production with flow_status and flow_next.

Bulk production (whole courses): each course is made by its own sessions: a master session ("<courseId>.master") and one session per lesson ("<courseId>.L03"). The app starts them itself, or the person gives one to you with a sentence such as "Direct my SYRA Creative Flow course … : you are its master session, worker "…"". When the person says "Make my SYRA Creative Flow course “…”" (the app's sentence for a course) or "Make my SYRA Creative Flow courses", call flow_courses (with that course's title, or nothing for all): it lists the free sessions; take one, and when it stops take the next, until the course is done. When you are one of them, loop flow_work (with exactly that worker name) → do the card → flow_work_submit (it returns your next card) until flow_work says to stop. Sessions never ask and never wait for a person. A chat with a browser can make Google AI Studio narrations: flow_work {browser: true, only: "voice"}.`;

const ok = (value: unknown) => ({ content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 1) }] });

async function guard<T>(app: App, productionId: string | undefined, fn: () => Promise<T>) {
  app.tracker.touch(productionId);
  try {
    return ok(await fn());
  } catch (e) {
    const message = e instanceof FlowError ? e.message : `SYRA Creative Flow couldn't do that: ${(e as Error).message}`;
    if (!(e instanceof FlowError)) console.error("[mcp]", e);
    return { content: [{ type: "text" as const, text: message }], isError: true };
  }
}

function build(app: App): McpServer {
  const t = app.tracker;
  const server = new McpServer({ name: "syra-creative-flow", version: "0.2.0" }, { instructions: INSTRUCTIONS });
  const pid = z.string().min(3).describe("The production's id");

  server.registerTool(
    "flow_start",
    {
      title: "Start a production",
      description: "Start a video production from the person's script. Returns its id, the app link to give the person, and the first task card.",
      inputSchema: {
        script: z.string().min(1).max(60_000),
        aspect: z.enum(["16:9", "9:16", "1:1"]).default("16:9"),
        checkWithPerson: z.enum(["guided", "autopilot"]).optional().describe("guided (default): ask at the key moments; autopilot: decide yourself"),
        look: z.string().max(80).optional().describe("A look the person asked for"),
        voice: z.string().max(120).optional().describe("A voice the person asked for"),
        notes: z.string().max(4000).optional().describe("Anything else the person said about the video"),
        direction: z.string().max(4000).optional().describe("The person's direction for the video in their words: mood, pace, audience, colours, references"),
        skills: z.array(z.string().max(64)).max(40).optional().describe("Skill ids the person asked for (flow_skill lists them); leave out to use the ones on in the app"),
        realScenesCredits: z.number().int().min(1).max(5000).optional().describe("Only when the person asked for realistic Google Flow scenes AND said how many Flow credits they approve for them"),
      },
    },
    (a) =>
      guard(app, undefined, async () => {
        const id = await t.start({ script: a.script, aspect: a.aspect, approvals: a.checkWithPerson ?? app.settings.get().approvals, style: a.look, voice: a.voice, instructions: a.notes, directionPrompt: a.direction, referenceAssetIds: [], skills: a.skills, ...(a.realScenesCredits ? { realScenes: { budget: a.realScenesCredits } } : {}) });
        t.touch(id);
        return { productionId: id, appLink: t.uiUrl(id), tellThePerson: `Follow it live: ${t.uiUrl(id)}`, next: await t.next(id) };
      }),
  );

  server.registerTool(
    "flow_status",
    { title: "Productions", description: "Every single-video production with its state: the ones prepared in the app wait as drafts for you to claim; unfinished ones can be continued with flow_next. Whole courses (bulk) are in flow_courses.", inputSchema: {} },
    () =>
      guard(app, undefined, async () =>
        app.store.summaries().map((s) => {
          const p = app.store.get(s.id)!;
          return { productionId: s.id, title: s.title, status: s.status, updatedAt: s.updatedAt, currentTask: p.plan?.tasks.find((x) => x.status === "running")?.title, openQuestions: p.approvals.filter((x) => x.status === "open").length, appLink: t.uiUrl(s.id) };
        }),
      ),
  );

  server.registerTool(
    "flow_claim",
    { title: "Take a prepared production", description: "Start working on a production the person prepared in the app (status draft). Returns its first task card.", inputSchema: { productionId: pid } },
    (a) => guard(app, a.productionId, async () => (await t.claim(a.productionId), { appLink: t.uiUrl(a.productionId), next: await t.next(a.productionId) })),
  );

  server.registerTool(
    "flow_next",
    { title: "Next task", description: "The next task card for a production (or why there is none right now: waiting for the person, paused, stopped, done). Calling it again re-issues the task in progress.", inputSchema: { productionId: pid } },
    (a) => guard(app, a.productionId, () => t.next(a.productionId)),
  );

  server.registerTool(
    "flow_submit",
    {
      title: "Finish a task",
      description: "Hand in a task's output, shaped as the card's `submit` schema. A wrong output is refused with the reason (fix and resubmit). Returns the next task card.",
      inputSchema: { productionId: pid, taskId: z.string(), output: z.record(z.string(), z.unknown()) },
    },
    (a) => guard(app, a.productionId, () => t.submit(a.productionId, a.taskId, a.output)),
  );

  server.registerTool(
    "flow_fail",
    {
      title: "A task can't be done",
      description: "Say a task couldn't be done, in plain words for the person. retryable: worth trying again as it is (you'll get it back once; after that the person decides).",
      inputSchema: { productionId: pid, taskId: z.string(), message: z.string().min(3).max(300), retryable: z.boolean(), hint: z.string().max(300).optional().describe("What the person can do about it") },
    },
    (a) => guard(app, a.productionId, () => t.fail(a.productionId, a.taskId, a.message, a.retryable, a.hint)),
  );

  server.registerTool(
    "flow_report",
    { title: "Say what you're doing", description: "One short plain sentence for the person, shown live in the app. No tool names, ids or paths.", inputSchema: { productionId: pid, text: z.string().min(3).max(220), taskId: z.string().optional() } },
    (a) => guard(app, a.productionId, async () => (await t.report(a.productionId, a.text, a.taskId), "Shown.")),
  );

  server.registerTool(
    "flow_decide",
    { title: "Record a decision", description: "Record an important creative choice (shown under the production's decisions).", inputSchema: { productionId: pid, topic: z.string().min(2).max(40), choice: z.string().min(2).max(120), reason: z.string().min(5).max(300), options: z.array(z.string().max(80)).max(6).optional() } },
    (a) => guard(app, a.productionId, async () => (await t.decide(a.productionId, a), "Recorded.")),
  );

  server.registerTool(
    "flow_spend",
    {
      title: "Book Google Flow credits",
      description:
        "Before every paid Google Flow generation (a realistic-scene clip): book its exact price (the dry run's credit_estimate) inside the credits the person approved for this production. Refused when realistic scenes are off or the budget is used up: then make that scene as motion graphics. Never spend Flow credits without a booking.",
      inputSchema: { productionId: pid, credits: z.number().int().min(1).max(500), what: z.string().min(3).max(120).describe('e.g. "scene 3: hands typing on a laptop"') },
    },
    (a) => guard(app, a.productionId, () => t.bookCredits(a.productionId, a.credits, a.what)),
  );

  server.registerTool(
    "flow_skill",
    { title: "Read a skill", description: "The full instructions of a skill from SYRA Creative Flow's Skill Center (task cards include the ones they need); with path, one of its reference files. Without id: the index.", inputSchema: { id: z.string().optional(), path: z.string().optional() } },
    (a) =>
      guard(app, undefined, async () => {
        const all = app.skills.all().map((k) => k.id);
        if (!a.id) return app.skills.index(all);
        const s = app.skills.find(a.id);
        if (!s) throw new FlowError(`There is no skill "${a.id}". Index:\n${app.skills.index(all)}`);
        return a.path ? app.skills.readReference(a.id, a.path) : `${s.body}${s.references.length ? `\n\nReference files: ${s.references.join(", ")}` : ""}`;
      }),
  );

  server.registerTool(
    "flow_add_asset",
    {
      title: "Register a file",
      description: "Bring a file into the production: a local file (full path), an https URL (e.g. the audio URL from Fish Audio's text_to_speech), or text (e.g. a transcript as JSON). Returns its asset id and its path in the production (use that path with SYRA Studio's import_media).",
      inputSchema: {
        productionId: pid,
        title: z.string().min(2).max(80),
        kind: z.enum(["voice", "image", "video", "frame", "data", "reference"]).optional(),
        path: z.string().optional(),
        url: z.string().optional(),
        text: z.string().optional(),
        taskId: z.string().optional(),
        sceneIndex: z.number().int().min(1).optional(),
        durationSec: z.number().min(0).optional(),
        source: z.string().max(80).optional().describe('Where it came from, e.g. "Fish Audio · <voice>" or "Google Flow"'),
      },
    },
    (a) =>
      guard(app, a.productionId, async () => {
        const r = await t.addAsset(a.productionId, { path: a.path, url: a.url, text: a.text, kind: a.kind, title: a.title, source: a.source, taskId: a.taskId, sceneId: a.sceneIndex ? `sc-${a.sceneIndex}` : undefined, durationSec: a.durationSec });
        return { assetId: r.id, path: r.path, kind: r.kind };
      }),
  );

  server.registerTool(
    "flow_capture_frame",
    { title: "See a frame", description: "Render one frame of the production's SYRA Studio project (through Studio) at a time in seconds; it shows in the app (as that scene's frame when sceneIndex is given) and comes back to you as an image.", inputSchema: { productionId: pid, time: z.number().min(0), sceneIndex: z.number().int().min(1).optional() } },
    async (a) => {
      t.touch(a.productionId);
      try {
        const r = await t.captureFrame(a.productionId, a.time, a.sceneIndex);
        return { content: [{ type: "image" as const, data: r.image.data, mimeType: r.image.mimeType }, { type: "text" as const, text: JSON.stringify({ assetId: r.asset.id }) }] };
      } catch (e) {
        return { content: [{ type: "text" as const, text: (e as Error).message }], isError: true };
      }
    },
  );

  server.registerTool(
    "flow_capture_style",
    { title: "Show a look", description: "Register a look's thumbnail from SYRA Studio's style library, so the person can see it (pass the asset id to flow_ask).", inputSchema: { productionId: pid, styleId: z.string().min(1).max(60) } },
    (a) => guard(app, a.productionId, async () => ({ assetId: (await t.captureStyle(a.productionId, a.styleId)).id })),
  );

  server.registerTool(
    "flow_ask",
    {
      title: "Ask the person",
      description: "Ask one question with 2–4 options (mark your recommendation); it appears in the app with the assets you attach. Tell the person in the chat too, then flow_wait.",
      inputSchema: {
        productionId: pid,
        kind: z.enum(["direction", "voice", "preview", "spend", "choice"]).describe("voice: the person listens to the narration (attach it) before production continues"),
        question: z.string().min(5).max(160),
        why: z.string().min(5).max(400),
        options: z.array(z.object({ id: z.string().regex(/^[a-z0-9_-]{1,24}$/), label: z.string().min(1).max(48), description: z.string().max(160).optional(), recommended: z.boolean().optional() })).min(2).max(4),
        assetIds: z.array(z.string()).max(8).default([]),
        taskId: z.string().optional(),
      },
    },
    (a) => guard(app, a.productionId, async () => ({ approvalId: await t.ask(a.productionId, a), then: "Tell the person in the chat, then flow_wait with this approvalId." })),
  );

  server.registerTool(
    "flow_wait",
    {
      title: "Wait for the person",
      description: "Wait (up to `seconds`, max 280) for the person: an answer to approvalId, or, without one, Try again / resume / stop in the app. Returns what happened, or 'nothing yet' (call again).",
      inputSchema: { productionId: pid, approvalId: z.string().optional(), seconds: z.number().int().min(1).max(280).default(240) },
    },
    (a) => guard(app, a.productionId, () => t.wait(a.productionId, a.approvalId, a.seconds)),
  );

  server.registerTool(
    "flow_answer",
    { title: "Record an answer from the chat", description: "The person answered an open question in the chat: record their choice (an option id) and any note.", inputSchema: { productionId: pid, approvalId: z.string(), choice: z.string(), note: z.string().max(4000).optional() } },
    (a) => guard(app, a.productionId, async () => (await t.answer(a.productionId, a.approvalId, a.choice, a.note), "Recorded.")),
  );

  // ---------------------------------------------------------------- bulk production workers (docs/03 §3.3)

  const work = (label: string, fn: () => Promise<{ text: unknown; images?: Image[] }>) =>
    fn().then(
      (r) => ({ content: [{ type: "text" as const, text: typeof r.text === "string" ? r.text : JSON.stringify(r.text, null, 1) }, ...(r.images ?? []).map((i) => ({ type: "image" as const, data: i.data, mimeType: i.mimeType }))] }),
      (e) => {
        if (!(e instanceof WorkError) && !(e instanceof FlowError)) console.error(`[mcp] ${label}`, e);
        return { content: [{ type: "text" as const, text: e instanceof WorkError || e instanceof FlowError ? e.message : `SYRA Creative Flow couldn't do that: ${(e as Error).message}` }], isError: true };
      },
    );
  const cardText = (r: WorkResult) => (r.kind === "card" ? r.card : r.message);
  const cardImages = (r: WorkResult) => (r.kind === "card" ? r.images : []);
  const worker = z.string().max(60).default("worker").describe("Your session name, the same on every call: \"<courseId>.master\" or \"<courseId>.L03\" (the app gives it); any other name gets only Google AI Studio narrations");
  const taskRef = { taskId: z.string().min(3), lease: z.string().min(4) };

  /** What a connected agent can take now: every course in production, the sessions nobody runs, and how to start. */
  const courses = (only?: string) => {
    const open = app.courses.all().filter((c) => c.status !== "done");
    // "Make my SYRA Creative Flow course “…”": that course only (by its title, as the app shows it, or its id).
    const key = (s: string) => s.toLowerCase().replace(/[“”"'‘’]/g, "").replace(/\s+/g, " ").trim();
    const picked = only ? open.filter((c) => c.id === only.trim() || key(c.title) === key(only)) : open;
    const missing = !!only && !picked.length;
    const all = missing ? open : picked;
    const ids = new Set(all.map((c) => c.id));
    const free = app.workers.free().filter((s) => ids.has(s.courseId));
    const busy = app.workers.busy().filter((n) => ids.has(parseSession(n)!.courseId));
    const running = all.some((c) => c.status === "running" || c.status === "queued");
    const howTo = (missing ? `There is no course in production called “${only}”; these are all of them. ` : "") + (free.length
      ? `Take one free session: call flow_work with worker "${free[0]!.worker}" (or another free session's name) and use exactly that name on every call. Loop flow_work → do the card → flow_work_submit (it returns your next card) until it tells you to stop, then call flow_courses${only && !missing ? ` (course "${only}")` : ""} again and take the next free session, until the course${all.length === 1 ? " is" : "s are"} done. One chat runs one session at a time. The master sessions (".master") come first: every course's frame and 3-second sample are made before any lesson, so the team approves them all in one sitting; then the lessons are made course by course.`
      : !running
        ? all.some((c) => c.status === "paused")
          ? "No course is in production now: the courses are paused, and the team resumes them in the SYRA Creative Flow app (Courses)."
          : "No course is in production: the team starts courses in the SYRA Creative Flow app (Courses)."
        : busy.length
          ? `No free session: every session with work is running now (${busy.length}: the app's own sessions or other agents). To make the courses with your agents instead of the app's own sessions, the team sets "Sessions at once" to 0 in the app's Courses screen. Call flow_courses again in a few minutes.`
          : "No session has work right now: the courses wait for the team (approvals in the app), for SYRA Studio, or for a render. Call flow_courses again in a few minutes, and keep going until the courses are done.");
    return {
      courses: all.map((c) => ({ courseId: c.id, title: c.title, status: c.status, lessons: c.lessons.length, appLink: t.uiUrl(c.id).replace("#/p/", "#/c/") })),
      freeSessions: free.map((s) => ({ worker: s.worker, course: s.course, role: s.role === "master" ? "master session (the whole course: plan, voice, frame, sample, final check)" : `lesson ${s.lesson} session`, next: s.task })),
      runningSessions: busy,
      howTo,
    };
  };

  server.registerTool(
    "flow_courses",
    {
      title: "Bulk: courses and free sessions",
      description:
        "Whole courses in production (bulk) and the course sessions you can take now: each course has a master session \"<courseId>.master\" and one session per lesson \"<courseId>.L03\". Use it when the person says \"Make my SYRA Creative Flow course “…”\" (pass that title as course) or asks you to make their courses (no course: all of them). Returns each free session's worker name and how to start.",
      inputSchema: { course: z.string().max(200).optional().describe("One course's title (as the person said it) or id; leave out for every course") },
    },
    (a) => guard(app, undefined, async () => courses(a.course)),
  );

  server.registerTool(
    "flow_work",
    {
      title: "Bulk: next task",
      description:
        "Bulk production: the next task card for your session (the master: course plan, voice, frame, sample, final check; a lesson session: its narration, scenes, each scene, review), with its taskId and lease. Waits up to ~40 s for one. worker: a session name from flow_courses (or from the person's sentence). browser: true when you can use a browser (the Claude app's built-in browser, or Chrome): only then do you get Google AI Studio narrations. only \"voice\": narrations only. A card saying stop means stop.",
      inputSchema: { worker, browser: z.boolean().optional(), only: z.enum(["voice"]).optional() },
    },
    (a) => work("flow_work", async () => {
      const r = await app.engine.work(a.worker, 40, a.browser || a.only ? { browser: a.browser, only: a.only } : undefined);
      if (r.kind !== "idle") return { text: cardText(r), images: cardImages(r) };
      // An agent the app didn't start (owner, 2026-12-02: Antigravity): nobody starts it again, so it is told where the
      // free sessions are instead of only to stop.
      const session = parseSession(a.worker);
      if (session && app.workers.runsItself(a.worker)) return { text: r.message };
      if (!session && (a.browser || a.only)) return { text: r.message };
      const c = courses();
      const lead = session
        ? /no work left/.test(r.message)
          ? `Your session ${a.worker} has no work left.`
          : `Nothing for ${a.worker} right now (it waits for the team, SYRA Studio, a render or another session); the app doesn't start agents it didn't launch, so check back with flow_work later or take another free session.`
        : `"${a.worker}" isn't a course session: pass a session's name as worker.`;
      return { text: `${lead}\n\n${c.howTo}\n\n${JSON.stringify({ freeSessions: c.freeSessions }, null, 1)}` };
    }),
  );

  server.registerTool(
    "flow_work_submit",
    { title: "Bulk: hand in a task", description: "Hand in a bulk task's output (shaped as its card's Submit). A wrong output is refused with the reason. Returns what was accepted and your next card.", inputSchema: { ...taskRef, output: z.record(z.string(), z.unknown()), worker } },
    (a) =>
      work("flow_work_submit", async () => {
        const r = await app.engine.submit(a.taskId, a.lease, a.output, a.worker);
        return { text: `${r.accepted}\n\n---\n${cardText(r.next)}`, images: [...r.images, ...cardImages(r.next)] };
      }),
  );

  server.registerTool(
    "flow_work_try",
    { title: "Bulk: try a scene or the frame", description: "Write a scene (or the course frame) into SYRA Studio and get a frame back, without handing it in. Same output as the submit.", inputSchema: { ...taskRef, output: z.record(z.string(), z.unknown()) } },
    (a) =>
      work("flow_work_try", async () => {
        const r = await app.engine.preview(a.taskId, a.lease, a.output);
        return { text: r.checked, images: r.images };
      }),
  );

  server.registerTool(
    "flow_work_frame",
    { title: "Bulk: see a frame", description: "A frame of your task's scene, the course intro, or the lesson, at `time` seconds.", inputSchema: { ...taskRef, time: z.number().min(0) } },
    (a) => work("flow_work_frame", async () => ({ text: `Frame at ${a.time} s.`, images: [await app.engine.frame(a.taskId, a.lease, a.time)] })),
  );

  server.registerTool(
    "flow_work_add_font",
    { title: "Bulk: add a font", description: "Add a Google Font (its family name) to the course's SYRA Studio project before using it.", inputSchema: { ...taskRef, family: z.string().min(2).max(80) } },
    (a) => work("flow_work_add_font", async () => ({ text: await app.engine.addFont(a.taskId, a.lease, a.family) })),
  );

  server.registerTool(
    "flow_work_decide",
    { title: "Bulk: record a decision", description: "Record a real creative choice you made alone (kept with the course).", inputSchema: { ...taskRef, topic: z.string().min(2).max(60), choice: z.string().min(2).max(300), reason: z.string().min(5).max(1200) } },
    (a) => work("flow_work_decide", async () => ({ text: await app.engine.decide(a.taskId, a.lease, a) })),
  );

  server.registerTool(
    "flow_work_spend",
    {
      title: "Bulk: book Google Flow credits",
      description: "Before generating a realistic-scene clip: book its exact price (the dry run's credit_estimate) inside the course's approved Google Flow credits. Refused when they are used up: then submit { skipped } and the scene becomes motion graphics. Never spend Flow credits without a booking.",
      inputSchema: { ...taskRef, credits: z.number().int().min(1).max(500), what: z.string().min(3).max(160) },
    },
    (a) => work("flow_work_spend", async () => ({ text: await app.engine.spend(a.taskId, a.lease, a.credits, a.what) })),
  );

  server.registerTool(
    "flow_work_fail",
    {
      title: "Bulk: a task can't be done",
      description: "Say why a bulk task can't be done. It goes back to the queue (another try), and after three tries the lesson waits for the team. forTeam: true when only the team can fix it (out of credits, signed out): the lesson waits for them at once.",
      inputSchema: { ...taskRef, message: z.string().min(3).max(600), forTeam: z.boolean().default(false) },
    },
    (a) => work("flow_work_fail", async () => ({ text: await app.engine.fail(a.taskId, a.lease, a.message, a.forTeam) })),
  );

  server.registerPrompt(
    "produce",
    { title: "Make a video", description: "Make a video from a script with SYRA Creative Flow", argsSchema: { script: z.string().optional() } },
    (a) => ({
      messages: [
        {
          role: "user" as const,
          content: { type: "text" as const, text: a.script ? `Make a video from this script with SYRA Creative Flow:\n\n${a.script}` : "Continue my SYRA Creative Flow production (check flow_status)." },
        },
      ],
    }),
  );

  return server;
}

/** One stateless MCP exchange per HTTP request (as SYRA Studio does). */
export async function handleMcp(app: App, req: IncomingMessage, res: ServerResponse, body: unknown): Promise<void> {
  const server = build(app);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, body);
}
