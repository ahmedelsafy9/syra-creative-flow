#!/usr/bin/env node
// Check a rendered video the way an editor would, before anyone sees it.
//
//   node validate-video.mjs <video.mp4> --project <project> [--audio narration.wav] [--scale 0.5] [--times 3.5,12]
//                                       [--partial --offset 12]   the video is a range starting at second 12 of the project
//
// Hard checks (exit code 1):
//   format      H.264 / yuv420p, the canvas size and aspect ratio, the frame rate
//   length      video length == what the scenes add up to (output/sense.json), ± 1.5 frames
//   audio       an audio stream exists when one was expected; audio and picture end together
//   sync        the audio in the render lines up with the source audio (cross-correlation at 3 points)
//   blank       no black frames; the video is not an empty board from start to end
// Soft checks (printed, exit code 0):
//   empty board for a long stretch, frozen picture for a long stretch, ink touching the top/left
//   edge at the end of a scene, plus everything the scenes reported themselves (late or rushed pen,
//   content outside the frame, text on text, lines through text, fonts that did not load).
// It also writes <video>_sheet.png (start, middle, end, every scene a third in / two thirds in / done)
// and <video>_qa.json. LOOK at the sheet: a clean report does not mean the video is good.
import fs from 'node:fs';
import path from 'node:path';
import {findBinary, parseArgs, probe, readJson, run, tc} from './lib.mjs';
import {makeSheet} from './sheet-lib.mjs';

const a = parseArgs(process.argv.slice(2), {partial: 'bool'});
const video = path.resolve(a._[0] ?? '');
if (!a._[0] || !fs.existsSync(video)) {
  console.error('[error] usage: node validate-video.mjs <video.mp4> --project <project> [--audio file] [--partial]');
  process.exit(1);
}
const project = a.project ? path.resolve(a.project) : null;
const ffmpeg = findBinary('ffmpeg', project);
const sense = project ? readJson(path.join(project, 'output', 'sense.json'), null) : null;
const sb = project ? readJson(path.join(project, 'src', 'storyboard.json'), {}) : {};
const scale = parseFloat(a.scale ?? '1');
const offset = parseFloat(a.offset ?? '0'); // where this clip starts on the project's timeline
const hard = [], soft = [];
const v = probe(video, project);

// ---------------------------------------------------------------- format
if (!v.hasVideo) hard.push('no video stream');
const expW = Math.round((sense?.width ?? sb.canvas?.width ?? 1920) * scale), expH = Math.round((sense?.height ?? sb.canvas?.height ?? 1080) * scale);
const expFps = sense?.fps ?? sb.canvas?.fps ?? 30;
if (v.width !== expW || v.height !== expH) hard.push(`size is ${v.width}×${v.height}, expected ${expW}×${expH}`);
if (Math.abs(v.width / v.height - expW / expH) > 0.01) hard.push(`aspect ratio is ${(v.width / v.height).toFixed(3)}, expected ${(expW / expH).toFixed(3)}`);
if (Math.abs(v.fps - expFps) > 0.01) hard.push(`frame rate is ${v.fps.toFixed(3)}, expected ${expFps}`);
if (v.videoCodec !== 'h264') soft.push(`video codec is ${v.videoCodec}, expected h264`);
if (v.pixFmt !== 'yuv420p') soft.push(`pixel format is ${v.pixFmt}; yuv420p plays everywhere`);

// ---------------------------------------------------------------- length
const vd = v.videoDuration ?? v.duration;
if (sense && !a.partial && Math.abs(vd - sense.duration) > 1.5 / expFps) hard.push(`length mismatch: video ${vd.toFixed(3)}s, the scenes add up to ${sense.duration.toFixed(3)}s`);
if (sense && !a.partial) {
  for (const s of sb.scenes ?? []) {
    const rep = Object.values(sense.reports ?? {}).find(r => r.storyboard === s.id);
    const sc = rep && sense.scenes.find(x => x.name === rep.scene);
    if (sc && Math.abs(sc.start - s.start) > 2 / expFps) hard.push(`scene "${s.id}" starts at ${sc.start.toFixed(2)}s in the video but at ${s.start.toFixed(2)}s in the storyboard: scene lengths do not add up (check that every scene plays to its end and the order in project.ts)`);
  }
}

// ---------------------------------------------------------------- audio
const srcAudio = a.audio ? path.resolve(a.audio) : null;
const sync = [];
if (srcAudio && !v.hasAudio) hard.push('the video has NO audio stream, but an audio file was given');
if (v.hasAudio) {
  if (v.audioDuration != null && Math.abs(v.audioDuration - vd) > 0.12) hard.push(`audio (${v.audioDuration.toFixed(2)}s) and picture (${vd.toFixed(2)}s) do not end together`);
  if (srcAudio && !a.partial) {
    const ad = probe(srcAudio, project).duration;
    if (vd < ad - 0.05) hard.push(`the video (${vd.toFixed(2)}s) is shorter than the source audio (${ad.toFixed(2)}s): speech is cut off`);
    const sr = 8000, win = 6;
    const pcm = (file, start) => {
      const r = run(ffmpeg, ['-v', 'error', '-ss', start.toFixed(3), '-t', String(win), '-i', file, '-vn', '-ac', '1', '-ar', String(sr), '-f', 's16le', '-'], {encoding: null});
      return new Int16Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length >> 1);
    };
    for (const frac of [0.1, 0.5, 0.85]) {
      const start = Math.max(0, ad * frac - win / 2);
      const x = pcm(srcAudio, start), y = pcm(video, start);
      const n = Math.min(x.length, y.length);
      if (n < sr) continue;
      let best = 0, bestLag = 0, energy = 0;
      const maxLag = Math.round(sr * 0.4);
      for (let i = 0; i < n; i++) energy += Math.abs(x[i]);
      if (energy / n < 30) continue; // silence there: nothing to line up
      for (let lag = -maxLag; lag <= maxLag; lag += 1) {
        let sum = 0;
        for (let i = Math.max(0, -lag); i < Math.min(n, n - lag); i += 2) sum += x[i] * y[i + lag];
        if (sum > best) (best = sum), (bestLag = lag);
      }
      const ms = (bestLag / sr) * 1000;
      sync.push({at: +start.toFixed(2), lagMs: +ms.toFixed(1)});
      if (Math.abs(ms) > (1000 / expFps) * 1.5) hard.push(`audio is ${ms.toFixed(0)} ms off at ${tc(start)}`);
    }
  }
}

// ---------------------------------------------------------------- blank / frozen stretches
const SW = 96, SH = 54, RATE = 2;
const raw = run(ffmpeg, ['-v', 'error', '-i', video, '-vf', `fps=${RATE},scale=${SW}:${SH},format=gray`, '-f', 'rawvideo', '-'], {encoding: null}).stdout;
const count = Math.floor(raw.length / (SW * SH));
const stats = [];
for (let f = 0; f < count; f++) {
  let sum = 0, sq = 0;
  const o = f * SW * SH;
  for (let i = 0; i < SW * SH; i++) (sum += raw[o + i]), (sq += raw[o + i] * raw[o + i]);
  const mean = sum / (SW * SH);
  let diff = 0;
  if (f > 0) for (let i = 0; i < SW * SH; i++) diff += Math.abs(raw[o + i] - raw[o - SW * SH + i]);
  stats.push({t: f / RATE, mean, sd: Math.sqrt(Math.max(0, sq / (SW * SH) - mean * mean)), diff: diff / (SW * SH)});
}
const stretches = (test, minSec) => {
  const out = [];
  let start = null;
  stats.forEach((s, i) => {
    const hit = test(s);
    if (hit && start == null) start = s.t;
    if ((!hit || i === stats.length - 1) && start != null) {
      const endT = hit ? s.t + 1 / RATE : s.t;
      if (endT - start >= minSec) out.push([start, endT]);
      start = null;
    }
  });
  return out;
};
const black = stretches(s => s.mean < 10 && s.sd < 4, 0.5);
const blank = stretches(s => s.sd < 0.9, 0);
const blankTotal = blank.reduce((n, b) => n + b[1] - b[0], 0);
for (const b of black) hard.push(`black frames ${tc(b[0])}–${tc(b[1])}`);
if (count && blankTotal > (count / RATE) * 0.9) hard.push('the picture is a uniform colour almost from start to end: nothing was drawn');
for (const b of blank.filter(x => x[1] - x[0] >= 2.5)) soft.push(`empty board ${tc(b[0])}–${tc(b[1])} (${(b[1] - b[0]).toFixed(1)}s): intended?`);
for (const b of stretches(s => s.t > 0 && s.diff < 0.004, 6)) soft.push(`picture frozen ${tc(b[0])}–${tc(b[1])} (${(b[1] - b[0]).toFixed(1)}s): a finished board that sits should be gaining something`);

// ---------------------------------------------------------------- what the scenes reported (layout, pen, fonts)
if (sense) {
  for (const [scene, rep] of Object.entries(sense.reports ?? {})) for (const w of rep.warnings ?? []) soft.push(`${scene}: ${w}`);
  for (const l of sense.logs ?? []) (l.level === 'error' ? hard : soft).push(`scene log: ${l.message}`);
} else if (project) soft.push('no output/sense.json: layout and pen checks were skipped (run render-video.mjs --check-only)');

// ---------------------------------------------------------------- frames to look at
const times = new Set([0.5, vd / 2, Math.max(0, vd - 0.2)]);
if (sense && !a.partial) for (const sc of sense.scenes) for (const f of [0.33, 0.66, 0.97]) times.add(sc.start + (sc.end - sc.start) * f);
for (const t of String(a.times ?? '').split(',').map(Number)) if (Number.isFinite(t) && t > 0) times.add(t);
const list = [...times].filter(t => t >= 0 && t < vd).sort((x, y) => x - y);
const tmp = fs.mkdtempSync(path.join(path.dirname(video), '.qa-'));
const shots = [];
for (const t of list) {
  const file = path.join(tmp, `${t.toFixed(2).padStart(8, '0')}.png`);
  run(ffmpeg, ['-v', 'error', '-y', '-ss', t.toFixed(3), '-i', video, '-frames:v', '1', '-vf', 'scale=640:-2', '-update', '1', file], {allowFail: true});
  const scene = sense?.scenes.find(s => t + offset >= s.start && t + offset < s.end)?.name ?? '';
  if (fs.existsSync(file)) shots.push({file, label: `${tc(t + offset)}  ${scene}`, t, scene});
}
// ink on the top / left edge when a scene is finished usually means a clipped drawing (the hand enters from the bottom / right)
if (sense && !a.partial) {
  for (const sc of sense.scenes) {
    const shot = shots.find(s => Math.abs(s.t - (sc.start + (sc.end - sc.start) * 0.97)) < 0.02);
    if (!shot) continue;
    const g = run(ffmpeg, ['-v', 'error', '-i', shot.file, '-vf', 'scale=320:180,format=gray', '-f', 'rawvideo', '-'], {encoding: null}).stdout;
    // the paper's tone is read on the edges themselves: a large flat card or panel can be the most common
    // tone of the frame while the textured paper spreads over many tones
    const edge = [...Array.from({length: 320}, (_, x) => g[x]), ...Array.from({length: 180}, (_, y) => g[y * 320])].sort((p, q) => p - q);
    const paper = edge[Math.floor(edge.length / 2)];
    let top = 0, left = 0;
    for (let x = 0; x < 320; x++) if (Math.abs(g[x] - paper) > 45) top++;
    for (let y = 0; y < 180; y++) if (Math.abs(g[y * 320] - paper) > 45) left++;
    if (top > 2) soft.push(`${sc.name}: ink touches the top edge at the end of the scene (clipped?)`);
    if (left > 2) soft.push(`${sc.name}: ink touches the left edge at the end of the scene (clipped?)`);
  }
}
const sheetPath = video.replace(/\.\w+$/, '_sheet.png');
const sheets = shots.length ? makeSheet(shots, sheetPath, {cols: 3, cell: 640, ffmpeg, aspect: v.height / v.width}) : [];
fs.rmSync(tmp, {recursive: true, force: true});

// ---------------------------------------------------------------- report
const report = {video, checked: new Date().toISOString(), format: {width: v.width, height: v.height, fps: v.fps, codec: v.videoCodec, pixFmt: v.pixFmt, audioCodec: v.audioCodec}, duration: vd, expectedDuration: sense?.duration ?? null, audioDuration: v.audioDuration, sync, blankSeconds: +blankTotal.toFixed(1), framesSampled: count, sheets, hard, soft};
fs.writeFileSync(video.replace(/\.\w+$/, '_qa.json'), JSON.stringify(report, null, 2));
for (const m of hard) console.log(`[FAIL] ${m}`);
for (const m of soft) console.log(`[check] ${m}`);
console.log(`[qa] ${v.width}×${v.height} @ ${v.fps.toFixed(2)} fps, ${v.videoCodec}/${v.pixFmt}, ${tc(vd)}${sense ? ` (expected ${tc(sense.duration)})` : ''}, audio ${v.hasAudio ? `${v.audioCodec} ${tc(v.audioDuration ?? 0)}` : 'none'}${sync.length ? `, sync ${sync.map(s => `${s.lagMs}ms`).join(' / ')}` : ''}`);
console.log(`[qa] ${hard.length} failure(s), ${soft.length} thing(s) to check`);
for (const s of sheets) console.log(`[qa] contact sheet: ${s}`);
console.log('[qa] now LOOK at the sheet: does every drawing read? anything clipped, overlapping, off-style? is the hand where the ink is?');
process.exit(hard.length ? 1 : 0);
