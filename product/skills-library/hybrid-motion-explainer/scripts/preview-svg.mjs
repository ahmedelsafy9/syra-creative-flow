#!/usr/bin/env node
// Look at drawings before they go on a board: lays sketch SVGs out on the theme's paper and saves one PNG.
//
//   node preview-svg.mjs <project> <file.svg> [more.svg ...] [--out output/sketches.png] [--theme editorial]
//                        [--cell 640] [--cols 3] [--bg #FBFAF6]
//
// It shows the FINISHED drawing with the theme's colours (var(--text), var(--accent-0) ... resolved),
// which is where blind SVG goes wrong: stray lines, an eye outside a face, bad proportions.
// Stroke ORDER is checked later on real frames (stills.mjs). Hand images can be previewed too.
import fs from 'node:fs';
import path from 'node:path';
import {fail, findBrowser, importFrom, parseArgs, projectDir} from './lib.mjs';

const a = parseArgs(process.argv.slice(2));
const project = projectDir(a._[0]);
const files = a._.slice(1).map(f => path.resolve(f));
if (!files.length) fail('usage: node preview-svg.mjs <project> <file.svg> [more.svg ...] [--out file.png] [--theme name]');
for (const f of files) if (!fs.existsSync(f)) fail(`not found: ${f}`);

// read the palette of the chosen theme straight from the project's theme.ts, so the two never drift apart
const themeSrc = fs.readFileSync(path.join(project, 'src', 'wb', 'theme.ts'), 'utf8');
const want = String(a.theme ?? 'editorial');
const pairs = block => Object.fromEntries([...block.matchAll(/['"]?([\w-]+)['"]?\s*:\s*'(#[0-9A-Fa-f]{3,8})'/g)].map(m => [m[1], m[2]]));
const baseBlock = themeSrc.slice(themeSrc.indexOf('const base'), themeSrc.indexOf('export const themes'));
// a theme from theme.ts, or a style preset from src/styles/<name>.json (which may extend either)
function paletteOf(name, depth = 0) {
  if (depth > 8) fail(`style preset "${name}": extends loop`);
  const base = pairs(baseBlock);
  if (name === 'editorial') return {pal: base, bg: base.bg};
  let i = themeSrc.indexOf(`  ${name}: {`);
  if (i < 0) i = themeSrc.indexOf(`  '${name}': {`); // names with a dash are quoted
  if (i >= 0) {
    const pal = {...base, ...pairs(themeSrc.slice(i, themeSrc.indexOf('\n  },', i)))};
    return {pal, bg: pal.bg};
  }
  const pf = path.join(project, 'src', 'styles', `${name}.json`);
  if (!fs.existsSync(pf)) fail(`no theme "${name}" in src/wb/theme.ts and no style preset src/styles/${name}.json`);
  const p = JSON.parse(fs.readFileSync(pf, 'utf8'));
  const parent = paletteOf(p.extends ?? 'editorial', depth + 1);
  const pal = {...parent.pal, ...(p.theme?.palette ?? {})};
  return {pal, bg: p.theme?.bg ?? pal.bg ?? parent.bg};
}
const resolved = paletteOf(want);
const palette = resolved.pal;
const bg = a.bg ?? resolved.bg ?? palette.bg ?? '#FBFAF6';
const cell = parseInt(a.cell ?? '640', 10), cols = Math.min(files.length, parseInt(a.cols ?? '3', 10));
const vars = Object.entries(palette).filter(([k]) => /^(text|muted|surface|bg|stroke|accent-\d)$/.test(k)).map(([k, v]) => `--${k}:${v}`).join(';');
const cells = files.map(f => {
  const svg = fs.readFileSync(f, 'utf8').replace(/<\?xml[^>]*\?>/, '');
  return `<figure><div class="art">${svg}</div><figcaption>${path.basename(f)}</figcaption></figure>`;
});
const html = `<!doctype html><meta charset="utf-8"><style>
  body{margin:0;background:${bg};${vars};font:16px system-ui,sans-serif;color:#555}
  main{display:grid;grid-template-columns:repeat(${cols},${cell}px);gap:0}
  figure{margin:0;padding:18px;box-sizing:border-box;width:${cell}px;height:${cell}px;display:flex;flex-direction:column;border:1px solid #0001}
  .art{flex:1;min-height:0;display:flex;align-items:center;justify-content:center}
  .art svg{max-width:100%;max-height:100%;width:100%;height:100%}
  figcaption{text-align:center;padding-top:6px}
</style><main>${cells.join('')}</main>`;

const puppeteer = (await importFrom(project, 'puppeteer-core')).default;
const browser = await puppeteer.launch({executablePath: findBrowser(), headless: true, args: ['--force-color-profile=srgb', '--hide-scrollbars']});
try {
  const page = await browser.newPage();
  const rows = Math.ceil(files.length / cols);
  await page.setViewport({width: cols * cell, height: rows * cell});
  await page.setContent(html, {waitUntil: 'load'});
  const out = path.resolve(project, a.out ?? 'output/sketches.png');
  fs.mkdirSync(path.dirname(out), {recursive: true});
  await page.screenshot({path: out});
  console.log(`[preview] ${files.length} drawing(s) on "${want}" paper -> ${out}  <- open it and LOOK`);
} finally {
  await browser.close();
}
