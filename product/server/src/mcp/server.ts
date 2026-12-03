// SYRA Creative Flow's MCP server: how Claude (the Director) runs a production. Streamable HTTP on the Flow Server's own
// port (127.0.0.1:4310/mcp), stateless, behind a bearer token kept in the app's data folder.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type { App } from "../app.ts";
import { agentSentence, parseSession, type Course } from "@syra-flow/shared";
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

Bulk production (whole courses), owner's design 2026-12-03: one chat leads all the courses, each course has a course session ("<courseId>.master": plan, voice, frame, final check) and one session per lesson ("<courseId>.L03"). When the person says "Make my SYRA Creative Flow courses", you are the lead: call flow_courses and follow its howTo: start one sub-session of your own per course with that course's sentence, and keep them going until every course is done. When you are given a course's sentence ("Direct my SYRA Creative Flow course … : you are its course session, worker "…"") or "Make my SYRA Creative Flow course “…”", you are that course's session: loop flow_work (worker "<courseId>.master") → do the card → flow_work_submit; when flow_work has nothing for you it lists your free lesson sessions: start one sub-session per lesson with its sentence. When given a lesson's sentence, loop flow_work with exactly that worker name until it says to stop. Sessions never ask and never wait for a person. A chat with a browser can make Google AI Studio narrations: flow_work {browser: true, only: "voice"}.`;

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

  /** A course's sentences, as the app shows them: the course session's, and each lesson session's. */
  const sentenceOf = (c: Course, worker: string) => {
    const p = parseSession(worker);
    const lesson = p?.lesson ? c.lessons.find((l) => l.n === p.lesson) : undefined;
    return agentSentence(c.id, c.title, lesson && { n: lesson.n, title: lesson.title });
  };

  const LEAD = `You lead all these courses (owner's design): you start their sessions and keep them going; you don't make the videos yourself.
1. For every course below whose course session is "free", start one sub-session of your own (a sub-agent, a background task or a new chat: whatever your agent can start) and give it exactly that course's sentence. A course session plans its course, chooses its voice, designs its frame, checks every lesson at the end, and starts its own lessons' sub-sessions.
2. Some agents don't let a sub-session start sub-sessions of its own. If a course's lesson sessions stay free while its course session runs (freeLessonSessions below), start them yourself, each with its sentence.
3. Never run two sub-sessions with the same worker name. The courses are made one after another: a course's lessons start when the course before it is done, so new work keeps coming.
4. Every few minutes call flow_courses again and start whatever is free, until every course is done; then stop with a short report.
If you can't start sub-sessions at all, take the free sessions yourself one after another: flow_work with that session's worker name, loop flow_work → do the card → flow_work_submit until it says to stop, then call flow_courses again.`;

  const COURSE = (c: Course) => `You are the course session of “${c.title}” (worker "${c.id}.master"): call flow_work with that worker name on every call, do the card, flow_work_submit (it returns your next card). When flow_work has nothing for you, it lists your free lesson sessions: start one sub-session of your own per lesson session and give it its sentence, wait for them, then call flow_work again (your final check comes when every lesson is rendered). Stop when flow_work says your course has no work left.`;

  /** What a connected agent can take now (docs/04 §10): every course in production, its sessions, and how to lead them. */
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
    const one = !!only && !missing && all.length === 1 ? all[0]! : undefined;
    const howTo = (missing ? `There is no course in production called “${only}”; these are all of them. ` : "") + (!running
      ? all.some((c) => c.status === "paused")
        ? "No course is in production now: the courses are paused, and the team resumes them in the SYRA Creative Flow app (Courses)."
        : "No course is in production: the team starts courses in the SYRA Creative Flow app (Courses)."
      : one
        ? COURSE(one)
        : `${LEAD}${free.length ? "" : busy.length
          ? `\n\nNothing is free right now: every session with work is running (${busy.length}: your sub-sessions, other agents or the app's own sessions). Call flow_courses again in a few minutes.`
          : "\n\nNothing is free right now: the courses wait for SYRA Studio, a render or the team (voices to listen to in the app). Call flow_courses again in a few minutes."}`);
    return {
      courses: all.map((c) => {
        const master = `${c.id}.master`;
        const lessons = free.filter((s) => s.courseId === c.id && s.role === "lesson");
        return {
          courseId: c.id,
          title: c.title,
          status: c.status,
          lessons: c.lessons.length,
          appLink: t.uiUrl(c.id).replace("#/p/", "#/c/"),
          ...(c.queuedBehind ? { lessonsWaitFor: `“${c.queuedBehind.title}” to finish` } : {}),
          courseSession: { worker: master, state: busy.includes(master) ? "running" : free.some((s) => s.worker === master) ? "free" : "nothing to do now", sentence: sentenceOf(c, master) },
          freeLessonSessions: lessons.map((s) => ({ worker: s.worker, lesson: s.lesson, next: s.task, sentence: sentenceOf(c, s.worker) })),
          runningLessonSessions: busy.filter((n) => n.startsWith(`${c.id}.L`)).length,
        };
      }),
      freeSessions: free.map((s) => ({ worker: s.worker, course: s.course, role: s.role === "master" ? "course session (plan, voice, frame, final check; starts its lessons' sessions)" : `lesson ${s.lesson} session`, next: s.task, sentence: sentenceOf(app.courses.get(s.courseId)!, s.worker) })),
      runningSessions: busy,
      howTo,
    };
  };

  server.registerTool(
    "flow_courses",
    {
      title: "Bulk: courses and free sessions",
      description:
        "Whole courses in production (bulk): each course with its course session \"<courseId>.master\" and its lesson sessions \"<courseId>.L03\", which are free to start, and the sentence to give each. Use it when the person says \"Make my SYRA Creative Flow courses\" (no course: you lead them all, starting a sub-session per course) or \"Make my SYRA Creative Flow course “…”\" (pass that title as course: you are its course session). Returns howTo: follow it.",
      inputSchema: { course: z.string().max(200).optional().describe("One course's title (as the person said it) or id; leave out for every course") },
    },
    (a) => guard(app, undefined, async () => courses(a.course)),
  );

  server.registerTool(
    "flow_work",
    {
      title: "Bulk: next task",
      description:
        "Bulk production: the next task card for your session (the course session: course plan, voice, frame, final check; a lesson session: its narration, scenes, each scene, review), with its taskId and lease. Waits up to ~40 s for one. worker: a session name from flow_courses (or from the person's sentence). browser: true when you can use a browser (the Claude app's built-in browser, or Chrome): only then do you get Google AI Studio narrations. only \"voice\": narrations only. A card saying stop means stop.",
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
      // A course session (owner, 2026-12-03): it starts its lessons' sub-sessions.
      const course = session && app.courses.get(session.courseId);
      if (session && course) {
        if (/no work left/.test(r.message)) return { text: `Your ${session.role === "master" ? "course" : "lesson"} session ${a.worker} has no work left: stop now, with a short report to whoever started you.` };
        if (session.role === "lesson") return { text: `Nothing for ${a.worker} right now (it waits for SYRA Studio, a render or its course session): stop now with a short report. Your course session or the lead starts you again when there is work.` };
        const lessons = app.workers.free().filter((s) => s.courseId === course.id && s.role === "lesson");
        const running = app.workers.busy().filter((n) => n.startsWith(`${course.id}.L`));
        const text = lessons.length
          ? `Nothing for the course session right now. Start one sub-session of your own per free lesson session below and give it exactly its sentence (a sub-agent, a background task or a new chat). Wait for them, then call flow_work again (worker "${a.worker}"): your final check comes when every lesson is rendered. If you can't start sub-sessions, stop now and tell whoever started you which lesson sessions are free.\n\n${JSON.stringify(lessons.map((s) => ({ worker: s.worker, lesson: s.lesson, next: s.task, sentence: sentenceOf(course, s.worker) })), null, 1)}`
          : course.queuedBehind && !running.length
            ? `Nothing for the course session right now: this course's lessons wait for “${course.queuedBehind.title}” to finish. Stop now with a short report; the lead starts you again when they can begin.`
            : running.length
              ? `Nothing for the course session right now: ${running.length} lesson session${running.length === 1 ? " is" : "s are"} working. Wait for your lesson sub-sessions, then call flow_work again (worker "${a.worker}"). If none of them is yours, stop now with a short report.`
              : `Nothing for the course session right now (the course waits for SYRA Studio, a render or the team). Call flow_work again in a few minutes (worker "${a.worker}").`;
        return { text };
      }
      const c = courses();
      const lead = `"${a.worker}" isn't a course session: pass a session's name as worker, or lead the courses as below.`;
      return { text: `${lead}\n\n${c.howTo}\n\n${JSON.stringify({ courses: c.courses }, null, 1)}` };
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
