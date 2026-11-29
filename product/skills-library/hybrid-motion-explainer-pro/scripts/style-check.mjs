#!/usr/bin/env node
// Every video gets its own style, designed from scratch. This keeps the history of styles already used and
// refuses a new video whose look is too close to any of them.
//
//   node style-check.mjs <project>                 check: the video's styles are its own and new
//   node style-check.mjs <project> --record        add this video's styles to the history (done after the final render)
//   node style-check.mjs --list                    the styles used so far
//   node style-check.mjs <project> --seed          record an older project's styles without checking (bootstrap)
//
// History: ~/.claude/motion-whiteboard-styles.json (outside the skill, so reinstalling the skill keeps it).
// A video's styles are the themes its scenes use. Each must be a project style file src/styles/<name>.json
// with "origin": "this-video" (made for this video, not a shipped preset, not copied from another video).
// Fingerprint: paper colour, ink colour, accent colours, fonts (display, Arabic, handwriting, kinetic), paper
// texture, line weight, hand wobble. "Too close": the same paper and ink; or three accents within ΔE 12 of an
// earlier palette on a similar paper; or the same font pairing on a similar paper.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {fail, parseArgs, projectDir, readJson} from './lib.mjs';

const HISTORY = process.env.WB_STYLE_HISTORY ?? path.join(os.homedir(), '.claude', 'motion-whiteboard-styles.json');
const a = parseArgs(process.argv.slice(2), {record: 'bool', list: 'bool', seed: 'bool'});
const history = readJson(HISTORY, {note: 'Styles used by whiteboard videos; a new video must not repeat one.', styles: []});

if (a.list) {
  for (const h of history.styles) console.log(`${h.project.padEnd(28)} ${h.style.padEnd(22)} paper ${h.bg} ink ${h.text} accents ${h.accents.join(' ')} fonts ${h.fonts.join(', ')}`);
  console.log(`[styles] ${history.styles.length} style(s) in ${HISTORY}`);
  process.exit(0);
}

const project = projectDir(a._[0]);
const name = path.basename(project);
const sb = readJson(path.join(project, 'src', 'storyboard.json'), {});
const themeTs = fs.existsSync(path.join(project, 'src', 'wb', 'theme.ts')) ? fs.readFileSync(path.join(project, 'src', 'wb', 'theme.ts'), 'utf8') : '';

// ------------------------------------------------------------------ resolve a theme to its fingerprint
const pairs = block => Object.fromEntries([...block.matchAll(/['"]?([\w-]+)['"]?\s*:\s*'([^']+)'/g)].map(m => [m[1], m[2]]));
function themeTsBlock(n) {
  if (n === 'editorial') return themeTs.slice(themeTs.indexOf('const base'), themeTs.indexOf('export const themes'));
  let i = themeTs.indexOf(`  ${n}: {`);
  if (i < 0) i = themeTs.indexOf(`  '${n}': {`);
  return i < 0 ? null : themeTs.slice(i, themeTs.indexOf('\n  },', i));
}
function resolve(n, depth = 0, dir = path.join(project, 'src', 'styles')) {
  if (depth > 8) fail(`style "${n}": extends loop`);
  const file = path.join(dir, `${n}.json`);
  if (fs.existsSync(file)) {
    const p = readJson(file, {});
    const parent = resolve(p.extends ?? 'editorial', depth + 1, dir);
    const t = {...parent.flat, ...Object.fromEntries(Object.entries(p.theme ?? {}).filter(([k]) => k !== 'palette'))};
    const pal = {...parent.pal, ...(p.theme?.palette ?? {})};
    return {flat: t, pal, origin: p.origin ?? null, file};
  }
  const base = pairs(themeTsBlock('editorial') ?? '');
  const blk = themeTsBlock(n);
  if (!blk) fail(`style "${n}" is neither src/styles/${n}.json nor a theme in src/wb/theme.ts`);
  const flat = {...base, ...pairs(blk)};
  const pal = Object.fromEntries(Object.entries(flat).filter(([k]) => /^(text|muted|surface|bg|stroke|accent-\d)$/.test(k)));
  return {flat, pal, origin: n === 'editorial' || themeTs.includes(`  ${n}: {`) || themeTs.includes(`  '${n}': {`) ? 'built-in' : null, file: null};
}
const designs = fs.existsSync(path.join(project, 'src', 'design')) ? fs.readdirSync(path.join(project, 'src', 'design')).filter(f => f.endsWith('.design.json')).map(f => readJson(path.join(project, 'src', 'design', f), {})) : [];
const used = [...new Set([sb.style ?? 'editorial', ...designs.map(d => d.theme).filter(Boolean)])];
const layerFonts = [...new Set(designs.flatMap(d => (d.layers ?? []).map(l => l.font).filter(Boolean)))];
const fingerprint = n => {
  const r = resolve(n);
  const accents = [0, 1, 2, 3].map(i => r.pal[`accent-${i}`]).filter(Boolean);
  return {
    project: name,
    style: n,
    origin: r.origin,
    when: new Date().toISOString().slice(0, 10),
    bg: r.flat.bg ?? r.pal.bg,
    text: r.pal.text,
    accents,
    fonts: [...new Set([r.flat.displayFont, r.flat.arabicFont, ...layerFonts].filter(Boolean))].sort(),
    paper: r.flat.paper ?? 'plain',
  };
};
const mine = used.map(fingerprint);

// the format examples shipped with the skill count as used: a video never takes one of them as it is
const EXAMPLES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'references', 'style-examples');
const examples = fs.existsSync(EXAMPLES) && themeTs
  ? fs.readdirSync(EXAMPLES).filter(f => f.endsWith('.json')).map(f => {
      const n = f.replace(/\.json$/, '');
      const r = resolve(n, 0, EXAMPLES);
      return {project: 'skill example', style: n, bg: r.flat.bg ?? r.pal.bg, text: r.pal.text, accents: [0, 1, 2, 3].map(i => r.pal[`accent-${i}`]).filter(Boolean), fonts: [...new Set([r.flat.displayFont, r.flat.arabicFont].filter(Boolean))].sort()};
    })
  : [];

// ------------------------------------------------------------------ colour distance (CIE76 in Lab)
function lab(hex) {
  const m = String(hex).match(/^#?([0-9a-f]{6})/i);
  if (!m) return [50, 0, 0];
  const v = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255).map(c => (c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92));
  const [x, y, z] = [(v[0] * 0.4124 + v[1] * 0.3576 + v[2] * 0.1805) / 0.95047, v[0] * 0.2126 + v[1] * 0.7152 + v[2] * 0.0722, (v[0] * 0.0193 + v[1] * 0.1192 + v[2] * 0.9505) / 1.08883];
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}
const dE = (p, q) => {
  const [a1, b1] = [lab(p), lab(q)];
  return Math.hypot(a1[0] - b1[0], a1[1] - b1[1], a1[2] - b1[2]);
};
function compare(n, o) {
  const reasons = [];
  const paper = dE(n.bg, o.bg), ink = dE(n.text, o.text);
  if (paper < 10 && ink < 15) reasons.push(`the same paper and ink (ΔE ${paper.toFixed(0)} / ${ink.toFixed(0)})`);
  const close = n.accents.filter(c => o.accents.some(d => dE(c, d) < 12)).length;
  if (close >= 3 && paper < 25) reasons.push(`${close} accent colours within ΔE 12 of its palette on a similar paper`);
  if (n.fonts.length && n.fonts.join('|') === o.fonts.join('|') && paper < 25) reasons.push(`the same fonts (${n.fonts.join(', ')}) on a similar paper`);
  return {paper, reasons};
}

if (a.record || a.seed) {
  const before = history.styles.length;
  history.styles = history.styles.filter(h => h.project !== name);
  history.styles.push(...mine);
  fs.mkdirSync(path.dirname(HISTORY), {recursive: true});
  fs.writeFileSync(HISTORY, JSON.stringify(history, null, 2));
  console.log(`[styles] recorded ${mine.length} style(s) of ${name} (${mine.map(m => m.style).join(', ')}); history ${before} -> ${history.styles.length}`);
  process.exit(0);
}

let bad = 0;
for (const m of mine) {
  if (m.origin !== 'this-video') {
    console.log(`[fail] style "${m.style}" is ${m.origin === 'built-in' ? 'a built-in theme' : 'not marked "origin": "this-video"'}: design this video's own style in src/styles/<name>.json`);
    bad++;
  }
  let nearest = null;
  for (const o of [...history.styles.filter(h => h.project !== name), ...examples]) {
    const c = compare(m, o);
    if (!nearest || c.paper < nearest.c.paper) nearest = {o, c};
    if (c.reasons.length) {
      console.log(`[fail] style "${m.style}" repeats "${o.style}" (${o.project}): ${c.reasons.join('; ')}`);
      bad++;
    }
  }
  console.log(`[styles] ${m.style}: paper ${m.bg} ink ${m.text} accents ${m.accents.join(' ')} fonts ${m.fonts.join(', ') || '-'}${nearest ? `; nearest earlier style: ${nearest.o.style} (${nearest.o.project}, paper ΔE ${nearest.c.paper.toFixed(0)})` : ''}`);
}
console.log(`[styles] ${mine.length} style(s) checked against ${history.styles.length} earlier video style(s) and ${examples.length} format example(s): ${bad ? `${bad} problem(s)` : 'new'}`);
process.exitCode = bad ? 1 : 0;
