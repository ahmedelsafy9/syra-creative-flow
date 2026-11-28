// SYRA Creative Flow's MCP server: how Claude (the Director) runs a production. Streamable HTTP on the Flow Server's own
// port (127.0.0.1:4310/mcp), stateless, behind a bearer token kept in the app's data folder.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type { App } from "../app.ts";
import { FlowError } from "../engine/tracker.ts";

const INSTRUCTIONS = `SYRA Creative Flow makes videos from scripts, and you are its Director. The person watches each production live in the SYRA Creative Flow app (give them the link flow_start returns) and answers your questions there or in the chat.

At the start of a chat, read the Director's charter once: flow_skill(id "director"). When the person gives you a script for a video, call flow_start with it. When they say to make a production they prepared in the app, call flow_status and then flow_claim. Then loop until done: flow_next gives one task card (what, why, which tools, which skills, what to submit); do it with the tools it names (SYRA Studio's own MCP "syra-studio", the Fish Audio connector, the google-flow MCP, Claude in Chrome), then flow_submit its output. flow_submit returns the next card.

- Say what you are doing in one plain sentence with flow_report (the person sees it live); record real creative choices with flow_decide.
- Register every file you make or download (voice, images, renders, data) with flow_add_asset; it returns the file's path for SYRA Studio's import_media.
- Questions: flow_ask, then tell the person in the chat too, then flow_wait. If they answer in the chat, flow_answer.
- If flow_next says paused, stopped or waiting for the person, do exactly that; flow_wait resumes when they act in the app.
- If a task can't be done, flow_fail with the reason. Never spend credits (Flow, Fish) beyond what the person approved.
- No API keys are used anywhere; never ask the person for one. A new chat continues a production with flow_status and flow_next.`;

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
      },
    },
    (a) =>
      guard(app, undefined, async () => {
        const id = await t.start({ script: a.script, aspect: a.aspect, approvals: a.checkWithPerson ?? app.settings.get().approvals, style: a.look, voice: a.voice, instructions: a.notes, directionPrompt: a.direction, referenceAssetIds: [], skills: a.skills });
        t.touch(id);
        return { productionId: id, appLink: t.uiUrl(id), tellThePerson: `Follow it live: ${t.uiUrl(id)}`, next: await t.next(id) };
      }),
  );

  server.registerTool(
    "flow_status",
    { title: "Productions", description: "Every production with its state: the ones prepared in the app wait as drafts for you to claim; unfinished ones can be continued with flow_next.", inputSchema: {} },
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
        why: z.string().min(5).max(240),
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
