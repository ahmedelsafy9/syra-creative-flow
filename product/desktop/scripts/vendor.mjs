// Before packaging: the Google Flow MCP shipped with the app (product/vendor/google-flow-mcp) needs its three runtime
// packages (MCP SDK, playwright-core, zod). They are installed from its lockfile, without install scripts, once.
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "vendor", "google-flow-mcp");
if (!existsSync(join(dir, "dist", "cli.js"))) throw new Error(`The Google Flow MCP isn't in ${dir}.`);
if (!existsSync(join(dir, "node_modules", "playwright-core"))) {
  execSync("npm ci --omit=dev --ignore-scripts --no-audit --no-fund", { cwd: dir, stdio: "inherit" });
}
console.log("google-flow MCP ready to ship");
