// The application API (docs/01-architecture.md §9). Plain node:http: ~15 routes need no framework.
// Local only: binds 127.0.0.1, refuses a foreign Host (DNS rebinding) and a foreign Origin (other sites), sends no CORS.

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, extname, join, resolve } from "node:path";
import { z } from "zod";
import type { Command, FlowEvent, NewProductionRequest } from "@syra-flow/shared";
import { isInside } from "../config/paths.ts";
import type { App } from "../app.ts";
import { FlowError } from "../engine/tracker.ts";
import { WorkError } from "../courses/engine.ts";
import { SkillError, UseList } from "../skills/manage.ts";
import { handleMcp } from "../mcp/server.ts";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const JSON_LIMIT = 25_000_000;
// Voice-overs are the big uploads: a long WAV runs to hundreds of MB.
const UPLOAD_LIMIT = 500_000_000;
const SKILL_UPLOAD_LIMIT = 300_000_000;

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const NewProduction = z.object({
  script: z.string().trim().min(1, "Add a script first.").max(60_000, "The script is too long for one production (60,000 characters)."),
  aspect: z.enum(["16:9", "9:16", "1:1"]).default("16:9"),
  style: z.string().max(80).optional(),
  voice: z.string().max(120).optional(),
  instructions: z.string().max(4000).optional(),
  directionPrompt: z.string().trim().max(4000).optional(),
  referenceAssetIds: z.array(z.string().max(120)).max(8).default([]),
  voiceUploadId: z.string().max(120).optional(),
  saveFolder: z.string().trim().max(1000).optional(),
  realScenes: z.object({ budget: z.number().int().min(1, "Give the realistic scenes a credit budget.").max(5000) }).optional(),
  approvals: z.enum(["guided", "autopilot"]).default("guided"),
  skills: z.array(z.string().max(64)).max(60).optional(),
});

const ApprovalBody = z.object({ choice: z.string().min(1).max(80), note: z.string().max(4000).optional() });
const TextBody = z.object({ text: z.string().trim().min(1).max(4000) });
const NoteBody = z.object({ note: z.string().max(4000).optional() });

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

export function startHttp(app: App, port: number): Promise<Server> {
  const server = createServer((req, res) => {
    handle(app, req, res).catch((e) => fail(res, e));
  });
  return new Promise((ok, bad) => {
    server.once("error", bad);
    server.listen(port, "127.0.0.1", () => ok(server));
  });
}

function guard(req: IncomingMessage) {
  const host = (req.headers.host ?? "").replace(/:\d+$/, "");
  if (!LOCAL_HOSTS.has(host)) throw new HttpError(403, "Not a local request.");
  const origin = req.headers.origin;
  if (origin) {
    let ok = false;
    try {
      ok = LOCAL_HOSTS.has(new URL(origin).hostname) || LOCAL_HOSTS.has(`[${new URL(origin).hostname}]`);
    } catch {
      ok = false;
    }
    if (!ok) throw new HttpError(403, "Requests from other sites are refused.");
  }
}

async function handle(app: App, req: IncomingMessage, res: ServerResponse) {
  guard(req);
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const path = url.pathname;
  const method = req.method ?? "GET";

  if (path === "/mcp") {
    if (!app.checkMcpToken(req.headers.authorization)) {
      res.writeHead(401, { "Content-Type": "application/json", "WWW-Authenticate": 'Bearer realm="syra-creative-flow"' });
      res.end(JSON.stringify({ error: "SYRA Creative Flow needs its connection token. Settings shows the command that connects Claude." }));
      return;
    }
    const parsed = method === "POST" ? await body(req) : undefined;
    return handleMcp(app, req, res, parsed);
  }
  if (!path.startsWith("/api/")) return serveWeb(app, path, res);

  const seg = path.split("/").slice(2).map(decodeURIComponent); // after /api/
  const [a, id, b, sub, c] = seg;

  if (method === "GET" && a === "status") return json(res, await app.status());
  if (method === "GET" && a === "options") return json(res, await app.options());
  // The installed app's own updates: the status, "restart to update" and "check now".
  if (a === "update" && !b) {
    if (method === "GET" && !id) return json(res, app.updates?.status() ?? { state: "unavailable" });
    if (method === "POST" && (id === "install" || id === "check")) {
      if (!app.updates) throw new HttpError(409, "Updates come with the installed app.");
      if (id === "install") {
        if (app.updates.status().state !== "ready") throw new HttpError(409, "No new version is ready yet.");
        json(res, { ok: true });
        setTimeout(() => app.updates!.install(), 300);
        return;
      }
      app.updates.check();
      return json(res, { ok: true });
    }
  }
  if (method === "GET" && a === "settings") return json(res, await app.settingsView());
  if (method === "POST" && a === "settings") return json(res, await app.updateSettings(await body(req)));
  if (method === "POST" && a === "uploads") return json(res, await app.upload(req.headers["x-file-name"]?.toString() ?? "file", req.headers["content-type"]?.toString() ?? "", await raw(req, UPLOAD_LIMIT)));
  if (method === "GET" && a === "events" && !id) return streamList(app, req, res);
  if (a === "skills") {
    if (method === "GET" && !id) return json(res, await app.skillsView());
    if (method === "POST" && !id) return json(res, await app.addSkill(await body(req)), 201);
    if (method === "POST" && id === "upload" && !b) return json(res, await app.uploadSkill(req.headers["x-file-name"]?.toString() ?? "SKILL.md", await raw(req, SKILL_UPLOAD_LIMIT), url.searchParams.get("use")), 201);
    if (method === "POST" && id && b === "use") {
      await app.skillManager.setUse(id, UseList.parse((await body(req) as { use?: unknown }).use));
      return json(res, { ok: true });
    }
    if (method === "POST" && id && b === "default") {
      await app.setSkillDefault(id, z.object({ on: z.boolean() }).parse(await body(req)).on);
      return json(res, { ok: true });
    }
    if (method === "DELETE" && id && !b) {
      await app.removeSkill(id);
      return json(res, { ok: true });
    }
  }
  if (method === "GET" && a === "styles" && id && b === "thumbnail") {
    let file: string;
    try {
      file = await app.styleThumbnail(id);
    } catch {
      throw new HttpError(404, "That look has no thumbnail.");
    }
    // Only files inside SYRA Studio's own style libraries (synced and bundled) are served.
    const roots = [join(dirname(app.paths.studioTokenFile), "style-library"), join(dirname(app.paths.studioExe), "resources", "library", "styles")];
    if (!roots.some((r) => isInside(r, file))) throw new HttpError(403, "That path isn't allowed.");
    return sendFile(file, "image/jpeg", req, res, "max-age=86400");
  }

  // Bulk production (docs/03-bulk-production.md).
  if (method === "GET" && a === "bulk" && !id) return json(res, app.bulkOptions());
  if (method === "POST" && a === "pick-folders" && !id) {
    if (!app.pickFolders) throw new HttpError(501, "Choosing a folder needs the desktop app. Paste the folder's path instead.");
    return json(res, { folders: await app.pickFolders() });
  }
  if (a === "courses") {
    if (method === "GET" && !id) return json(res, app.coursesView());
    if (method === "POST" && id === "scan" && !b) return json(res, { courses: await app.scanCourses(await body(req)) });
    if (method === "POST" && id === "scan-voices" && !b) return json(res, await app.scanVoices(await body(req)));
    if (method === "GET" && id && !b) {
      const course = app.courses.get(id);
      if (!course) throw new HttpError(404, "There is no course with that id.");
      return json(res, course);
    }
    if (id && method === "POST" && (b === "pause" || b === "resume" || b === "retry") && !sub) {
      if (!app.courses.get(id)) throw new HttpError(404, "There is no course with that id.");
      if (b === "pause") await app.engine.pause(id);
      else if (b === "resume") await app.engine.resume(id);
      else return json(res, { retried: await app.engine.retry(id) });
      return json(res, { ok: true });
    }
    // The course page's live side: who works on it, what happened, the choices made.
    if (id && method === "GET" && b === "activity" && !sub) {
      const view = await app.courseActivity(id);
      if (!view) throw new HttpError(404, "There is no course with that id.");
      return json(res, view);
    }
    if (id && method === "POST" && b === "open-in-studio" && !sub) {
      if (!app.courses.get(id)) throw new HttpError(404, "There is no course with that id.");
      await app.openCourseInStudio(id);
      return json(res, { ok: true });
    }
    // A lesson's narration, for the team to listen to before the lesson goes into SYRA Studio.
    if (id && method === "GET" && b === "voice" && sub) {
      const rel = app.courses.get(id)?.lessons.find((l) => String(l.n) === sub)?.voiceFile;
      const file = rel ? join(app.courses.dir(id), rel) : undefined;
      if (!file || !isInside(app.settings.get().coursesFolder, file)) throw new HttpError(404, "That lesson has no narration yet.");
      return sendFile(file, extname(file).toLowerCase() === ".mp3" ? "audio/mpeg" : "audio/wav", req, res);
    }
    // The team's answer: "Sounds good" ({ok: true}; for every lesson waiting when no lesson is given) or
    // "Record it again" ({redo: "what to change"}).
    if (id && method === "POST" && b === "voice") {
      if (!app.courses.get(id)) throw new HttpError(404, "There is no course with that id.");
      const answer = z.union([z.object({ ok: z.literal(true) }), z.object({ redo: z.string().trim().min(1, "Say what to change.").max(1000) })]).parse(await body(req));
      const n = sub ? z.coerce.number().int().min(1).parse(sub) : undefined;
      if ("redo" in answer) {
        if (n === undefined) throw new HttpError(400, "Choose the lesson to record again.");
        await app.engine.redoVoice(id, n, answer.redo);
        return json(res, { ok: true });
      }
      return json(res, { approved: await app.engine.approveVoice(id, n) });
    }
    // The master session's checkpoints (docs/04 §3): the frame's stills and the sample's video, then the team's answer.
    if (id && method === "GET" && b === "frame" && sub) {
      const rel = app.courses.get(id)?.frame?.stills?.[Number(sub) - 1];
      const file = rel ? join(app.courses.dir(id), rel) : undefined;
      if (!file || !isInside(app.settings.get().coursesFolder, file)) throw new HttpError(404, "There is no such still of the course frame.");
      return sendFile(file, extname(file).toLowerCase() === ".jpg" ? "image/jpeg" : "image/png", req, res);
    }
    if (id && method === "GET" && b === "sample" && !sub) {
      const rel = app.courses.get(id)?.sample?.video;
      const file = rel ? join(app.courses.dir(id), rel) : undefined;
      if (!file || !isInside(app.settings.get().coursesFolder, file)) throw new HttpError(404, "The sample isn't rendered yet.");
      return sendFile(file, "video/mp4", req, res);
    }
    if (id && method === "POST" && b === "checkpoint" && sub) {
      if (!app.courses.get(id)) throw new HttpError(404, "There is no course with that id.");
      await app.answerCheckpoint(id, sub, await body(req));
      return json(res, { ok: true });
    }
    // A finished lesson's video, played in the app (only files in the courses folder).
    if (id && method === "GET" && b === "video" && sub) {
      const file = app.courses.get(id)?.lessons.find((l) => String(l.n) === sub)?.videoFile;
      if (!file || !isInside(app.settings.get().coursesFolder, file)) throw new HttpError(404, "That lesson has no video yet.");
      return sendFile(file, "video/mp4", req, res);
    }
  }
  if (a === "workers" && !id) {
    if (method === "GET") return json(res, app.workers.view());
    if (method === "POST") return json(res, await app.setWorkers(await body(req)));
  }
  if (method === "POST" && a === "batches" && !id) return json(res, { batch: await app.createBatch(await body(req)) }, 201);
  if (a === "themes") {
    if (method === "POST" && !id) return json(res, await app.saveTheme(await body(req)), 201);
    if (method === "DELETE" && id && !b) return (await app.removeTheme(id), json(res, { ok: true }));
  }

  if (a === "productions") {
    if (!id) {
      if (method === "GET") return json(res, app.store.summaries());
      if (method === "POST") {
        const reqBody = NewProduction.parse(await body(req)) as NewProductionRequest;
        return json(res, { id: await app.createProduction(reqBody) }, 201);
      }
    }
    if (id) {
      const p = app.store.get(id);
      if (!p) throw new HttpError(404, "There is no production with that id.");
      if (method === "GET" && !b) return json(res, p);
      if (method === "GET" && b === "events") return streamProduction(app, id, req, res);
      if (method === "GET" && b === "files" && sub) return serveAsset(app, id, sub, req, res);
      if (method === "POST") {
        let cmd: Command | undefined;
        if (b === "pause" || b === "resume" || b === "cancel" || b === "render") cmd = { type: b };
        else if (b === "open-in-studio") cmd = { type: "open_in_studio" };
        else if (b === "approvals" && sub) cmd = { type: "resolve_approval", approvalId: sub, ...ApprovalBody.parse(await body(req)) };
        else if (b === "instructions") cmd = { type: "change_instructions", ...TextBody.parse(await body(req)) };
        else if (b === "tasks" && sub && c === "retry") cmd = { type: "retry_task", taskId: sub };
        else if (b === "tasks" && sub && c === "regenerate") cmd = { type: "regenerate_task", taskId: sub, ...NoteBody.parse(await body(req)) };
        if (cmd) {
          await app.tracker.command(id, cmd);
          return json(res, { ok: true });
        }
      }
    }
  }
  throw new HttpError(404, "Unknown request.");
}

// ---------------------------------------------------------------- SSE

function sseHead(res: ServerResponse) {
  res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.write("retry: 2000\n\n");
  const beat = setInterval(() => res.write(": keep-alive\n\n"), 25_000);
  res.on("close", () => clearInterval(beat));
}

/** Snapshot first (or only the missed events after Last-Event-ID), then every new event. */
function streamProduction(app: App, id: string, req: IncomingMessage, res: ServerResponse) {
  sseHead(res);
  const last = Number(req.headers["last-event-id"] ?? new URL(req.url ?? "", "http://x").searchParams.get("after") ?? NaN);
  const p = app.store.get(id)!;
  const send = (e: FlowEvent) => res.write(`id: ${e.seq}\ndata: ${JSON.stringify(e)}\n\n`);
  if (Number.isFinite(last) && last > 0 && last <= p.seq) {
    for (const e of app.store.eventsAfter(id, last)) send(e);
  } else {
    res.write(`event: snapshot\nid: ${p.seq}\ndata: ${JSON.stringify(p)}\n\n`);
  }
  const off = app.store.subscribe(id, (e) => send(e));
  res.on("close", off);
}

/** The recent-productions list, re-sent (at most every 500 ms) when any production changes. */
function streamList(app: App, _req: IncomingMessage, res: ServerResponse) {
  sseHead(res);
  const send = () => res.write(`event: list\ndata: ${JSON.stringify(app.store.summaries())}\n\n`);
  send();
  let timer: NodeJS.Timeout | null = null;
  const off = app.store.subscribeAll(() => {
    timer ??= setTimeout(() => {
      timer = null;
      send();
    }, 500);
  });
  res.on("close", () => {
    off();
    if (timer) clearTimeout(timer);
  });
}

// ---------------------------------------------------------------- files

async function serveAsset(app: App, id: string, assetId: string, req: IncomingMessage, res: ServerResponse) {
  const p = app.store.get(id)!;
  const a = p.assets.find((x) => x.id === assetId);
  if (!a?.file) throw new HttpError(404, "That file isn't here.");
  const dir = app.store.assetsDir(id);
  const file = resolve(dir, a.file);
  if (!isInside(dir, file)) throw new HttpError(403, "That path isn't allowed.");
  return sendFile(file, a.mime, req, res);
}

async function serveWeb(app: App, path: string, res: ServerResponse) {
  const root = app.paths.webDist;
  let file = resolve(join(root, path === "/" ? "index.html" : path));
  if (!isInside(root, file)) throw new HttpError(403, "That path isn't allowed.");
  try {
    if (!(await stat(file)).isFile()) file = join(root, "index.html");
  } catch {
    file = join(root, "index.html");
  }
  try {
    await stat(file);
  } catch {
    res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("The interface isn't built yet. Run `npm run build` in product/, or use `npm run dev` and open http://127.0.0.1:5317.");
    return;
  }
  return sendFile(file, MIME[extname(file).toLowerCase()] ?? "application/octet-stream", undefined, res);
}

/** Streams a file, with byte ranges so audio and video can seek. */
async function sendFile(file: string, mime: string, req: IncomingMessage | undefined, res: ServerResponse, cache = "no-cache") {
  const size = (await stat(file)).size;
  const range = req?.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
  const headers = { "Content-Type": mime, "Accept-Ranges": "bytes", "Cache-Control": cache, "X-Content-Type-Options": "nosniff" };
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end || start >= size) {
      res.writeHead(416, { "Content-Range": `bytes */${size}` });
      return res.end();
    }
    res.writeHead(206, { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": end - start + 1 });
    createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { ...headers, "Content-Length": size });
  createReadStream(file).pipe(res);
}

// ---------------------------------------------------------------- helpers

function raw(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((ok, bad) => {
    const parts: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        bad(new HttpError(413, "That is too large."));
        req.destroy();
        return;
      }
      parts.push(c);
    });
    req.on("end", () => ok(Buffer.concat(parts)));
    req.on("error", bad);
  });
}

async function body(req: IncomingMessage): Promise<unknown> {
  const text = (await raw(req, JSON_LIMIT)).toString("utf8");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "That request isn't valid JSON.");
  }
}

function json(res: ServerResponse, value: unknown, status = 200) {
  const text = JSON.stringify(value);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(text);
}

function fail(res: ServerResponse, e: unknown) {
  if (res.headersSent) return res.end();
  if (e instanceof z.ZodError) return json(res, { error: e.issues[0]?.message ?? "That request isn't valid." }, 400);
  if (e instanceof HttpError) return json(res, { error: e.message }, e.status);
  if (e instanceof FlowError) return json(res, { error: e.message }, 409);
  if (e instanceof SkillError) return json(res, { error: e.message }, 400);
  if (e instanceof WorkError) return json(res, { error: e.message }, 409);
  console.error("[http]", e);
  json(res, { error: "Something went wrong on the Flow Server. The details are in its log." }, 500);
}
