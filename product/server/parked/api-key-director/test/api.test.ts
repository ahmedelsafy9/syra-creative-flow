// The application API over real HTTP: creating a production, the snapshot, the SSE stream with Last-Event-ID replay,
// commands, file serving, and the local-only protections.

import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import { startHttp } from "../src/api/http.ts";
import type { App } from "../src/app.ts";
import { message, ScriptedModel, toolUse } from "./helpers/fakes.ts";
import { makeApp, until } from "./helpers/harness.ts";

let app: App;
let server: Server;
let base: string;

beforeAll(async () => {
  // A Director that only reports, so productions stay quietly in their first task.
  const model = new ScriptedModel({ analyze_script: () => message([toolUse("report", { text: "Reading" })]) });
  ({ app } = await makeApp(model));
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

  it("creates a production and returns its snapshot", async () => {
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
    await until(app, id, (p) => p.activity.length > 0);
    const first = await sse(`/api/productions/${id}/events`, 1);
    expect(first[0]!.event).toBe("snapshot");
    const seq = Number(first[0]!.id);
    expect(first[0]!.data.seq).toBe(seq);

    await app.engine.command(id, { type: "change_instructions", text: "خليه أقصر" });
    const missed = await sse(`/api/productions/${id}/events`, 2, { "Last-Event-ID": String(seq) });
    expect(missed.every((m) => m.event === "message")).toBe(true);
    expect(missed[0]!.data.seq).toBe(seq + 1);
    expect(missed.map((m) => m.data.type)).toContain("instructions.changed");
  });

  it("takes commands", async () => {
    let r = await fetch(`${base}/api/productions/${id}/pause`, { method: "POST" });
    expect(r.status).toBe(200);
    expect(app.store.get(id)!.status).toBe("paused");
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
});
