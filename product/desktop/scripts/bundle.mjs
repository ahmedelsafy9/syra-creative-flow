// Bundles the desktop app's main process together with the Flow Server (TypeScript, its packages) into one file,
// dist/main.mjs, so the installed app needs no node_modules. Electron itself is provided at run time.
import { build } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
await build({
  entryPoints: [join(root, "src", "main.ts")],
  outfile: join(root, "dist", "main.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: ["electron"],
  sourcemap: "linked",
  logLevel: "warning",
  // Some packages still call require(); give the ESM bundle one.
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
});
console.log("bundled desktop/dist/main.mjs");
