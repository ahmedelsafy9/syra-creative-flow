// npm run dev: the Flow Server (127.0.0.1:4310, restarts on change) and the UI (http://127.0.0.1:5317) together.
import { spawn } from "node:child_process";

const run = (name, args) => {
  // One command string (no separate args) so Windows' shell gets exactly this, nothing concatenated from outside.
  const p = spawn(`npm ${args.join(" ")}`, { stdio: ["ignore", "pipe", "pipe"], shell: true });
  const tag = (s) => s.toString().split(/\r?\n/).filter(Boolean).map((l) => `[${name}] ${l}`).join("\n") + "\n";
  p.stdout.on("data", (d) => process.stdout.write(tag(d)));
  p.stderr.on("data", (d) => process.stderr.write(tag(d)));
  return p;
};

const children = [run("server", ["run", "dev", "--workspace", "server"]), run("web", ["run", "dev", "--workspace", "web"])];
const stop = () => {
  for (const c of children) c.kill();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
for (const c of children) c.on("exit", (code) => code && stop());
