// The SYRA Studio client: an MCP client of the server SYRA Studio already runs (docs/01-architecture.md §8).
// Studio is never changed. Lessons kept from Creative OS's adapter (src/gateway/adapters/studio.mjs):
//   - Studio listens on 127.0.0.1:3820 and moves to 3821–3830 when that port is busy.
//   - Its bearer token is read from %APPDATA%\SYRA Studio\mcp-token at runtime and never logged or stored.
//   - The contract version is checked ("0" today) and the tools we rely on must exist.
//   - Edits are never retried blindly: Studio may have applied one before a connection dropped.

import { readFile } from "node:fs/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export const SUPPORTED_CONTRACTS = ["0"];
const FIRST_PORT = 3820;
const PORTS = 11;
/** Studio's own longest wait is 600 s (import_media); frames take up to 300 s. */
const CALL_TIMEOUT_MS = 660_000;

/** Tools the production depends on. A Studio without them is reported as needing an update. */
export const REQUIRED_TOOLS = [
  "get_app_info", "list_open_projects", "get_project", "create_project", "open_project", "import_media", "list_media",
  "write_file", "add_clip", "begin_task", "end_task", "begin_group", "end_group", "lint", "render_frame",
  "contact_sheet", "render", "job_status", "transcribe", "get_transcript", "list_styles", "get_style", "get_style_picks",
];

export type StudioState = "unknown" | "connected" | "not_running" | "needs_update" | "unauthorized";

export class StudioError extends Error {
  constructor(
    readonly code: "not_running" | "needs_update" | "unauthorized" | "refused" | "connection_lost" | "taken_over",
    message: string,
  ) {
    super(message);
  }
}

export interface StudioResult {
  /** The first text block, parsed as JSON when it is JSON. */
  json: any;
  text: string;
  images: { data: string; mimeType: string }[];
}

export interface StudioInfo {
  version: string;
  contractVersion: string;
  hyperframes?: string;
  tools: string[];
}

export class StudioClient {
  state: StudioState = "unknown";
  info: StudioInfo | null = null;
  lastError: string | null = null;
  /** +1 each time Studio answers again after being unreachable: its job ids do not survive a restart. */
  epoch = 0;
  private client: Client | null = null;
  private connecting: Promise<StudioState> | null = null;
  private lastAttempt = 0;
  private readonly listeners = new Set<(s: StudioState) => void>();

  constructor(private readonly tokenFile: string) {}

  onState(l: (s: StudioState) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private setState(s: StudioState, error: string | null = null) {
    const changed = s !== this.state;
    if (s === "connected" && this.state !== "connected") this.epoch++;
    this.state = s;
    this.lastError = error;
    if (changed) for (const l of this.listeners) l(s);
  }

  /** Connects if needed. Never throws; returns the state. One attempt at a time. */
  connect(): Promise<StudioState> {
    this.connecting ??= this.connectOnce().finally(() => (this.connecting = null));
    return this.connecting;
  }

  private async connectOnce(): Promise<StudioState> {
    this.lastAttempt = Date.now();
    let token: string;
    try {
      token = (await readFile(this.tokenFile, "utf8")).trim();
    } catch {
      this.setState("not_running", "SYRA Studio's connection token wasn't found. Is SYRA Studio installed?");
      return this.state;
    }
    let refused = false;
    for (let port = FIRST_PORT; port < FIRST_PORT + PORTS; port++) {
      const client = new Client({ name: "syra-creative-flow", version: "0.1.0" });
      const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      });
      try {
        await client.connect(transport, { timeout: 8_000 });
        if (client.getServerVersion()?.name !== "syra-studio") {
          await client.close().catch(() => {});
          continue;
        }
        const raw = await client.callTool({ name: "get_app_info", arguments: {} }, undefined, { timeout: 15_000 });
        const info = parse(raw).json ?? {};
        const contract = String(info.contractVersion ?? "");
        const tools: string[] = Array.isArray(info.tools) ? info.tools : [];
        this.info = { version: String(info.version ?? "?"), contractVersion: contract, hyperframes: info.hyperframes, tools };
        const missing = REQUIRED_TOOLS.filter((t) => !tools.includes(t));
        if (!SUPPORTED_CONTRACTS.includes(contract) || missing.length) {
          await client.close().catch(() => {});
          this.setState(
            "needs_update",
            !SUPPORTED_CONTRACTS.includes(contract)
              ? `SYRA Studio ${this.info.version} speaks contract "${contract}"; this version of SYRA Creative Flow needs ${SUPPORTED_CONTRACTS.join(" or ")}.`
              : `SYRA Studio ${this.info.version} is missing tools SYRA Creative Flow needs: ${missing.join(", ")}.`,
          );
          return this.state;
        }
        this.client = client;
        this.setState("connected");
        return this.state;
      } catch (e) {
        const msg = String((e as Error).message ?? e);
        if (/\b401\b|\b403\b|unauthori/i.test(msg)) refused = true;
        await client.close().catch(() => {});
      }
    }
    this.client = null;
    this.setState(refused ? "unauthorized" : "not_running", refused ? "SYRA Studio refused the connection token. Restart SYRA Studio and try again." : "SYRA Studio isn't open.");
    return this.state;
  }

  /** Throws a StudioError unless connected (reconnecting at most every 2 s). */
  async ensure(): Promise<Client> {
    if (this.connecting) await this.connecting;
    if (this.client && this.state === "connected") return this.client;
    if (Date.now() - this.lastAttempt > 2_000 || this.state === "unknown") await this.connect();
    if (this.client && this.state === "connected") return this.client;
    throw new StudioError(this.state === "connected" || this.state === "unknown" ? "not_running" : this.state, this.lastError ?? "SYRA Studio isn't open.");
  }

  /**
   * One Studio tool call. Studio's refusals become StudioError("refused") with Studio's own words; a dropped connection
   * becomes StudioError("connection_lost") and is never retried here.
   */
  async call(name: string, args: Record<string, unknown> = {}, timeoutMs = CALL_TIMEOUT_MS): Promise<StudioResult> {
    const client = await this.ensure();
    let raw: unknown;
    try {
      raw = await client.callTool({ name, arguments: args }, undefined, { timeout: timeoutMs, resetTimeoutOnProgress: true });
    } catch (e) {
      const msg = String((e as Error).message ?? e);
      if (/fetch failed|ECONNREFUSED|ECONNRESET|socket|network|terminated/i.test(msg)) {
        this.client = null;
        this.setState("not_running", "SYRA Studio stopped answering.");
        throw new StudioError("connection_lost", `SYRA Studio stopped answering during ${name}. If it was an edit, check the project before repeating it.`);
      }
      throw new StudioError("refused", `SYRA Studio could not do ${name}: ${msg}`);
    }
    const r = raw as { isError?: boolean; content?: unknown[] };
    const result = parse(raw);
    if (r.isError) throw new StudioError("refused", result.text || `SYRA Studio refused ${name}.`);
    if (result.json && typeof result.json === "object" && result.json.status === "interrupted_by_user") {
      throw new StudioError("taken_over", "You took over in SYRA Studio.");
    }
    return result;
  }

  async close(): Promise<void> {
    await this.client?.close().catch(() => {});
    this.client = null;
  }
}

function parse(raw: unknown): StudioResult {
  const content = ((raw as { content?: unknown[] })?.content ?? []) as { type: string; text?: string; data?: string; mimeType?: string }[];
  const text = content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
  let json: any = undefined;
  const first = content.find((c) => c.type === "text")?.text;
  if (first) {
    try {
      json = JSON.parse(first);
    } catch {
      json = undefined;
    }
  }
  const images = content.filter((c) => c.type === "image" && c.data).map((c) => ({ data: c.data!, mimeType: c.mimeType ?? "image/jpeg" }));
  return { json, text, images };
}
