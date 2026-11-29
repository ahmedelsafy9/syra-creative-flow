#!/usr/bin/env node
// Run the skill's tests.
//
//   node tests/run.mjs --project <project>            unit tests (structure, assets, storyboard, engine, hand)
//   node tests/run.mjs --project <project> --render   + integration: measure, stills, pen timeline of that project
//
// The project provides esbuild and puppeteer-core (any project made by setup-project.mjs).
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const args = process.argv.slice(2);
const i = args.indexOf('--project');
const project = i >= 0 ? path.resolve(args[i + 1]) : process.env.WB_TEST_PROJECT;
if (!project) {
  console.error('usage: node tests/run.mjs --project <project> [--render]');
  process.exit(2);
}
const here = path.dirname(fileURLToPath(import.meta.url));
const files = [path.join(here, 'unit.test.mjs'), path.join(here, 'hybrid.test.mjs')];
if (args.includes('--render')) files.push(path.join(here, 'render.test.mjs'));
const r = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...files], {stdio: 'inherit', env: {...process.env, WB_TEST_PROJECT: project}});
process.exit(r.status ?? 1);
