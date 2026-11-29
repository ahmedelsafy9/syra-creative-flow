// Starts the Flow Server: the app, its HTTP API and the MCP endpoint. Used by main.ts (npm run dev / npm start) and by
// the desktop app (desktop/), which runs it inside its own process.

import type { Server } from "node:http";
import { startHttp } from "./api/http.ts";
import { App, type AppOptions, type AppUpdates } from "./app.ts";
import { defaultPaths, type Paths } from "./config/paths.ts";

export interface RunningFlow {
  app: App;
  server: Server;
  port: number;
  url: string;
  stop(): Promise<void>;
}

export async function startFlowServer(o: { paths?: Paths; port?: number; log?: (line: string) => void; pickFolders?: () => Promise<string[]>; updates?: AppUpdates; setup?: AppOptions["setup"] } = {}): Promise<RunningFlow> {
  const log = o.log ?? ((l: string) => console.log(l));
  const app = new App({ paths: o.paths ?? defaultPaths(), pickFolders: o.pickFolders, updates: o.updates, setup: o.setup });
  await app.init();
  const port = o.port ?? Number(process.env.SYRA_FLOW_PORT ?? app.settings.get().port);
  const server = await startHttp(app, port);
  const url = `http://127.0.0.1:${port}`;
  // Bulk production: queued courses start, and work in flight when the server stopped carries on; the app starts
  // Claude workers itself while creative work waits.
  app.serverPort = port;
  await app.engine.start();
  app.workers.start();
  // The installed app sets up the user's Claude (skills, MCP servers) in the background.
  void app.runSetup(port).catch((e) => log(`Setup didn't finish: ${(e as Error).message}`));

  // Studio may take a while to answer; don't hold the start up for it.
  void app.studio.connect().then((studio) => {
    log(`  SYRA Studio: ${studio === "connected" ? `connected (${app.studio.info?.version})` : app.studio.lastError}`);
  });
  log(`SYRA Creative Flow is running: app ${url}  ·  MCP ${url}/mcp`);
  log(`  productions: ${app.settings.get().productionsFolder}`);
  log(`  skills: ${app.skills.all().length} loaded${app.skills.problems.length ? `, ${app.skills.problems.length} with problems` : ""}`);
  log(`  connect Claude once (Settings in the app shows this too):`);
  log(`    ${app.connectCommand()}`);

  return {
    app,
    server,
    port,
    url,
    stop: async () => {
      app.workers.stop();
      app.engine.stop();
      await new Promise<void>((ok) => {
        server.closeAllConnections?.();
        server.close(() => ok());
      });
      await app.studio.close().catch(() => {});
    },
  };
}
