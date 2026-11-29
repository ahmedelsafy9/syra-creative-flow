#!/usr/bin/env node
// The motion and audio critic: evidence about the rendered master that stills cannot give.
//
//   node critic.mjs <video.mp4> --project <project> [--fps-analysis 30]
//
// Motion (every frame, decoded small and grey):
//   - inactive stretches: the picture barely changes for more than 2.5 s while the narrator is speaking
//   - jumps: a single-frame change far above its neighbours, away from scene boundaries (a pop or a cut nobody planned)
//   - flicker: frame i differs from both neighbours while i-1 and i+1 match each other
//   - motion energy per scene (mean change per frame), so a scene that is much busier or stiller than the rest stands out
// Audio: peak, clipping, integrated loudness of the master's sound; the narration file is compared for length.
// Filmstrips: each scene sampled at 4 fps and each transition at 10 fps into contact sheets
//   (production/filmstrips/*.png) for a human-style look at motion: spacing, easing, continuity.
// Writes production/critic.json. It flags; it does not judge taste. Look at the strips.
import fs from 'node:fs';
import path from 'node:path';
import {fail, findBinary, parseArgs, probe, projectDir, readJson, run, tc} from './lib.mjs';
import {makeSheet} from './sheet-lib.mjs';

const a = parseArgs(process.argv.slice(2));
const video = path.resolve(a._[0] ?? '');
if (!fs.existsSync(video)) fail(`no video ${video}`);
const project = projectDir(a.project);
const ffmpeg = findBinary('ffmpeg', project);
const sense = readJson(path.join(project, 'output', 'sense.json'), null);
const audioInfo = readJson(path.join(project, 'audio', 'audio.json'), null);
const outDir = path.join(project, 'production');
const stripDir = path.join(outDir, 'filmstrips');
// empty the folder rather than deleting it (an open shell or viewer inside it must not break the run)
fs.mkdirSync(stripDir, {recursive: true});
for (const f of fs.readdirSync(stripDir)) fs.rmSync(path.join(stripDir, f), {recursive: true, force: true});
const v = probe(video, project);
const fps = v.fps || 30;
const problems = [], notes = [];

// ------------------------------------------------------------------ motion
const SW = 160, SH = 90;
const raw = run(ffmpeg, ['-v', 'error', '-i', video, '-vf', `scale=${SW}:${SH},format=gray`, '-f', 'rawvideo', '-'], {encoding: null, maxBuffer: 1 << 30}).stdout;
const N = Math.floor(raw.length / (SW * SH));
const px = SW * SH;
const diff = new Float64Array(N);
const skip = new Float64Array(N); // difference between i-1 and i+1
for (let f = 1; f < N; f++) {
  let d = 0;
  for (let i = 0; i < px; i++) d += Math.abs(raw[f * px + i] - raw[(f - 1) * px + i]);
  diff[f] = d / px;
  if (f >= 2) {
    let s = 0;
    for (let i = 0; i < px; i += 3) s += Math.abs(raw[f * px + i] - raw[(f - 2) * px + i]);
    skip[f - 1] = (s / px) * 3;
  }
}
const boundaries = (sense?.scenes ?? []).map(s => Math.round(s.start * fps));
const nearBoundary = f => boundaries.some(b => Math.abs(b - f) <= 2);
const speech = audioInfo?.segments ?? [];
const speaking = t => speech.some(s => t >= s.start && t <= s.end);
// inactive while speaking
let run0 = null;
for (let f = 1; f <= N; f++) {
  const still = f < N && diff[f] < 0.08;
  if (still && run0 == null) run0 = f;
  if ((!still || f === N) && run0 != null) {
    const t0 = run0 / fps, t1 = f / fps;
    if (t1 - t0 > 2.5) {
      const spoken = Array.from({length: Math.ceil((t1 - t0) * 2)}, (_, k) => t0 + k / 2).filter(speaking).length / 2;
      if (spoken > 1.5) problems.push({type: 'inactive', t0, t1, text: `picture nearly still ${tc(t0)}–${tc(t1)} (${(t1 - t0).toFixed(1)} s) while the narration speaks: add a meaningful change or cut sooner`});
    }
    run0 = null;
  }
}
// jumps and flicker
for (let f = 3; f < N - 3; f++) {
  const local = [diff[f - 3], diff[f - 2], diff[f - 1], diff[f + 1], diff[f + 2], diff[f + 3]].sort((x, y) => x - y)[3];
  if (diff[f] > Math.max(10, local * 8) && !nearBoundary(f)) problems.push({type: 'jump', t: f / fps, text: `sudden single-frame change at ${tc(f / fps)} (Δ ${diff[f].toFixed(1)} vs ~${local.toFixed(1)} around it): a pop, an unplanned cut, or a flash (fine if it is a planned flash)`});
  if (diff[f] > 6 && diff[f + 1] > 6 && skip[f] < Math.min(diff[f], diff[f + 1]) * 0.25 && !nearBoundary(f)) problems.push({type: 'flicker', t: f / fps, text: `flicker at ${tc(f / fps)}: one frame differs from both neighbours, which match each other`});
}
// motion energy per scene
const energy = (sense?.scenes ?? []).map(s => {
  const f0 = Math.round(s.start * fps) + 1, f1 = Math.min(N - 1, Math.round(s.end * fps) - 1);
  let sum = 0, n = 0, moving = 0;
  for (let f = f0; f <= f1; f++) (sum += diff[f]), n++, (moving += diff[f] > 0.08 ? 1 : 0);
  return {scene: s.name, start: s.start, end: s.end, meanChange: +(sum / Math.max(1, n)).toFixed(3), movingShare: +(moving / Math.max(1, n)).toFixed(2)};
});
const med = [...energy.map(e => e.meanChange)].sort((x, y) => x - y)[Math.floor(energy.length / 2)] ?? 0;
for (const e of energy) {
  if (e.movingShare < 0.35) notes.push(`${e.scene}: moving in only ${(e.movingShare * 100).toFixed(0)} % of frames: deliberate stillness, or under-animated?`);
  if (med && e.meanChange > med * 4) notes.push(`${e.scene}: far busier than the other scenes (mean change ${e.meanChange} vs median ${med.toFixed(3)}): check it does not compete with the narration`);
}
// dedupe jumps close together
const seen = [];
const filtered = problems.filter(p => {
  const t = p.t ?? p.t0;
  if (seen.some(s => Math.abs(s - t) < 0.2)) return false;
  seen.push(t);
  return true;
});

// ------------------------------------------------------------------ audio
const audio = {};
if (v.hasAudio) {
  const st = run(ffmpeg, ['-v', 'info', '-i', video, '-vn', '-af', 'astats=metadata=0:reset=0,ebur128=peak=true', '-f', 'null', '-'], {allowFail: true}).stderr ?? '';
  const num = re => {
    const m = st.match(re);
    return m ? parseFloat(m[1]) : null;
  };
  audio.peakDb = num(/Overall[\s\S]*?Peak level dB:\s*(-?[\d.]+|-inf)/);
  // the loudness summary comes last; the running values before it start at -70 (silence floor)
  const summary = st.slice(st.lastIndexOf('Summary:'));
  const sum = re => {
    const m2 = summary.match(re);
    return m2 ? parseFloat(m2[1]) : null;
  };
  audio.integratedLufs = sum(/I:\s+(-?[\d.]+) LUFS/);
  audio.loudnessRangeLu = sum(/LRA:\s+(-?[\d.]+) LU/);
  audio.truePeakDbfs = sum(/Peak:\s+(-?[\d.]+) dBFS/);
  if (audio.truePeakDbfs != null && audio.truePeakDbfs > -0.5) filtered.push({type: 'audio', text: `true peak ${audio.truePeakDbfs} dBFS: risk of clipping`});
  if (audio.integratedLufs != null && (audio.integratedLufs < -30 || audio.integratedLufs > -9)) notes.push(`integrated loudness ${audio.integratedLufs} LUFS (speech is usually mastered around -16 to -14): the narration was not altered; mention it if delivery needs a level`);
  if (audioInfo?.duration && v.audioDuration && v.audioDuration < audioInfo.duration - 0.05) filtered.push({type: 'audio', text: `the master's audio (${v.audioDuration.toFixed(2)} s) is shorter than the narration (${audioInfo.duration.toFixed(2)} s): speech cut`});
} else filtered.push({type: 'audio', text: 'the master has no audio track'});

// ------------------------------------------------------------------ filmstrips
const grab = (t, file) => run(ffmpeg, ['-v', 'error', '-y', '-ss', Math.max(0, t).toFixed(3), '-i', video, '-frames:v', '1', '-vf', 'scale=480:-2', '-update', '1', file], {allowFail: true});
const tmp = path.join(stripDir, '_f');
fs.mkdirSync(tmp, {recursive: true});
const strips = [];
for (const s of sense?.scenes ?? []) {
  const files = [];
  const step = Math.max(0.25, (s.end - s.start) / 24);
  for (let t = s.start + 0.05, k = 0; t < s.end - 0.02 && k < 24; t += step, k++) {
    const f = path.join(tmp, `${s.name}_${k}.png`);
    grab(t, f);
    if (fs.existsSync(f)) files.push({file: f, label: `${s.name} ${tc(t)}`});
  }
  if (files.length) strips.push(...makeSheet(files, path.join(stripDir, `${s.name}.png`), {cols: 6, cell: 320, rows: 4, ffmpeg, aspect: v.height / v.width}));
}
for (const b of (sense?.scenes ?? []).slice(1)) {
  const files = [];
  for (let k = -5; k <= 6; k++) {
    const t = b.start + k / 10;
    const f = path.join(tmp, `tr_${b.name}_${k + 5}.png`);
    grab(t, f);
    if (fs.existsSync(f)) files.push({file: f, label: `${tc(t)}`});
  }
  if (files.length) strips.push(...makeSheet(files, path.join(stripDir, `transition_into_${b.name}.png`), {cols: 6, cell: 320, rows: 2, ffmpeg, aspect: v.height / v.width}));
}
fs.rmSync(tmp, {recursive: true, force: true});

const report = {video, checked: new Date().toISOString(), framesAnalysed: N, problems: filtered, notes, energy, audio, filmstrips: strips.map(s => path.relative(project, s)), reviewed: 'frames were analysed numerically; motion quality still needs a person or Claude to look at the filmstrips, and the sound to be heard'};
fs.writeFileSync(path.join(outDir, 'critic.json'), JSON.stringify(report, null, 2));
for (const p of filtered) console.log(`[critic] ${p.type}: ${p.text}`);
for (const n of notes) console.log(`[note] ${n}`);
console.log(`[critic] ${N} frames analysed; audio true peak ${audio.truePeakDbfs ?? '?'} dBFS, integrated ${audio.integratedLufs ?? '?'} LUFS, range ${audio.loudnessRangeLu ?? '?'} LU`);
console.log(`[critic] ${strips.length} filmstrip sheet(s) in ${path.relative(project, stripDir)}: look at them`);
process.exitCode = filtered.some(p => p.type === 'audio') ? 1 : 0;
