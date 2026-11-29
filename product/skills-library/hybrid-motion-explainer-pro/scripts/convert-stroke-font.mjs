#!/usr/bin/env node
// Convert a single-line ("stroke") font into the JSON the whiteboard runtime writes with.
//
//   node convert-stroke-font.mjs <font.svg> <out.json> [--name my-font]
//   node convert-stroke-font.mjs --hershey <hersheytext.json> <face> <out.json> [--name my-font]
//
// Input 1: an SVG font whose glyphs are open centre-line paths made of M/L commands
//          (the EMS fonts shipped with the `hersheytext` npm package, OFL licensed).
// Input 2: a face of the Hershey fonts JSON from the same package (public-domain data).
// Output:  {name, source, license, em, ascent, descent, glyphs: {"A": {a: advance, s: [[x,y,x,y...], ...]}}}
//          with y pointing DOWN and the baseline at y = 0, in font units (em).
import fs from 'node:fs';

const args = process.argv.slice(2);
const nameIdx = args.indexOf('--name');
const name = nameIdx >= 0 ? args.splice(nameIdx, 2)[1] : null;

function polylines(d, flipY) {
  const out = [];
  let cur = null;
  const re = /([MLml])|(-?\d*\.?\d+(?:e-?\d+)?)/g;
  let m, nums = [];
  const flush = () => {
    for (let i = 0; i + 1 < nums.length; i += 2) cur.push(+nums[i], flipY ? -nums[i + 1] : +nums[i + 1]);
    nums = [];
  };
  while ((m = re.exec(d))) {
    if (m[1]) {
      if (cur) flush();
      if (m[1] === 'M' || m[1] === 'm') { cur = []; out.push(cur); }
    } else nums.push(parseFloat(m[2]));
  }
  if (cur) flush();
  return out.filter(s => s.length >= 2).map(s => s.map(v => Math.round(v * 10) / 10));
}

const decode = s => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");

let font;
if (args[0] === '--hershey') {
  const [, file, face, out] = args;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'))[face];
  if (!data) throw new Error(`no face "${face}"`);
  // Hershey glyphs: y down, cap top at y≈1, baseline at y≈22, units ≈ 21 per cap height.
  const glyphs = {' ': {a: 16, s: []}};
  data.chars.forEach((c, i) => {
    const ch = String.fromCharCode(33 + i);
    const s = polylines(c.d, false).map(p => p.map((v, k) => (k % 2 ? v - 22 : v)));
    glyphs[ch] = {a: c.o * 2, s};
  });
  font = {name: name ?? `hershey-${face}`, source: `Hershey ${data.name}`, license: 'Hershey fonts (public domain data, attribution: A. V. Hershey, U.S. NBS)', em: 32, ascent: 25, descent: 8, glyphs};
  fs.writeFileSync(out, JSON.stringify(font));
  console.log(`[font] ${font.name}: ${Object.keys(glyphs).length} glyphs -> ${out}`);
} else {
  const [file, out] = args;
  const svg = fs.readFileSync(file, 'utf8');
  const attr = (s, k) => (s.match(new RegExp(`${k}="([^"]*)"`)) ?? [])[1];
  const em = +attr(svg, 'units-per-em') || 1000;
  const defAdv = +attr(svg.match(/<font [^>]*>/)[0], 'horiz-adv-x') || em / 2;
  const meta = (svg.match(/<metadata>([\s\S]*?)<\/metadata>/) ?? [, ''])[1];
  const glyphs = {};
  for (const g of svg.matchAll(/<glyph\s+([^>]*?)\/>/g)) {
    const u = attr(g[1], 'unicode');
    if (u == null) continue;
    const ch = decode(u);
    if ([...ch].length !== 1) continue;
    glyphs[ch] = {a: +(attr(g[1], 'horiz-adv-x') ?? defAdv), s: polylines(attr(g[1], 'd') ?? '', true)};
  }
  font = {
    name: name ?? (attr(svg, 'font-family') ?? 'stroke-font').toLowerCase().replace(/\s+/g, '-'),
    source: (meta.match(/Font name:\s*(.*)/) ?? [, attr(svg, 'font-family')])[1]?.trim(),
    license: (meta.match(/License:\s*(.*)/) ?? [, 'see source font'])[1].trim(),
    credits: meta.trim().split('\n').map(s => s.trim()).filter(Boolean),
    em, ascent: +attr(svg, 'ascent') || 800, descent: Math.abs(+attr(svg, 'descent') || 200), glyphs,
  };
  fs.writeFileSync(out, JSON.stringify(font));
  console.log(`[font] ${font.name}: ${Object.keys(glyphs).length} glyphs -> ${out}`);
}
