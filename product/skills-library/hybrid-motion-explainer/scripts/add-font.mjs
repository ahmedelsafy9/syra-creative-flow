#!/usr/bin/env node
// Add a free font to a project (each video picks its own typography).
//
//   node add-font.mjs <project> <fontsource-id> [--weights 400,700]
//
// Installs @fontsource/<id> (open licences, mostly SIL OFL) into the project and imports its Arabic
// subset (or the default one) for each weight in src/fonts.ts. Example ids: lalezar, aref-ruqaa,
// reem-kufi, el-messiri, tajawal, amiri, changa, lemonada, marhey, rakkas, cairo, playpen-sans-arabic.
// The CSS family name is printed: use it as "font" in designs, or as displayFont / arabicFont in the style.
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fail, parseArgs, projectDir} from './lib.mjs';

const a = parseArgs(process.argv.slice(2));
const project = projectDir(a._[0]);
const id = a._[1];
if (!id) fail('usage: node add-font.mjs <project> <fontsource-id> [--weights 400,700]');
const pkg = `@fontsource/${id}`;
const dir = path.join(project, 'node_modules', '@fontsource', id);
if (!fs.existsSync(dir)) {
  const r = spawnSync(`npm install --no-audit --no-fund ${pkg}`, {cwd: project, stdio: 'inherit', shell: true});
  if (r.status !== 0) fail(`npm could not install ${pkg}`);
}
const files = fs.readdirSync(dir).filter(f => f.endsWith('.css'));
const weights = a.weights ? String(a.weights).split(',') : [...new Set(files.map(f => (f.match(/(\d{3})\.css$/) ?? [])[1]).filter(Boolean))];
const fontsTs = path.join(project, 'src', 'fonts.ts');
let src = fs.readFileSync(fontsTs, 'utf8');
const added = [];
for (const w of weights) {
  const css = files.includes(`arabic-${w}.css`) ? `arabic-${w}.css` : files.includes(`${w}.css`) ? `${w}.css` : null;
  if (!css) continue;
  const line = `import '${pkg}/${css}';`;
  if (!src.includes(line)) {
    src += `${line}\n`;
    added.push(css);
  }
}
fs.writeFileSync(fontsTs, src);
const meta = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
const family = (fs.readFileSync(path.join(dir, files.find(f => /\d{3}\.css$/.test(f)) ?? files[0]), 'utf8').match(/font-family:\s*'([^']+)'/) ?? [])[1] ?? id;
console.log(`[font] ${pkg} ${meta.version} (${meta.license ?? 'see package'}): family "${family}", imported ${added.length ? added.join(', ') : '(already imported)'}`);
