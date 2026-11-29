#!/usr/bin/env node
// Build the sound track: narration + optional music + optional sound effects -> <project>/audio/mix.wav
//
//   node mix-audio.mjs <project> [--music file] [--music-gain -22] [--duck 8] [--pen] [--pen-gain -30]
//                      [--sfx sfx.json] [--tail 1.0] [--length seconds]
//
//   --music      a music bed: looped to length, lowered to --music-gain dB, ducked a further --duck dB
//                under speech (side-chain from the narration), faded out at the end
//   --pen        synthesise a soft marker-on-board sound for every stroke the pen draws
//                (needs output/sense.json: run render-video.mjs --check-only first)
//   --sfx        a JSON list of one-shots: [{"file": "audio/pop.wav", "at": 12.4, "gain": -8}, ...]
//                ("at" is seconds on the video timeline; paths are relative to the project)
//
// The narration itself is not processed: no gain, no filter, no limiter, no trimming. It is only
// summed with the other layers (the script warns if that sum would clip). render-video.mjs picks audio/mix.wav up automatically when it exists; delete it to
// go back to the bare narration.
import fs from 'node:fs';
import path from 'node:path';
import {fail, findBinary, parseArgs, probe, projectDir, readJson, run, tc} from './lib.mjs';

const a = parseArgs(process.argv.slice(2), {pen: 'bool'});
const project = projectDir(a._[0]);
const dir = path.join(project, 'audio');
const sb = readJson(path.join(project, 'src', 'storyboard.json'), {});
const sense = readJson(path.join(project, 'output', 'sense.json'), null);
const ffmpeg = findBinary('ffmpeg', project);
const narration = sb.audio?.narration ? path.resolve(project, sb.audio.narration) : ['wav', 'm4a', 'mp3', 'flac'].map(e => path.join(dir, `narration.${e}`)).find(f => fs.existsSync(f));
if (!narration || !fs.existsSync(narration)) fail('no narration: run analyze-audio.mjs first, or set audio.narration in src/storyboard.json');
const nd = probe(narration, project).duration;
const length = parseFloat(a.length ?? (sense?.duration ?? nd + parseFloat(a.tail ?? '1')));
const SR = 48000;

const inputs = ['-i', narration];
const chains = [`[0:a]aresample=${SR},aformat=channel_layouts=stereo,apad,atrim=0:${length.toFixed(3)}[voice]`];
const layers = ['[voice]'];
let n = 1;

if (a.music) {
  const music = path.resolve(a.music);
  if (!fs.existsSync(music)) fail(`music not found: ${music}`);
  inputs.push('-stream_loop', '-1', '-i', music);
  const gain = parseFloat(a.musicGain ?? '-22'), duck = parseFloat(a.duck ?? '8');
  const ratio = Math.max(1.5, duck / 2).toFixed(1);
  chains.push(`[${n}:a]aresample=${SR},aformat=channel_layouts=stereo,atrim=0:${length.toFixed(3)},volume=${gain}dB,afade=t=in:d=0.8,afade=t=out:st=${Math.max(0, length - 1.6).toFixed(3)}:d=1.6[bed]`);
  chains.push(`[voice]asplit=2[voice2][key]`);
  layers[0] = '[voice2]';
  chains.push(`[bed][key]sidechaincompress=threshold=0.02:ratio=${ratio}:attack=40:release=450:makeup=1[music]`);
  layers.push('[music]');
  n++;
}

if (a.pen) {
  if (!sense) fail('--pen needs output/sense.json: run render-video.mjs <project> --check-only first');
  // every pen stroke on the video timeline
  const strokes = [];
  for (const sc of sense.scenes) {
    const rep = sense.reports?.[sc.name];
    if (!rep) continue;
    const origin = rep.storyboard != null && rep.origin != null ? rep.origin : sc.start;
    for (const op of rep.ops) if (op.kind !== 'wash' && op.times) for (const [s, e] of op.times) strokes.push([origin + s, origin + e, op.kind]);
  }
  const total = Math.ceil(length * SR);
  const pcm = new Int16Array(total);
  let seed = 20261116;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // band-passed noise (a felt tip dragging on a board), shaped by an envelope per stroke
  const env = new Float32Array(total);
  for (const [s, e, kind] of strokes) {
    const i0 = Math.max(0, Math.floor(s * SR)), i1 = Math.min(total, Math.ceil(e * SR));
    const atk = 0.012 * SR, rel = 0.05 * SR, level = kind === 'draw' ? 1 : 0.8;
    for (let i = i0; i < Math.min(total, i1 + rel); i++) {
      const up = Math.min(1, (i - i0) / atk), down = i < i1 ? 1 : Math.max(0, 1 - (i - i1) / rel);
      env[i] = Math.max(env[i], up * down * level);
    }
  }
  let lp1 = 0, lp2 = 0, hp = 0, prev = 0, wob = 0;
  for (let i = 0; i < total; i++) {
    if (env[i] === 0) {
      prev = 0;
      continue;
    }
    const white = rand() * 2 - 1;
    lp1 += 0.42 * (white - lp1); // ~4 kHz low-pass
    lp2 += 0.42 * (lp1 - lp2);
    hp += 0.08 * (lp2 - hp); // remove the low rumble
    const band = lp2 - hp;
    wob += 0.0009 * (rand() * 2 - 1 - wob); // slow pressure changes
    const v = band * env[i] * (0.75 + 9 * Math.abs(wob));
    pcm[i] = Math.max(-32767, Math.min(32767, Math.round((v * 0.7 + prev * 0.3) * 30000)));
    prev = v;
  }
  const wav = Buffer.alloc(44 + total * 2);
  wav.write('RIFF', 0), wav.writeUInt32LE(36 + total * 2, 4), wav.write('WAVEfmt ', 8), wav.writeUInt32LE(16, 16), wav.writeUInt16LE(1, 20), wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(SR, 24), wav.writeUInt32LE(SR * 2, 28), wav.writeUInt16LE(2, 32), wav.writeUInt16LE(16, 34), wav.write('data', 36), wav.writeUInt32LE(total * 2, 40);
  Buffer.from(pcm.buffer).copy(wav, 44);
  const penFile = path.join(dir, 'pen.wav');
  fs.writeFileSync(penFile, wav);
  inputs.push('-i', penFile);
  chains.push(`[${n}:a]aformat=channel_layouts=stereo,volume=${parseFloat(a.penGain ?? '-30')}dB[pen]`);
  layers.push('[pen]');
  n++;
  console.log(`[mix] pen sound: ${strokes.length} strokes -> ${path.relative(project, penFile)}`);
}

if (a.sfx) {
  const list = readJson(path.resolve(a.sfx), null);
  if (!Array.isArray(list)) fail(`${a.sfx} must be a JSON list of {"file", "at", "gain"}`);
  for (const fx of list) {
    const file = path.resolve(project, fx.file);
    if (!fs.existsSync(file)) fail(`sound effect not found: ${file}`);
    inputs.push('-i', file);
    const ms = Math.max(0, Math.round((fx.at ?? 0) * 1000));
    chains.push(`[${n}:a]aresample=${SR},aformat=channel_layouts=stereo,volume=${fx.gain ?? 0}dB,adelay=${ms}:all=1[fx${n}]`);
    layers.push(`[fx${n}]`);
    n++;
  }
}

const out = path.join(dir, 'mix.wav');
// A plain sum: no limiter, no normaliser, so the narration keeps its exact level and waveform.
const graph = chains.join(';') + `;${layers.join('')}amix=inputs=${layers.length}:normalize=0:duration=first[out]`;
run(ffmpeg, ['-v', 'error', '-y', ...inputs, '-filter_complex', graph, '-map', '[out]', '-t', length.toFixed(3), '-c:a', 'pcm_s16le', '-ar', String(SR), out]);
console.log(`[mix] ${layers.length} layer(s), ${tc(length)} -> ${path.relative(project, out)}  (narration ${tc(nd)} untouched${a.music ? ', music ducked under speech' : ''})`);
// the layers are only added together, so a loud bed or effect on top of a loud voice can clip: say so
const peak = run(ffmpeg, ['-hide_banner', '-nostats', '-i', out, '-af', 'volumedetect', '-f', 'null', '-'], {allowFail: true}).stderr.match(/max_volume: (-?[\d.]+) dB/);
if (peak && parseFloat(peak[1]) > -0.2) console.log(`[warn] the mix peaks at ${peak[1]} dB and may clip: lower --music-gain, --pen-gain or the gain of the effects`);
else if (peak) console.log(`[mix] peak ${peak[1]} dB`);
