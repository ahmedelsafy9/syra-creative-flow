#!/usr/bin/env node
// Real frames in seconds, with no video render: seek the project to given times and save PNGs,
// then tile them into one contact sheet you can look at.
//
//   node stills.mjs <project> --at 1.5,4,9.2 [--scale 0.5] [--out output/stills] [--no-sheet] [--cols 3]
//   node stills.mjs <project> --every 2            one frame every 2 s over the whole video
//   node stills.mjs <project> --scene office --count 6   six frames spread over one scene
//   node stills.mjs <project> --auto               each scene half drawn and finished
import fs from 'node:fs';
import path from 'node:path';
import {fail, findBinary, openHarness, parseArgs, projectDir, readJson, run, runHarness, tc} from './lib.mjs';
import {makeSheet} from './sheet-lib.mjs';

const a = parseArgs(process.argv.slice(2), {noSheet: 'bool', auto: 'bool'});
const project = projectDir(a._[0]);
const sb = readJson(path.join(project, 'src', 'storyboard.json'), {});
const canvas = {width: 1920, height: 1080, fps: 30, ...(sb.canvas ?? {})};
const scale = parseFloat(a.scale ?? '0.5');
const outDir = path.resolve(project, a.out ?? 'output/stills');
fs.mkdirSync(outDir, {recursive: true});

const h = await openHarness(project);
try {
  const st = await runHarness(h, {mode: 'stills', w: canvas.width, h: canvas.height, fps: canvas.fps, scale});
  const info = st.info;
  let times = [];
  if (a.at) times = String(a.at).split(',').map(Number).filter(Number.isFinite);
  else if (a.every) for (let t = 0; t < info.duration; t += parseFloat(a.every)) times.push(+t.toFixed(3));
  else if (a.scene) {
    const sc = info.scenes.find(s => s.name === a.scene);
    if (!sc) fail(`no scene "${a.scene}". Scenes: ${info.scenes.map(s => s.name).join(', ')}`);
    const n = parseInt(a.count ?? '6', 10);
    for (let i = 0; i < n; i++) times.push(+(sc.start + ((sc.end - sc.start) * (i + 0.5)) / n).toFixed(3));
  } else {
    // --auto: every scene a third in, two thirds in and just before it ends
    for (const sc of info.scenes) for (const f of [0.33, 0.66, 0.97]) times.push(+(sc.start + (sc.end - sc.start) * f).toFixed(3));
  }
  times = [...new Set(times.filter(t => t >= 0 && t < info.duration))].sort((x, y) => x - y);
  if (!times.length) fail('no times inside the video. Its length is ' + tc(info.duration));
  const files = [];
  for (const t of times) {
    const r = await h.page.evaluate(sec => window.__wbApi.still(sec), t);
    const file = path.join(outDir, `${t.toFixed(2).padStart(7, '0')}.png`);
    fs.writeFileSync(file, Buffer.from(r.data.slice(r.data.indexOf(',') + 1), 'base64'));
    files.push({file, label: `${tc(t)}  ${r.scene}`});
  }
  const logs = await h.page.evaluate(() => window.__wb.logs);
  for (const l of logs) console.log(`[${l.level}] ${l.message}`);
  console.log(`[stills] ${files.length} frame(s) -> ${outDir}`);
  if (!a.noSheet) {
    const sheet = path.join(outDir, 'sheet.png');
    makeSheet(files, sheet, {cols: parseInt(a.cols ?? '3', 10), cell: parseInt(a.cell ?? '640', 10), ffmpeg: findBinary('ffmpeg', project), aspect: canvas.height / canvas.width});
    console.log(`[stills] contact sheet: ${sheet}  <- open it and LOOK`);
  }
} finally {
  await h.close();
}
process.exit(0);
