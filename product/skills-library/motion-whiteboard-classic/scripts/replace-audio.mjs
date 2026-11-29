#!/usr/bin/env node
// Put a new sound track on a rendered video without rendering the picture again
// (a different music bed, a quieter pen, a corrected narration file of the same length).
//
//   node replace-audio.mjs <video.mp4> <audio file> [--out new.mp4] [--project <project>]
//
// The picture is copied bit for bit; the audio is encoded to AAC and padded with silence to the
// picture's length. With --project the result is validated like any render.
import fs from 'node:fs';
import path from 'node:path';
import {SKILL, fail, findBinary, parseArgs, probe, run} from './lib.mjs';

const a = parseArgs(process.argv.slice(2));
const video = path.resolve(a._[0] ?? ''), audio = path.resolve(a._[1] ?? '');
if (!a._[1] || !fs.existsSync(video) || !fs.existsSync(audio)) fail('usage: node replace-audio.mjs <video.mp4> <audio file> [--out new.mp4] [--project <project>]');
const project = a.project ? path.resolve(a.project) : null;
const ffmpeg = findBinary('ffmpeg', project);
const v = probe(video, project);
const length = v.videoDuration ?? v.duration;
const out = path.resolve(a.out ?? video);
const tmp = out.replace(/\.mp4$/i, '') + '.tmp.mp4';
run(ffmpeg, ['-v', 'error', '-y', '-i', video, '-i', audio, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-af', 'apad', '-t', length.toFixed(3), '-movflags', '+faststart', tmp]);
fs.renameSync(tmp, out);
console.log(`[audio] ${path.basename(audio)} -> ${out} (picture untouched, ${length.toFixed(2)}s)`);
if (project) {
  const r = run(process.execPath, [path.join(SKILL, 'scripts', 'validate-video.mjs'), out, '--project', project, '--audio', audio], {stdio: 'inherit', allowFail: true});
  process.exit(r.status ?? 1);
}
