#!/usr/bin/env node
// Pull frames out of a rendered video.
//
//   node extract-frames.mjs <video.mp4> --at 3.5,12,40.2 [--out dir] [--width 1920]
//   node extract-frames.mjs <video.mp4> --every 2          one frame every 2 seconds
//   node extract-frames.mjs <video.mp4> --count 12         12 frames spread evenly
// Frames are named by their time: 0012.00.png. To get frames WITHOUT rendering a video, use stills.mjs.
import fs from 'node:fs';
import path from 'node:path';
import {fail, findBinary, parseArgs, probe, run} from './lib.mjs';

const a = parseArgs(process.argv.slice(2));
const video = path.resolve(a._[0] ?? '');
if (!a._[0] || !fs.existsSync(video)) fail('usage: node extract-frames.mjs <video.mp4> --at 1,2,3 | --every 2 | --count 12 [--out dir] [--width 1920]');
const ffmpeg = findBinary('ffmpeg');
const d = probe(video).duration;
let times = [];
if (a.at) times = String(a.at).split(',').map(Number);
else if (a.every) for (let t = 0; t < d; t += parseFloat(a.every)) times.push(t);
else {
  const n = parseInt(a.count ?? '12', 10);
  for (let i = 0; i < n; i++) times.push((d * (i + 0.5)) / n);
}
times = times.filter(t => Number.isFinite(t) && t >= 0 && t < d);
if (!times.length) fail(`no times inside the video (it is ${d.toFixed(2)}s long)`);
const out = path.resolve(a.out ?? video.replace(/\.\w+$/, '_frames'));
fs.mkdirSync(out, {recursive: true});
for (const t of times) {
  const file = path.join(out, `${t.toFixed(2).padStart(7, '0')}.png`);
  run(ffmpeg, ['-v', 'error', '-y', '-ss', t.toFixed(3), '-i', video, '-frames:v', '1', ...(a.width ? ['-vf', `scale=${parseInt(a.width, 10)}:-2`] : []), '-update', '1', file]);
}
console.log(`[frames] ${times.length} frame(s) -> ${out}`);
