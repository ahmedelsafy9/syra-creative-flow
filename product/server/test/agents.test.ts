// Connect Codex and Antigravity with one click (owner, 2026-12-03): the app writes only its own entry in each agent's
// config file, keeps everything else, and says when the file can't be read.

import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { agentConnections, connectAntigravity, connectCodex } from "../src/setup/agents.ts";

const URL1 = "http://127.0.0.1:4310/mcp";

describe("Connect Codex", () => {
  it("adds its table, keeps the rest of the file, and replaces only its own table later", async () => {
    const home = await mkdtemp(join(tmpdir(), "flow-agents-"));
    await mkdir(join(home, ".codex"));
    const f = join(home, ".codex", "config.toml");
    const before = 'model = "gpt-5"\r\n\r\n[mcp_servers.node_repl]\r\ncommand = "node"\r\n\r\n[mcp_servers.node_repl.env]\r\nA = "1"\r\n';
    await writeFile(f, before);
    expect((await agentConnections({ url: URL1, token: "t1", home }))[0]).toMatchObject({ agent: "codex", installed: true, connected: false });

    expect((await connectCodex({ url: URL1, token: "t1", home })).result).toBe("added");
    const one = await readFile(f, "utf8");
    expect(one.startsWith(before.trimEnd())).toBe(true);
    expect(one).toContain('\r\n[mcp_servers.syra-creative-flow]\r\nurl = "http://127.0.0.1:4310/mcp"\r\nhttp_headers = { Authorization = "Bearer t1" }\r\n');
    expect((await agentConnections({ url: URL1, token: "t1", home }))[0]!.connected).toBe(true);

    // Again with nothing changed: the file isn't touched.
    expect((await connectCodex({ url: URL1, token: "t1", home })).result).toBe("ok");
    expect(await readFile(f, "utf8")).toBe(one);

    // A new token (and an old sub-table of ours, from Codex's own `mcp add`): only ours is replaced.
    await writeFile(f, `${one}\r\n[mcp_servers.syra-creative-flow.env]\r\nX = "y"\r\n\r\n[profiles.fast]\r\nmodel = "o4"\r\n`);
    expect((await connectCodex({ url: URL1, token: "t2", home })).result).toBe("updated");
    const two = await readFile(f, "utf8");
    expect(two.match(/\[mcp_servers\.syra-creative-flow/g)).toHaveLength(1);
    expect(two).toContain('Bearer t2"');
    expect(two).not.toContain("Bearer t1");
    expect(two).toContain('[profiles.fast]\r\nmodel = "o4"');
    expect(two).toContain('[mcp_servers.node_repl.env]\r\nA = "1"');
  });

  it("makes the file when Codex has none yet", async () => {
    const home = await mkdtemp(join(tmpdir(), "flow-agents-"));
    const r = await connectCodex({ url: URL1, token: "t1", home });
    expect(r).toMatchObject({ result: "added", installed: false });
    expect(await readFile(join(home, ".codex", "config.toml"), "utf8")).toBe('[mcp_servers.syra-creative-flow]\nurl = "http://127.0.0.1:4310/mcp"\nhttp_headers = { Authorization = "Bearer t1" }\n');
  });
});

describe("Connect Antigravity", () => {
  it("adds its server beside the others, in every config file Antigravity has", async () => {
    const home = await mkdtemp(join(tmpdir(), "flow-agents-"));
    await mkdir(join(home, ".gemini", "config"), { recursive: true });
    await mkdir(join(home, ".gemini", "antigravity"), { recursive: true });
    const f = join(home, ".gemini", "config", "mcp_config.json");
    const legacy = join(home, ".gemini", "antigravity", "mcp_config.json");
    await writeFile(f, '﻿{\n  "mcpServers": { "context7": { "command": "npx", "args": ["-y", "ctx"] } },\n  "other": 1\n}');
    await writeFile(legacy, "");
    const r = await connectAntigravity({ url: URL1, token: "t1", home });
    expect(r).toMatchObject({ result: "added", installed: true, files: [f, legacy] });
    const j = JSON.parse(await readFile(f, "utf8"));
    expect(j).toEqual({ mcpServers: { context7: { command: "npx", args: ["-y", "ctx"] }, "syra-creative-flow": { serverUrl: URL1, headers: { Authorization: "Bearer t1" } } }, other: 1 });
    expect(JSON.parse(await readFile(legacy, "utf8")).mcpServers["syra-creative-flow"].serverUrl).toBe(URL1);
    expect((await readFile(f))[0]).toBe(0x7b); // no BOM
    expect((await connectAntigravity({ url: URL1, token: "t1", home })).result).toBe("ok");
    expect((await connectAntigravity({ url: URL1, token: "t2", home })).result).toBe("updated");
    expect((await agentConnections({ url: URL1, token: "t2", home }))[1]).toMatchObject({ agent: "antigravity", connected: true });
  });

  it("leaves a config it can't read alone, and says so", async () => {
    const home = await mkdtemp(join(tmpdir(), "flow-agents-"));
    await mkdir(join(home, ".gemini", "config"), { recursive: true });
    const f = join(home, ".gemini", "config", "mcp_config.json");
    await writeFile(f, '{ "mcpServers": { ');
    await expect(connectAntigravity({ url: URL1, token: "t1", home })).rejects.toThrow(/isn't valid JSON, so the app left it alone/);
    expect(await readFile(f, "utf8")).toBe('{ "mcpServers": { ');
  });
});
