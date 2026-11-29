#!/usr/bin/env node
// Starts flow-mcp's Flow driver with no panel: it owns the Flow Chrome window and the job queue and listens on
// 127.0.0.1 for the autopilot, and never opens Flow Studio. If Claude's or Antigravity's own flow MCP server is already running,
// that process owns Flow and this one exits at once.
// Usage: node flow_owner.mjs <flow-mcp folder>
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: node flow_owner.mjs <flow-mcp folder>");
  process.exit(2);
}
const load = (f) => import(pathToFileURL(join(dir, "dist", f)).href);
const { LocalCore } = await load("core.js");
const { startServer, PORT } = await load("server.js");
const role = await startServer(new LocalCore());
if (role === "none") {
  console.error(`Port ${PORT} is used by another program. Set FLOW_MCP_PORT to a free port.`);
  process.exit(1);
}
if (role === "client") {
  console.log(`flow-mcp already runs on 127.0.0.1:${PORT}; using that one.`);
  process.exit(0);
}
console.log(`flow-mcp driving Flow, listening on 127.0.0.1:${PORT} (no panel)`);
