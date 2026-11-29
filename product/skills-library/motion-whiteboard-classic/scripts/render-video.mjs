#!/usr/bin/env node
// Check, render, encode and QA in one go.
//
//   node render-video.mjs <project>                 final: lossless frames -> H.264 (CRF 16) + audio
//   node render-video.mjs <project> --preview       fast draft at half size through Motion Canvas' FFmpeg exporter
//   node render-video.mjs <project> --check-only    only measure: timings, what the pen does, warnings
//
//   --out file.mp4      default: output/<name>_vN.mp4 (never overwrites) or ..._preview.mp4
//   --audio file        default: audio/mix.* if present, else storyboard.audio.narration, else audio/narration.*; --no-audio for none
//   --from 12 --to 20   render only this range of seconds (the audio is cut to match)
//   --width --height --fps --scale     override the canvas in src/storyboard.json (default 1920×1080 @ 30)
//   --crf 16 --preset slow             encoder quality for the final
//   --keep-frames       keep the PNG sequence of a final render
//   --strict            stop when the scenes report warnings (late or rushed pen, clipped content, ...)
//   --no-qa             skip validate-video + contact sheet
//
// Motion Canvas renders in a browser. This script starts the project's dev server, opens the render
// harness (render.html) in headless Chrome/Edge, lets Motion Canvas' own renderer export every frame,
// then hands the frames to FFmpeg for the final encode and the audio.
import fs from 'node:fs';
import path from 'node:path';
import {SKILL, fail, findBinary, openHarness, parseArgs, probe, projectDir, readJson, run, runAsync, runHarness, tc} from './lib.mjs';

const a = parseArgs(process.argv.slice(2), {preview: 'bool', checkOnly: 'bool', keepFrames: 'bool', strict: 'bool', noQa: 'bool', noAudio: 'bool'});
const project = projectDir(a._[0]);
const sb = readJson(path.join(project, 'src', 'storyboard.json'), {});
const canvas = {width: 1920, height: 1080, fps: 30, ...(sb.canvas ?? {})};
const width = parseInt(a.width ?? canvas.width, 10), height = parseInt(a.height ?? canvas.height, 10), fps = parseFloat(a.fps ?? canvas.fps);
const scale = parseFloat(a.scale ?? (a.preview ? 0.5 : 1));
const from = parseFloat(a.from ?? '0'), to = a.to != null ? parseFloat(a.to) : null;
const outDir = path.join(project, 'output');
fs.mkdirSync(outDir, {recursive: true});
const ffmpeg = findBinary('ffmpeg', project);
const name = path.basename(project);

function pickAudio() {
  if (a.noAudio) return null;
  if (a.audio) {
    const f = path.resolve(a.audio);
    if (!fs.existsSync(f)) fail(`audio not found: ${f}`);
    return f;
  }
  const dir = path.join(project, 'audio');
  const first = stem => ['wav', 'm4a', 'mp3', 'flac', 'ogg'].map(e => path.join(dir, `${stem}.${e}`)).find(f => fs.existsSync(f));
  const mix = first('mix');
  if (mix) return mix;
  if (sb.audio?.narration) {
    const f = path.resolve(project, sb.audio.narration);
    if (!fs.existsSync(f)) fail(`src/storyboard.json names the narration ${sb.audio.narration}, but that file does not exist`);
    return f;
  }
  return first('narration') ?? null;
}
const audio = pickAudio();

const t0 = Date.now();
const h = await openHarness(project);
let info;
try {
  // 1. measure: run every scene once, collect what the pen really does
  const st = await runHarness(h, {mode: 'info', w: width, h: height, fps, scale: 1});
  info = st.info;
  const sense = {project: name, generated: new Date().toISOString(), fps, width, height, duration: info.duration, frames: info.frames, scenes: info.scenes, reports: info.reports, logs: st.logs};
  fs.writeFileSync(path.join(outDir, 'sense.json'), JSON.stringify(sense, null, 2));
  console.log(`[render] ${info.scenes.length} scene(s), ${tc(info.duration)} (${info.frames} frames @ ${fps} fps, ${width}×${height})`);
  for (const sc of info.scenes) console.log(`         ${sc.name.padEnd(18)} ${tc(sc.start)} – ${tc(sc.end)}`);
  let warnings = 0;
  for (const [scene, rep] of Object.entries(info.reports)) for (const w of rep.warnings ?? []) console.log(`[warn] ${scene}: ${w}`), warnings++;
  for (const l of st.logs ?? []) console.log(`[${l.level}] ${l.message}`), warnings++;
  // scenes against the storyboard
  for (const s of sb.scenes ?? []) {
    const rep = Object.values(info.reports).find(r => r.storyboard === s.id);
    if (!rep) console.log(`[warn] storyboard scene "${s.id}" is not used by any scene file (new Whiteboard(view, {scene: '${s.id}'}))`), warnings++;
  }
  if (audio) {
    const ad = probe(audio, project).duration;
    if (info.duration < ad - 0.05) console.log(`[warn] the video (${tc(info.duration)}) is shorter than the audio (${tc(ad)}): the end of the audio would be cut. Extend the last scene.`), warnings++;
    else if (info.duration > ad + 6) console.log(`[warn] the video runs ${(info.duration - ad).toFixed(1)}s past the end of the audio`), warnings++;
  }
  console.log(`[render] measured in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${path.join(outDir, 'sense.json')}${warnings ? `  (${warnings} warning(s))` : ''}`);
  if (warnings && a.strict) fail('warnings in strict mode: fix them or render without --strict');
  if (a.checkOnly) {
    await h.close();
    process.exit(0);
  }

  // 2. render
  const png = !a.preview;
  const seqDir = path.join(outDir, 'project');
  if (png) fs.rmSync(seqDir, {recursive: true, force: true});
  fs.rmSync(path.join(outDir, 'project.mp4'), {force: true});
  const end = Math.min(info.duration, to ?? info.duration);
  const total = Math.round((end - from) * fps);
  const t1 = Date.now();
  let shown = 0;
  await runHarness(
    h,
    {mode: 'render', exporter: png ? 'png' : 'ffmpeg', w: width, h: height, fps, scale, from, to: to ?? ''},
    {
      onProgress: s => {
        const done = Math.max(0, s.frame - Math.round(from * fps));
        if (s.state === 'rendering' && done - shown >= fps * 5) {
          shown = done;
          const rate = done / ((Date.now() - t1) / 1000);
          console.log(`[render] frame ${done}/${total}  ${rate.toFixed(1)} fps  ~${Math.max(0, (total - done) / rate).toFixed(0)}s left`);
        }
      },
    },
  );
  console.log(`[render] ${total} frames exported in ${((Date.now() - t1) / 1000).toFixed(1)}s (${(total / ((Date.now() - t1) / 1000)).toFixed(1)} fps)`);
} finally {
  await h.close();
}

// 3. encode + audio
let out = a.out ? path.resolve(a.out) : null;
if (!out) {
  for (let n = 1; ; n++) {
    out = path.join(outDir, `${name}_v${n}${a.preview ? '_preview' : ''}.mp4`);
    if (!fs.existsSync(out)) break;
  }
}
const end = Math.min(info.duration, to ?? info.duration);
const length = end - from;
const args = ['-v', 'error', '-y'];
if (a.preview) {
  const mc = path.join(outDir, 'project.mp4');
  if (!fs.existsSync(mc)) fail(`Motion Canvas did not write ${mc}`);
  args.push('-i', mc);
} else {
  const seqDir = path.join(outDir, 'project');
  const frames = fs.existsSync(seqDir) ? fs.readdirSync(seqDir).filter(f => f.endsWith('.png')).sort() : [];
  if (!frames.length) fail(`no frames in ${seqDir}`);
  args.push('-framerate', String(fps), '-start_number', String(parseInt(frames[0], 10)), '-i', path.join(seqDir, '%06d.png'));
}
if (audio) args.push('-ss', from.toFixed(3), '-t', length.toFixed(3), '-i', audio);
args.push('-map', '0:v:0');
if (a.preview) args.push('-c:v', 'copy');
else args.push('-c:v', 'libx264', '-preset', String(a.preset ?? 'slow'), '-crf', String(a.crf ?? 16), '-pix_fmt', 'yuv420p', '-r', String(fps), '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2');
// the voice is never altered: it is only encoded to AAC and padded with silence to the picture's length
if (audio) args.push('-map', '1:a:0', '-c:a', 'aac', '-b:a', '256k', '-af', 'apad', '-t', length.toFixed(3));
args.push('-movflags', '+faststart', out);
const t2 = Date.now();
await runAsync(ffmpeg, args);
console.log(`[render] encoded in ${((Date.now() - t2) / 1000).toFixed(1)}s -> ${out}${audio ? `  (audio: ${path.relative(project, audio)})` : '  (no audio)'}`);
if (!a.preview && !a.keepFrames) fs.rmSync(path.join(outDir, 'project'), {recursive: true, force: true});
fs.rmSync(path.join(outDir, 'project.mp4'), {force: true});
fs.writeFileSync(path.join(outDir, 'last_render.txt'), out);

// 4. QA
if (!a.noQa) {
  const qa = [path.join(SKILL, 'scripts', 'validate-video.mjs'), out, '--project', project];
  if (audio) qa.push('--audio', audio);
  if (from || to != null) qa.push('--partial', '--offset', String(from));
  if (a.preview) qa.push('--scale', String(scale));
  const r = run(process.execPath, qa, {stdio: 'inherit', allowFail: true});
  if (r.status !== 0) fail('QA found hard failures: fix them before showing the video to anyone.');
}
console.log(`[render] done in ${((Date.now() - t0) / 1000).toFixed(0)}s total.`);
