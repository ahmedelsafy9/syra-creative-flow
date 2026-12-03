// Connect Codex and Antigravity to SYRA Creative Flow with one click (owner, 2026-12-03), like the start-up setup does
// for Claude Code. Neither has a command that takes a header, so the app writes their own config files:
//   - Codex: ~/.codex/config.toml, a [mcp_servers.syra-creative-flow] table with url and http_headers;
//   - Antigravity: ~/.gemini/config/mcp_config.json (and ~/.gemini/antigravity/mcp_config.json when that one exists),
//     an mcpServers entry with serverUrl and headers.
// Only our own entry is added or replaced; everything else in the files stays exactly as it was. A file the app can't
// read (Antigravity's JSON broken by hand) is left alone, with the reason.

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const SERVER_NAME = "syra-creative-flow";
export type AgentId = "codex" | "antigravity";

export interface AgentConnection {
  agent: AgentId;
  /** The agent's folder exists on this PC (it has been installed and opened once). */
  installed: boolean;
  /** Its config has SYRA Creative Flow with this app's address and token now. */
  connected: boolean;
  files: string[];
}

export interface ConnectResult extends AgentConnection {
  result: "added" | "updated" | "ok";
}

const codexFile = (home: string) => join(home, ".codex", "config.toml");
const antigravityFiles = (home: string) => {
  const legacy = join(home, ".gemini", "antigravity", "mcp_config.json");
  return [join(home, ".gemini", "config", "mcp_config.json"), ...(existsSync(legacy) ? [legacy] : [])];
};

const read = async (f: string) => {
  try {
    return await readFile(f, "utf8");
  } catch {
    return "";
  }
};
const write = async (f: string, text: string) => {
  await mkdir(dirname(f), { recursive: true });
  await writeFile(f, text, "utf8"); // UTF-8 without a BOM: both agents read it as is
};

// ------------------------------------------------------------------------------------------------ Codex (TOML)

const TABLE = new RegExp(`^\\s*\\[\\s*mcp_servers\\s*\\.\\s*(?:${SERVER_NAME}|"${SERVER_NAME}")\\s*(?:\\.[^\\]]*)?\\]\\s*(#.*)?$`);
const ANY_TABLE = /^\s*\[/;

/** The config with our table (and its sub-tables) taken out, and whether it had one. */
function withoutOurs(toml: string): { rest: string[]; had: string[] } {
  const rest: string[] = [];
  const had: string[] = [];
  let inside = false;
  for (const line of toml.split(/\r?\n/)) {
    if (ANY_TABLE.test(line)) inside = TABLE.test(line);
    (inside ? had : rest).push(line);
  }
  return { rest, had };
}

const codexBlock = (url: string, token: string) => [`[mcp_servers.${SERVER_NAME}]`, `url = "${url}"`, `http_headers = { Authorization = "Bearer ${token}" }`];

export async function connectCodex(o: { url: string; token: string; home?: string }): Promise<ConnectResult> {
  const home = o.home ?? homedir();
  const f = codexFile(home);
  const installed = existsSync(join(home, ".codex"));
  const text = await read(f);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const { rest, had } = withoutOurs(text);
  const block = codexBlock(o.url, o.token);
  const same = had.filter((l) => l.trim()).join("\n") === block.join("\n");
  if (!same) {
    while (rest.length && !rest.at(-1)!.trim()) rest.pop();
    await write(f, [...rest, ...(rest.length ? [""] : []), ...block, ""].join(eol));
  }
  return { agent: "codex", installed, connected: true, files: [f], result: same ? "ok" : had.length ? "updated" : "added" };
}

async function codexConnected(home: string, url: string, token: string): Promise<boolean> {
  return withoutOurs(await read(codexFile(home))).had.filter((l) => l.trim()).join("\n") === codexBlock(url, token).join("\n");
}

// ------------------------------------------------------------------------------------------------ Antigravity (JSON)

interface Entry {
  serverUrl?: string;
  headers?: Record<string, string>;
}

const parse = (text: string, f: string): { mcpServers?: Record<string, unknown> } & Record<string, unknown> => {
  if (!text.trim()) return {};
  try {
    const j = JSON.parse(text.replace(/^﻿/, "")) as unknown;
    if (j && typeof j === "object" && !Array.isArray(j)) return j as Record<string, unknown>;
  } catch {
    /* below */
  }
  throw new Error(`Antigravity's ${f} isn't valid JSON, so the app left it alone. Fix it (or empty it) and click Connect again.`);
};

const isOurs = (e: unknown, url: string, token: string) => (e as Entry | undefined)?.serverUrl === url && (e as Entry).headers?.Authorization === `Bearer ${token}`;

export async function connectAntigravity(o: { url: string; token: string; home?: string }): Promise<ConnectResult> {
  const home = o.home ?? homedir();
  const files = antigravityFiles(home);
  const installed = existsSync(join(home, ".gemini", "antigravity"));
  // Read every file first: a broken one stops the click before anything is written.
  const configs = await Promise.all(files.map(async (f) => ({ f, j: parse(await read(f), f) })));
  let result: ConnectResult["result"] = "ok";
  for (const { f, j } of configs) {
    const servers = (j.mcpServers && typeof j.mcpServers === "object" ? j.mcpServers : {}) as Record<string, unknown>;
    if (isOurs(servers[SERVER_NAME], o.url, o.token)) continue;
    if (result === "ok") result = servers[SERVER_NAME] ? "updated" : "added";
    servers[SERVER_NAME] = { serverUrl: o.url, headers: { Authorization: `Bearer ${o.token}` } };
    await write(f, `${JSON.stringify({ ...j, mcpServers: servers }, null, 2)}\n`);
  }
  return { agent: "antigravity", installed, connected: true, files, result };
}

async function antigravityConnected(home: string, url: string, token: string): Promise<boolean> {
  const f = antigravityFiles(home)[0]!;
  try {
    return isOurs(parse(await read(f), f).mcpServers?.[SERVER_NAME], url, token);
  } catch {
    return false;
  }
}

/** Whether each agent is on this PC and connected to this app now (Settings). */
export async function agentConnections(o: { url: string; token: string; home?: string }): Promise<AgentConnection[]> {
  const home = o.home ?? homedir();
  return [
    { agent: "codex", installed: existsSync(join(home, ".codex")), connected: await codexConnected(home, o.url, o.token), files: [codexFile(home)] },
    { agent: "antigravity", installed: existsSync(join(home, ".gemini", "antigravity")), connected: await antigravityConnected(home, o.url, o.token), files: antigravityFiles(home) },
  ];
}
