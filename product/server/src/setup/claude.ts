// What the user's Claude needs to work with SYRA Creative Flow, set up by the app itself on every start:
//   - the SYRA Creative Flow MCP server (this app, with its local token), so "make this video" works in any chat;
//   - the Google Flow MCP server (google-flow), shipped with the app and run by the app's own Node, for realistic
//     scenes. Each user still signs in to Google Flow themselves, in Flow's own Chrome window.
// It uses Claude Code's own CLI (`claude mcp add --scope user`), and changes nothing that is already right: a server the
// user registered differently is left alone, except ours when its address or token is out of date.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export const FLOW_SERVER = "syra-creative-flow";
export const GOOGLE_FLOW = "google-flow";

/** Where Claude Code's CLI is: the path set in Settings, or where its installer puts it. */
export function findClaude(setPath?: string): string | undefined {
  const exe = process.platform === "win32" ? "claude.exe" : "claude";
  return [setPath, join(homedir(), ".claude", "bin", exe), join(homedir(), ".local", "bin", exe)].filter(Boolean).find((p) => existsSync(p!)) as string | undefined;
}

export interface ClaudeSetupResult {
  claude: "found" | "missing";
  /** What was done for each server: added, updated, already set, left (the user's own), skipped (nothing to add). */
  flow: "added" | "updated" | "ok" | "skipped" | "failed";
  googleFlow: "added" | "ok" | "left" | "skipped" | "failed";
  problems: string[];
}

interface McpEntry {
  type?: string;
  url?: string;
  command?: string;
  args?: string[];
  headers?: Record<string, string>;
}

async function userServers(): Promise<Record<string, McpEntry>> {
  try {
    return ((JSON.parse(await readFile(join(homedir(), ".claude.json"), "utf8")) as { mcpServers?: Record<string, McpEntry> }).mcpServers ?? {}) as Record<string, McpEntry>;
  } catch {
    return {};
  }
}

export async function setupClaude(o: {
  claudeExe?: string;
  /** This app's MCP address and local token. */
  url: string;
  token: string;
  /** How to start the shipped Google Flow MCP (absent: nothing to add). */
  googleFlow?: { command: string; args: string[]; env?: Record<string, string> };
  /** Tests replace the CLI. */
  exec?: (exe: string, args: string[]) => Promise<void>;
  servers?: () => Promise<Record<string, McpEntry>>;
}): Promise<ClaudeSetupResult> {
  const result: ClaudeSetupResult = { claude: o.claudeExe ? "found" : "missing", flow: "skipped", googleFlow: "skipped", problems: [] };
  if (!o.claudeExe) return result;
  const cli = o.exec ?? (async (exe: string, args: string[]) => void (await run(exe, args, { windowsHide: true, timeout: 90_000, cwd: homedir() })));
  const servers = await (o.servers ?? userServers)();

  // SYRA Creative Flow: added, or updated when its address or token changed (a reinstall, another port).
  const mine = servers[FLOW_SERVER];
  const auth = `Bearer ${o.token}`;
  const current = mine?.url === `${o.url}/mcp` && Object.values(mine.headers ?? {}).includes(auth);
  if (current) result.flow = "ok";
  else {
    try {
      if (mine) await cli(o.claudeExe, ["mcp", "remove", FLOW_SERVER, "--scope", "user"]);
      await cli(o.claudeExe, ["mcp", "add", "--scope", "user", "--transport", "http", FLOW_SERVER, `${o.url}/mcp`, "--header", `Authorization: ${auth}`]);
      result.flow = mine ? "updated" : "added";
    } catch (e) {
      result.flow = "failed";
      result.problems.push(`Connecting Claude to SYRA Creative Flow: ${(e as Error).message.split("\n")[0]}`);
    }
  }

  // Google Flow: only when the user has none (theirs, set up another way, is never replaced).
  if (o.googleFlow) {
    if (servers[GOOGLE_FLOW]) result.googleFlow = "left";
    else {
      try {
        const env = Object.entries(o.googleFlow.env ?? {}).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
        await cli(o.claudeExe, ["mcp", "add", "--scope", "user", ...env, GOOGLE_FLOW, "--", o.googleFlow.command, ...o.googleFlow.args]);
        result.googleFlow = "added";
      } catch (e) {
        result.googleFlow = "failed";
        result.problems.push(`Connecting Claude to Google Flow: ${(e as Error).message.split("\n")[0]}`);
      }
    }
  }
  return result;
}
