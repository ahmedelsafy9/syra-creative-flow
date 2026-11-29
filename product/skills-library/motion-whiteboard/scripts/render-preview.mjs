#!/usr/bin/env node
// A fast draft: half size, through Motion Canvas' FFmpeg exporter. Same options as render-video.mjs.
//   node render-preview.mjs <project> [--from 12 --to 20] [--scale 0.5]
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const r = spawnSync(process.execPath, [path.join(here, 'render-video.mjs'), ...process.argv.slice(2), '--preview'], {stdio: 'inherit'});
process.exit(r.status ?? 1);
