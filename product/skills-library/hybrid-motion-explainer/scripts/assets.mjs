#!/usr/bin/env node
// The asset library: look for an existing drawing before making a new one.
//
//   node assets.mjs search <words...> [--kind character|object|icon|scene] [--animatable] [--limit 12]
//   node assets.mjs info <id>
//   node assets.mjs use <id> <project> [--as name]      copy into <project>/src/sketches and record it in <project>/assets.json
//   node assets.mjs analyze <file.svg> --project <p>     what the pen can do with an SVG (no changes)
//   node assets.mjs adapt <in.svg> <out.svg> --project <p> [--keep-colors] [--line theme|keep]
//   node assets.mjs add <file.svg> --project <p> --id x --name "..." --kind object --tags "a,b" \
//                       --source "..." --source-url URL --license "CC0 1.0" --license-url URL [--attribution "..."] [--style "..."]
//   node assets.mjs check [--project <p>]                registry sanity: files, fields, licences (+ every SVG parses, with --project)
//   node assets.mjs register <file|dir...> --project <p> --source "..." --license "..." [--attribution] [--motion "..."] [--anchor 0.5,1]
//                                                       record a project asset of any format (SVG, PNG, WebP, JPG) in <project>/assets.json
//
// The library lives in <SKILL>/assets/library: registry.json (one record per asset) and svg/ (the
// animation-ready copies). Only assets whose licence was read and recorded go in. A project never
// links to the library: `use` copies the file and the licence record into the project.
//
// `analyze` and `adapt` open the SVG in the headless browser (the same DOM the board will parse), so
// they need a project for puppeteer-core.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {SKILL, fail, findBrowser, importFrom, parseArgs, projectDir, readJson} from './lib.mjs';

const LIB = path.join(SKILL, 'assets', 'library');
const REG = path.join(LIB, 'registry.json');
const REQUIRED = ['asset_id', 'name', 'category', 'kind', 'source', 'source_url', 'license', 'license_url', 'style', 'format', 'tags', 'file', 'editable', 'layered', 'stroke_animation_supported', 'technique', 'complexity', 'dimensions', 'attribution_required'];
const KNOWN_LICENSES = ['CC0 1.0', 'MIT', 'Public Domain', 'CC BY 4.0', 'ISC', 'Apache-2.0', 'Original (this skill)'];

const a = parseArgs(process.argv.slice(2), {animatable: 'bool', keepColors: 'bool'});
const [cmd, ...rest] = a._;
export const load = () => readJson(REG, {version: 1, assets: []});
export {REQUIRED, KNOWN_LICENSES, LIB};
const save = reg => fs.writeFileSync(REG, JSON.stringify(reg, null, 2) + '\n');

// ------------------------------------------------------------------ search

function score(asset, words) {
  const hay = [asset.asset_id, asset.name, asset.category, asset.kind, asset.style, ...(asset.tags ?? [])].join(' ').toLowerCase();
  let s = 0;
  for (const w of words) {
    if (!w) continue;
    if ((asset.tags ?? []).some(t => t.toLowerCase() === w)) s += 3;
    else if (asset.name.toLowerCase().includes(w)) s += 2;
    else if (hay.includes(w)) s += 1;
  }
  return s;
}

export function search(reg, words, o = {}) {
  const ws = words.map(w => w.toLowerCase());
  return reg.assets
    .filter(x => !o.kind || x.kind === o.kind)
    .filter(x => !o.animatable || x.stroke_animation_supported !== false)
    .map(x => ({x, s: score(x, ws)}))
    .filter(r => r.s > 0 || !ws.length)
    .sort((p, q) => q.s - p.s || p.x.asset_id.localeCompare(q.x.asset_id))
    .slice(0, o.limit ?? 12);
}

// ------------------------------------------------------------------ browser side: analysis and adaptation
// Runs inside the page. Pure DOM, no libraries.
const PAGE_CODE = `
window.__wbAsset = (svgText, opts) => {
  const doc = new DOMParser().parseFromString(svgText.replace(/<\\?xml[^>]*\\?>/, '').replace(/(\\sdata-[\\w-]+)(?=[\\s/>])/g, '$1=""'), 'image/svg+xml');
  if (doc.querySelector('parsererror')) return {error: doc.querySelector('parsererror').textContent.slice(0, 200)};
  const root = doc.documentElement;
  const DRAW = ['path', 'line', 'polyline', 'polygon', 'rect', 'circle', 'ellipse'];
  const notes = [];
  // 1. inline <use>: clone what it points to, keep its position
  let guard = 0;
  for (let u = root.querySelector('use'); u && guard < 2000; u = root.querySelector('use'), guard++) {
    const ref = (u.getAttribute('href') || u.getAttribute('xlink:href') || '').replace(/^#/, '');
    const target = ref && doc.getElementById(ref);
    if (!target) { u.remove(); notes.push('dropped a <use> with no target'); continue; }
    const g = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
    const x = parseFloat(u.getAttribute('x') || '0'), y = parseFloat(u.getAttribute('y') || '0');
    const tf = [u.getAttribute('transform') || '', x || y ? 'translate(' + x + ' ' + y + ')' : ''].join(' ').trim();
    if (tf) g.setAttribute('transform', tf);
    for (const at of ['fill', 'stroke', 'stroke-width', 'style', 'opacity']) if (u.hasAttribute(at)) g.setAttribute(at, u.getAttribute(at));
    const clone = target.cloneNode(true);
    clone.removeAttribute('id');
    if (clone.localName === 'symbol') { while (clone.firstChild) g.appendChild(clone.firstChild); } else g.appendChild(clone);
    u.replaceWith(g);
  }
  // 2. what is in it
  const has = sel => root.querySelectorAll(sel).length;
  const raster = has('image'), texts = has('text'), grads = has('linearGradient, radialGradient'), clips = has('[clip-path], [mask]');
  for (const el of root.querySelectorAll('defs, metadata, title, desc, style, script, clipPath, mask, symbol')) el.remove();
  for (const el of root.querySelectorAll('[clip-path], [mask]')) { el.removeAttribute('clip-path'); el.removeAttribute('mask'); }
  for (const el of root.querySelectorAll('[style]')) {
    for (const decl of el.getAttribute('style').split(';')) {
      const [k, v] = decl.split(':').map(s => s && s.trim());
      if (k && v && !el.hasAttribute(k)) el.setAttribute(k, v);
    }
    el.removeAttribute('style');
  }
  const inherited = (el, name) => { for (let e = el; e && e.getAttribute; e = e.parentNode) { const v = e.getAttribute(name); if (v != null) return v; } return null; };
  const rgb = c => {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.fillStyle = '#000'; ctx.fillStyle = c; const s = ctx.fillStyle;
    if (s[0] === '#') return [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
    const m = s.match(/[\\d.]+/g); return m ? m.slice(0, 3).map(Number) : [0, 0, 0];
  };
  const lum = c => { const [r, g, b] = rgb(c); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
  const live = v => v != null && v !== 'none' && v !== 'transparent';
  const shapes = [...root.querySelectorAll(DRAW.join(','))];
  // tabler-style invisible bounding boxes
  for (const el of shapes) if (inherited(el, 'stroke') === 'none' && !live(inherited(el, 'fill'))) el.remove();
  const kept = [...root.querySelectorAll(DRAW.join(','))];
  let stroked = 0, darkFill = 0, colourFill = 0;
  const colours = {};
  for (const el of kept) {
    const st = inherited(el, 'stroke'), fi = el.closest('[fill]') ? inherited(el, 'fill') : 'black';
    if (live(st)) stroked++;
    else if (live(fi)) { if (lum(fi) < 0.3) darkFill++; else colourFill++; }
    for (const c of [st, fi]) if (live(c) && c !== 'currentColor') colours[c] = (colours[c] || 0) + 1;
  }
  const vb = (root.getAttribute('viewBox') || '').split(/[\\s,]+/).map(Number);
  const dims = vb.length === 4 ? [vb[2], vb[3]] : [parseFloat(root.getAttribute('width')) || 0, parseFloat(root.getAttribute('height')) || 0];
  const n = kept.length || 1;
  const technique = raster ? 'reveal-only' : stroked / n >= 0.6 ? 'centre-line' : darkFill > 0 ? 'contour-trace' : 'wash-only';
  const info = {shapes: kept.length, stroked, darkFill, colourFill, raster, texts, gradients: grads, clips, groups: has('g'), dimensions: dims,
    technique, stroke_animation_supported: technique === 'centre-line' ? true : technique === 'contour-trace' ? 'contour' : false,
    complexity: kept.length > 60 ? 'high' : kept.length > 15 ? 'medium' : 'low', colours, notes};
  if (!opts.adapt) return {info};

  // 3. adapt: the pen traces dark filled shapes (line art drawn as thin filled outlines) and colour fills
  //    soak in as washes under the lines. Plain black becomes the theme's ink.
  const ink = c => (!opts.keepColors && live(c) && c !== 'currentColor' && lum(c) < 0.12) ? 'var(--text)' : c === 'currentColor' ? 'var(--text)' : c;
  const unit = Math.max(dims[0], dims[1]) || 100;
  const washes = [];
  for (const el of kept) {
    const st = inherited(el, 'stroke'), fi = el.closest('[fill]') ? inherited(el, 'fill') : 'black';
    if (live(st)) { el.setAttribute('stroke', ink(st)); if (live(fi) && el.hasAttribute('fill')) el.setAttribute('fill', ink(fi)); continue; }
    if (!live(fi)) continue;
    if (lum(fi) < 0.3) {
      el.setAttribute('fill', ink(fi));
      el.setAttribute('stroke', ink(fi));
      el.setAttribute('stroke-width', String(+(unit * 0.0035).toFixed(2)));
    } else {
      el.setAttribute('fill', fi);
      el.setAttribute('stroke', 'none');
      el.setAttribute('data-wash', '');
      washes.push(el);
    }
  }
  for (const el of root.querySelectorAll('*')) {
    for (const at of ['class', 'aria-hidden', 'shape-rendering', 'clip-rule', 'id']) el.removeAttribute(at);
    if (el.getAttribute('stroke') === 'currentColor') el.setAttribute('stroke', 'var(--text)');
  }
  root.removeAttribute('width'); root.removeAttribute('height');
  for (const at of ['class', 'aria-hidden', 'shape-rendering']) root.removeAttribute(at);
  if (opts.line === 'theme') { root.removeAttribute('stroke-width'); for (const el of root.querySelectorAll('[stroke-width]')) el.removeAttribute('stroke-width'); }
  // washes go first so they lie under the lines; each keeps its own transform chain
  const under = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
  under.setAttribute('data-wash', '');
  const matrixOf = el => { let m = new DOMMatrix(); const chain = []; for (let e = el.parentNode; e && e !== root; e = e.parentNode) chain.unshift(e); for (const e of chain) if (e.getAttribute('transform')) m = m.multiply(new DOMMatrix(toCss(e.getAttribute('transform')))); return m; };
  function toCss(t) { return t.replace(/translate\\(([^)]+)\\)/g, (_, v) => { const [x, y = 0] = v.split(/[\\s,]+/).map(Number); return 'translate(' + x + 'px,' + y + 'px)'; }).replace(/rotate\\(([^)]+)\\)/g, (_, v) => 'rotate(' + v.split(/[\\s,]+/)[0] + 'deg)').replace(/matrix\\(([^)]+)\\)/g, (_, v) => 'matrix(' + v.split(/[\\s,]+/).join(',') + ')').replace(/scale\\(([^)]+)\\)/g, (_, v) => 'scale(' + v.split(/[\\s,]+/).join(',') + ')'); }
  for (const el of washes) {
    const m = matrixOf(el);
    const own = el.getAttribute('transform');
    const mm = own ? m.multiply(new DOMMatrix(toCss(own))) : m;
    if (!mm.isIdentity) el.setAttribute('transform', 'matrix(' + [mm.a, mm.b, mm.c, mm.d, mm.e, mm.f].map(v => +v.toFixed(4)).join(' ') + ')');
    under.appendChild(el);
  }
  if (washes.length) root.insertBefore(under, root.firstChild);
  // drop empty groups
  for (let again = true; again;) { again = false; for (const g of root.querySelectorAll('g')) if (!g.children.length) { g.remove(); again = true; } }
  // fit the viewBox to what is really drawn (clip paths are gone, so content may reach past the old box)
  {
    const host = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    host.setAttribute('viewBox', root.getAttribute('viewBox') || '0 0 100 100');
    host.innerHTML = root.innerHTML;
    document.body.appendChild(host);
    const b = host.getBBox();
    host.remove();
    const vb0 = (root.getAttribute('viewBox') || '').split(/[\\s,]+/).map(Number);
    const pad = Math.max(b.width, b.height) * 0.02;
    const x0 = Math.floor(b.x - pad), y0 = Math.floor(b.y - pad), x1 = Math.ceil(b.x + b.width + pad), y1 = Math.ceil(b.y + b.height + pad);
    const outside = vb0.length === 4 && (x0 < vb0[0] - 1 || y0 < vb0[1] - 1 || x1 > vb0[0] + vb0[2] + 1 || y1 > vb0[1] + vb0[3] + 1);
    if (outside && b.width > 0) { root.setAttribute('viewBox', [x0, y0, x1 - x0, y1 - y0].join(' ')); notes.push('content reached outside the viewBox: viewBox fitted to the drawing'); info.dimensions = [x1 - x0, y1 - y0]; }
  }
  const out = new XMLSerializer().serializeToString(root).replace(/ xmlns:(dc|rdf|xsi|dcterms|xlink)="[^"]*"/g, '').replace(/data-wash=""/g, 'data-wash');
  return {info, svg: out};
};`;

async function inBrowser(project, jobs) {
  const puppeteer = (await importFrom(project, 'puppeteer-core')).default;
  const browser = await puppeteer.launch({executablePath: findBrowser(), headless: true});
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><meta charset="utf-8"><body></body>');
    await page.addScriptTag({content: PAGE_CODE});
    const out = [];
    for (const j of jobs) out.push(await page.evaluate((s, o) => window.__wbAsset(s, o), j.svg, j.opts));
    return out;
  } finally {
    await browser.close();
  }
}

export async function analyzeSvg(project, svg) {
  const [r] = await inBrowser(project, [{svg, opts: {}}]);
  if (r.error) fail(`not valid SVG: ${r.error}`);
  return r.info;
}
export async function adaptSvg(project, svg, opts = {}) {
  const [r] = await inBrowser(project, [{svg, opts: {adapt: true, keepColors: !!opts.keepColors, line: opts.line ?? 'keep'}}]);
  if (r.error) fail(`not valid SVG: ${r.error}`);
  return r;
}

// ------------------------------------------------------------------ commands

function printRow(x) {
  const anim = x.stroke_animation_supported === true ? 'pen' : x.stroke_animation_supported === 'contour' ? 'contour' : 'reveal';
  console.log(`${x.asset_id.padEnd(30)} ${x.kind.padEnd(10)} ${anim.padEnd(8)} ${x.license.padEnd(9)} ${x.name}`);
}

const isMain = !!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (!isMain) {
  // imported by the tests: only the functions above
} else if (cmd === 'search') {
  const hits = search(load(), rest, {kind: a.kind, animatable: a.animatable, limit: parseInt(a.limit ?? '12', 10)});
  if (!hits.length) console.log('[assets] nothing matches: draw it yourself (references/hand-drawn-animation.md)');
  for (const h of hits) printRow(h.x);
} else if (cmd === 'info') {
  const x = load().assets.find(s => s.asset_id === rest[0]);
  if (!x) fail(`no asset "${rest[0]}"`);
  console.log(JSON.stringify(x, null, 2));
} else if (cmd === 'use') {
  const [id, proj] = rest;
  const project = projectDir(proj);
  const x = load().assets.find(s => s.asset_id === id);
  if (!x) fail(`no asset "${id}"`);
  const name = a.as ?? x.asset_id;
  const dest = path.join(project, 'src', 'sketches', name + '.svg');
  fs.mkdirSync(path.dirname(dest), {recursive: true});
  fs.copyFileSync(path.join(LIB, x.file), dest);
  const manPath = path.join(project, 'assets.json');
  const man = readJson(manPath, {note: 'Stock assets used in this project, with their licences. Created by assets.mjs use.', assets: []});
  man.assets = man.assets.filter(m => m.file !== `src/sketches/${name}.svg`);
  man.assets.push({file: `src/sketches/${name}.svg`, asset_id: x.asset_id, name: x.name, source: x.source, source_url: x.source_url, license: x.license, license_url: x.license_url, attribution: x.attribution ?? null, attribution_required: x.attribution_required, technique: x.technique});
  fs.writeFileSync(manPath, JSON.stringify(man, null, 2) + '\n');
  console.log(`[assets] ${x.asset_id} -> ${dest}  (${x.license}${x.attribution_required ? ', credit required: ' + x.attribution : ''}; pen technique: ${x.technique})`);
} else if (cmd === 'analyze') {
  const project = projectDir(a.project);
  console.log(JSON.stringify(await analyzeSvg(project, fs.readFileSync(path.resolve(rest[0]), 'utf8')), null, 2));
} else if (cmd === 'adapt') {
  const project = projectDir(a.project);
  const r = await adaptSvg(project, fs.readFileSync(path.resolve(rest[0]), 'utf8'), {keepColors: a.keepColors, line: a.line});
  fs.writeFileSync(path.resolve(rest[1]), r.svg);
  console.log(`[assets] ${r.info.technique}: ${r.info.shapes} shapes (${r.info.stroked} stroked, ${r.info.darkFill} dark fills traced, ${r.info.colourFill} washes) -> ${rest[1]}`);
  for (const n of r.info.notes) console.log(`         ${n}`);
} else if (cmd === 'add') {
  const project = projectDir(a.project);
  for (const k of ['id', 'name', 'kind', 'source', 'sourceUrl', 'license', 'licenseUrl']) if (!a[k]) fail(`add needs --${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}`);
  if (!KNOWN_LICENSES.includes(a.license)) console.log(`[warn] licence "${a.license}" is not one of ${KNOWN_LICENSES.join(', ')}: read its terms before using the asset`);
  const r = await adaptSvg(project, fs.readFileSync(path.resolve(rest[0]), 'utf8'), {keepColors: a.keepColors, line: a.line ?? (a.kind === 'icon' ? 'theme' : 'keep')});
  const file = `svg/${a.id}.svg`;
  fs.mkdirSync(path.join(LIB, 'svg'), {recursive: true});
  fs.writeFileSync(path.join(LIB, file), r.svg);
  const reg = load();
  reg.assets = reg.assets.filter(s => s.asset_id !== a.id);
  reg.assets.push({
    asset_id: a.id,
    name: a.name,
    category: a.category ?? a.kind,
    kind: a.kind,
    source: a.source,
    source_url: a.sourceUrl,
    license: a.license,
    license_url: a.licenseUrl,
    attribution_required: !/^(CC0|Public Domain|Original)/.test(a.license),
    attribution: a.attribution ?? null,
    style: a.style ?? 'line',
    format: 'svg',
    tags: String(a.tags ?? '').split(',').map(s => s.trim()).filter(Boolean),
    file,
    editable: true,
    layered: r.info.groups > 1 || r.info.colourFill > 0,
    stroke_animation_supported: r.info.stroke_animation_supported,
    technique: r.info.technique,
    complexity: r.info.complexity,
    dimensions: r.info.dimensions,
    shapes: r.info.shapes,
  });
  reg.assets.sort((p, q) => p.asset_id.localeCompare(q.asset_id));
  save(reg);
  console.log(`[assets] added ${a.id}: ${r.info.technique}, ${r.info.shapes} shapes`);
} else if (cmd === 'check') {
  const reg = load();
  let bad = 0;
  const ids = new Set();
  for (const x of reg.assets) {
    const miss = REQUIRED.filter(k => x[k] === undefined || x[k] === '');
    if (miss.length) console.log(`[fail] ${x.asset_id}: missing ${miss.join(', ')}`), bad++;
    if (ids.has(x.asset_id)) console.log(`[fail] duplicate id ${x.asset_id}`), bad++;
    ids.add(x.asset_id);
    if (!fs.existsSync(path.join(LIB, x.file ?? ''))) console.log(`[fail] ${x.asset_id}: file ${x.file} missing`), bad++;
    if (!KNOWN_LICENSES.includes(x.license)) console.log(`[fail] ${x.asset_id}: licence "${x.license}" not recognised`), bad++;
    if (x.attribution_required && !x.attribution) console.log(`[fail] ${x.asset_id}: needs credit but has no attribution text`), bad++;
  }
  if (a.project) {
    const project = projectDir(a.project);
    const res = await inBrowser(project, reg.assets.map(x => ({svg: fs.readFileSync(path.join(LIB, x.file), 'utf8'), opts: {}})));
    res.forEach((r, i) => {
      if (r.error) console.log(`[fail] ${reg.assets[i].asset_id}: ${r.error}`), bad++;
      else if (r.info.shapes === 0) console.log(`[fail] ${reg.assets[i].asset_id}: no drawable shapes`), bad++;
    });
  }
  console.log(`[assets] ${reg.assets.length} asset(s), ${bad} problem(s)`);
  process.exitCode = bad ? 1 : 0;
} else if (cmd === 'register') {
  // project assets of any format (layered SVG, PNG/WebP/JPG): record source, licence, size, transparency, intended motion
  const project = projectDir(a.project);
  if (!a.source || !a.license) fail('register needs --source "..." and --license "..." (e.g. --license "Original (this project)")');
  const list = rest.flatMap(f => {
    const p = path.resolve(f);
    return fs.existsSync(p) && fs.statSync(p).isDirectory() ? fs.readdirSync(p).filter(n => /\.(svg|png|webp|jpe?g)$/i.test(n)).map(n => path.join(p, n)) : [p];
  });
  const manPath = path.join(project, 'assets.json');
  const man = readJson(manPath, {note: 'Assets used in this project, with their sources and licences.', assets: []});
  for (const file of list) {
    if (!fs.existsSync(file)) fail(`not found: ${file}`);
    const rel = path.relative(project, file).split(path.sep).join('/');
    const ext = path.extname(file).slice(1).toLowerCase();
    let dims = null, alpha = null;
    const buf = fs.readFileSync(file);
    if (ext === 'png') {
      dims = [buf.readUInt32BE(16), buf.readUInt32BE(20)];
      alpha = buf[25] === 6 || buf[25] === 4;
    } else if (ext === 'svg') {
      const vb = buf.toString('utf8').match(/viewBox="([^"]+)"/);
      if (vb) dims = vb[1].split(/[\s,]+/).slice(2).map(Number);
      alpha = true;
    }
    man.assets = man.assets.filter(x => x.file !== rel);
    man.assets.push({
      file: rel,
      asset_id: path.basename(file, path.extname(file)),
      format: ext,
      dimensions: dims,
      transparency: alpha,
      layers: a.layers ? String(a.layers).split(',') : ext === 'svg' ? ['vector, own file per layer'] : ['single raster layer'],
      anchor: a.anchor ? String(a.anchor).split(',').map(Number) : [0.5, 0.5],
      intended_motion: a.motion ?? null,
      source: a.source,
      source_url: a.sourceUrl ?? null,
      license: a.license,
      license_url: a.licenseUrl ?? null,
      attribution: a.attribution ?? null,
      attribution_required: !/^(CC0|Public Domain|Original)/.test(a.license),
      created_by: /^Original/.test(a.license) ? 'original' : 'stock',
    });
  }
  man.assets.sort((p, q) => p.file.localeCompare(q.file));
  fs.writeFileSync(manPath, JSON.stringify(man, null, 2) + '\n');
  console.log(`[assets] registered ${list.length} file(s) in ${manPath}`);
} else {
  fail('usage: node assets.mjs search|info|use|analyze|adapt|add|register|check ... (see the top of this file)');
}
