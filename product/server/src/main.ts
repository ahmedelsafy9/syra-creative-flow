// SYRA Creative Flow · Flow Server. Run: npm run dev (with the app) or npm start (serves the built app).
// The desktop app (desktop/) starts the same server inside its own window. Claude is the Director: it connects to this
// server's MCP endpoint (see the command printed below).

import { startFlowServer } from "./run.ts";

const flow = await startFlowServer();

const stop = () => {
  void flow.stop().finally(() => process.exit(0));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
