#!/usr/bin/env node
// One image of labelled thumbnails from a rendered video, to LOOK at.
//
//   node generate-contact-sheet.mjs <video.mp4> [--count 12 | --every 3 | --at 1,5,9] [--cols 4] [--cell 480] [--out sheet.png]
//   node generate-contact-sheet.mjs <folder of images> [--cols 4]
// With --project <dir> each thumbnail is labelled with its scene (from output/sense.json).
import fs from 'node:fs';
import path from 'node:path';
import {fail, findBinary, parseArgs, probe, readJson, run, tc} from './lib.mjs';
import {makeSheet} from './sheet-lib.mjs';

const a = parseArgs(process.argv.slice(2));
const src = path.resolve(a._[0] ?? '');
if (!a._[0] || !fs.existsSync(src)) fail('usage: node generate-contact-sheet.mjs <video.mp4 | folder> [--count 12] [--cols 4] [--out sheet.png]');
const ffmpeg = findBinary('ffmpeg');
const cols = parseInt(a.cols ?? '4', 10), cell = parseInt(a.cell ?? '480', 10);
let files = [], aspect = 9 / 16, tmp = null;
if (fs.statSync(src).isDirectory()) {
  files = fs.readdirSync(src).filter(f => /\.(png|jpe?g|webp)$/i.test(f) && !/sheet/.test(f)).sort().map(f => ({file: path.join(src, f), label: f.replace(/\.\w+$/, '')}));
  if (files.length) {
    const m = probe(files[0].file);
    aspect = m.height / m.width;
  }
} else {
  const v = probe(src);
  aspect = v.height / v.width;
  const sense = a.project ? readJson(path.join(path.resolve(a.project), 'output', 'sense.json'), null) : null;
  let times = [];
  if (a.at) times = String(a.at).split(',').map(Number);
  else if (a.every) for (let t = 0; t < v.duration; t += parseFloat(a.every)) times.push(t);
  else {
    const n = parseInt(a.count ?? '12', 10);
    for (let i = 0; i < n; i++) times.push((v.duration * (i + 0.5)) / n);
  }
  tmp = fs.mkdtempSync(path.join(path.dirname(src), '.sheet-'));
  for (const t of times.filter(t => t >= 0 && t < v.duration)) {
    const file = path.join(tmp, `${t.toFixed(2).padStart(8, '0')}.png`);
    run(ffmpeg, ['-v', 'error', '-y', '-ss', t.toFixed(3), '-i', src, '-frames:v', '1', '-vf', `scale=${cell}:-2`, '-update', '1', file]);
    files.push({file, label: `${tc(t)}  ${sense?.scenes.find(s => t >= s.start && t < s.end)?.name ?? ''}`});
  }
}
if (!files.length) fail('nothing to put on the sheet');
const out = path.resolve(a.out ?? (fs.statSync(src).isDirectory() ? path.join(src, 'sheet.png') : src.replace(/\.\w+$/, '_sheet.png')));
const sheets = makeSheet(files, out, {cols, cell, rows: parseInt(a.rows ?? '4', 10), ffmpeg, aspect});
if (tmp) fs.rmSync(tmp, {recursive: true, force: true});
for (const s of sheets) console.log(`[sheet] ${s}`);
