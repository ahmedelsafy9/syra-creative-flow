#!/usr/bin/env node
// Create a whiteboard video project (a Motion Canvas project with the drawing engine inside).
//
//   node setup-project.mjs <dir> [--example basic-drawing,hand-following-path | all] [--no-install]
//   node setup-project.mjs <dir> --update-lib      refresh src/wb, tools/ and render.html in an existing project
//
// The project is self-contained: it does not need this skill folder at render time, only the scripts
// here to drive it. With --example the named examples are copied in as scenes so there is something
// to render straight away; without it you get one tiny "intro" scene to replace.
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {SKILL, fail, parseArgs} from './lib.mjs';

const a = parseArgs(process.argv.slice(2), {noInstall: 'bool', updateLib: 'bool'});
if (!a._[0]) fail('usage: node setup-project.mjs <dir> [--example name[,name] | all] [--no-install] | --update-lib');
const dir = path.resolve(a._[0]);
const template = path.join(SKILL, 'templates', 'project-template');
const copy = (from, to) => fs.cpSync(from, to, {recursive: true, force: true});

if (a.updateLib) {
  if (!fs.existsSync(path.join(dir, 'src', 'project.ts'))) fail(`${dir} is not a whiteboard project`);
  // the stroke fonts and hands a project added itself are kept
  for (const rel of ['src/wb', 'src/studio', 'tools', 'render.html']) copy(path.join(template, rel), path.join(dir, rel));
  // the project's own style files are never touched (each video designs its own style; none are shipped)
  fs.mkdirSync(path.join(dir, 'src', 'styles'), {recursive: true});
  console.log(`[setup] engine updated in ${dir} (src/wb, src/studio, tools, render.html). Styles, scenes, sketches, hands and audio were not touched.`);
  process.exit(0);
}

if (fs.existsSync(dir) && fs.readdirSync(dir).length) fail(`${dir} already exists and is not empty. Use --update-lib to refresh the engine in an existing project.`);
fs.mkdirSync(dir, {recursive: true});
copy(template, dir);
// npm strips .gitignore from published folders, so it is stored under another name
if (fs.existsSync(path.join(dir, 'gitignore'))) fs.renameSync(path.join(dir, 'gitignore'), path.join(dir, '.gitignore'));
const pkgPath = path.join(dir, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
pkg.name = (a.name ?? path.basename(dir)).toLowerCase().replace(/[^a-z0-9-]+/g, '-');
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

// scenes
const examplesDir = path.join(SKILL, 'examples');
const available = fs.readdirSync(examplesDir).filter(n => fs.existsSync(path.join(examplesDir, n, 'scene.tsx')));
let wanted = [];
if (a.example) wanted = a.example === 'all' || a.example === true ? available : String(a.example).split(',').map(s => s.trim());
for (const name of wanted) if (!available.includes(name)) fail(`no example "${name}". Available: ${available.join(', ')}`);
const scenes = [];
for (const name of wanted) {
  const id = name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  fs.copyFileSync(path.join(examplesDir, name, 'scene.tsx'), path.join(dir, 'src', 'scenes', `${id}.tsx`));
  const sk = path.join(examplesDir, name, 'sketches');
  if (fs.existsSync(sk)) copy(sk, path.join(dir, 'src', 'sketches'));
  scenes.push(id);
}
if (scenes.length) fs.rmSync(path.join(dir, 'src', 'scenes', 'intro.tsx'), {force: true});
else scenes.push('intro');
const projectTs = fs.readFileSync(path.join(dir, 'src', 'project.ts'), 'utf8')
  .replace(/\/\/ <scenes:imports>[\s\S]*?\/\/ <\/scenes:imports>/, `// <scenes:imports>\n${scenes.map(s => `import ${s} from './scenes/${s}?scene';`).join('\n')}\n// </scenes:imports>`)
  .replace(/scenes: \[[^\]]*\]/, `scenes: [${scenes.join(', ')}]`);
fs.writeFileSync(path.join(dir, 'src', 'project.ts'), projectTs);

console.log(`[setup] project created: ${dir}`);
console.log(`[setup] scenes: ${scenes.join(', ')}`);
if (!a.noInstall) {
  console.log('[setup] npm install (Motion Canvas, Vite, fonts, puppeteer-core) ...');
  // one command string: npm is a .cmd on Windows and needs the shell there
  const r = spawnSync('npm install --no-audit --no-fund', {cwd: dir, stdio: 'inherit', shell: true});
  if (r.status !== 0) fail('npm install failed. Fix the error above, then run "npm install" in the project yourself.');
}
const s = n => `node "${path.join(SKILL, 'scripts', n)}"`;
console.log(`
Next:
  design this video's own style in src/styles/<name>.json ("origin": "this-video"; examples of the format in
  references/style-examples/, never to be reused as they are), add its fonts with ${s('add-font.mjs')} "${dir}" <id>,
  and check it is new with ${s('style-check.mjs')} "${dir}"
  ${s('analyze-audio.mjs')} "${dir}" <narration file> --words     bring the voice in, get its timings
  edit src/storyboard.json, src/sketches/*.svg, src/scenes/*.tsx     plan, draw, animate
  ${s('render-video.mjs')} "${dir}" --check-only                    measure: timings, pen, layout warnings
  ${s('stills.mjs')} "${dir}" --auto                                real frames in seconds, no video
  ${s('render-video.mjs')} "${dir}" --preview                       fast draft
  ${s('render-video.mjs')} "${dir}"                                 final 1080p MP4 + QA + contact sheet
  npm start (in the project)                                         Motion Canvas editor at http://localhost:9000
`);
