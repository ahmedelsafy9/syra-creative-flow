#!/usr/bin/env node
// Bring a narration into a project and measure it.
//
//   node analyze-audio.mjs <project> <narration file> [--words] [--model small] [--language auto]
//                          [--noise -34] [--min-silence 0.3]
//   node analyze-audio.mjs <project> --find "single line"      where is this said? (needs words.json)
//   node analyze-audio.mjs <project> --at 12.4                  what is said around this second?
//
// Writes into <project>/audio/ :
//   narration.<ext>   a copy of the file. The original is never touched, the copy is never processed.
//   audio.json        duration, sample rate, speech segments and pauses (FFmpeg silencedetect)
//   words.json        with --words: every word with start/end seconds (faster-whisper, optional)
//   transcript.txt    with --words: one line per speech segment, with word index ranges
// Speech segments need only FFmpeg. Word timings need Python with faster-whisper
// (pip install faster-whisper); without it the script says so and carries on.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {SKILL, fail, findBinary, parseArgs, probe, projectDir, readJson, run, tc} from './lib.mjs';

const a = parseArgs(process.argv.slice(2), {words: 'bool'});
const project = projectDir(a._[0]);
const dir = path.join(project, 'audio');
fs.mkdirSync(dir, {recursive: true});

if (a.find || a.at != null) {
  const words = readJson(path.join(dir, 'words.json'), null);
  if (!words) fail('no audio/words.json yet: run analyze-audio.mjs <project> <file> --words');
  const norm = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  if (a.find) {
    const q = String(a.find).split(/\s+/).map(norm).filter(Boolean);
    let hits = 0;
    for (let i = 0; i + q.length <= words.length; i++) {
      if (q.every((w, k) => norm(words[i + k].text) === w)) {
        console.log(`word ${words[i].i}${q.length > 1 ? `–${words[i + q.length - 1].i}` : ''}  ${words[i].start.toFixed(2)}s – ${words[i + q.length - 1].end.toFixed(2)}s  "${words.slice(i, i + q.length).map(w => w.text).join(' ')}"`);
        hits++;
      }
    }
    if (!hits) console.log(`"${a.find}" was not found. Words are matched whole, ignoring case and punctuation.`);
  } else {
    const t = parseFloat(a.at);
    for (const w of words.filter(w => w.end > t - 2 && w.start < t + 2)) console.log(`${w.start <= t && w.end >= t ? '>' : ' '} word ${String(w.i).padStart(3)}  ${w.start.toFixed(2)}–${w.end.toFixed(2)}  ${w.text}`);
  }
  process.exit(0);
}

const src = a._[1] ? path.resolve(a._[1]) : null;
if (!src || !fs.existsSync(src)) fail('usage: node analyze-audio.mjs <project> <narration file> [--words]');
const ffmpeg = findBinary('ffmpeg', project);
const meta = probe(src, project);
if (!meta.hasAudio) fail(`${path.basename(src)} has no audio stream`);

// a video file gives its audio track; an audio file is copied as it is
let dest = path.join(dir, `narration${path.extname(src).toLowerCase()}`);
if (meta.hasVideo) {
  dest = path.join(dir, 'narration.wav');
  run(ffmpeg, ['-v', 'error', '-y', '-i', src, '-vn', '-c:a', 'pcm_s16le', dest]);
} else if (path.resolve(src) !== path.resolve(dest)) {
  for (const f of fs.readdirSync(dir)) if (/^narration\.\w+$/.test(f)) fs.rmSync(path.join(dir, f));
  fs.copyFileSync(src, dest);
}

const noise = parseFloat(a.noise ?? '-34'), minSilence = parseFloat(a.minSilence ?? '0.3');
const det = run(ffmpeg, ['-hide_banner', '-nostats', '-i', dest, '-af', `silencedetect=noise=${noise}dB:d=${minSilence}`, '-f', 'null', '-'], {allowFail: true}).stderr;
const silences = [];
let open = null;
for (const line of det.split('\n')) {
  const s = line.match(/silence_start: (-?[\d.]+)/), e = line.match(/silence_end: ([\d.]+)/);
  if (s) open = Math.max(0, parseFloat(s[1]));
  if (e && open != null) (silences.push([open, parseFloat(e[1])]), (open = null));
}
if (open != null) silences.push([open, meta.duration]);
const segments = [];
let cursor = 0;
for (const [s, e] of silences) {
  if (s - cursor > 0.08) segments.push({i: segments.length, start: +cursor.toFixed(3), end: +s.toFixed(3)});
  cursor = e;
}
if (meta.duration - cursor > 0.08) segments.push({i: segments.length, start: +cursor.toFixed(3), end: +meta.duration.toFixed(3)});
const info = {source: src, file: path.relative(project, dest).split(path.sep).join('/'), duration: +meta.duration.toFixed(3), sampleRate: meta.sampleRate, codec: meta.audioCodec, noiseDb: noise, minSilence, segments, pauses: silences.map(([s, e]) => ({start: +s.toFixed(3), end: +e.toFixed(3), length: +(e - s).toFixed(3)}))};
fs.writeFileSync(path.join(dir, 'audio.json'), JSON.stringify(info, null, 2));
console.log(`[audio] ${path.basename(src)} -> ${info.file}: ${tc(meta.duration)}, ${segments.length} speech segment(s), ${silences.length} pause(s)`);
for (const s of segments) console.log(`        segment ${String(s.i).padStart(2)}  ${s.start.toFixed(2).padStart(7)} – ${s.end.toFixed(2).padStart(7)}  (${(s.end - s.start).toFixed(2)}s)`);

if (a.words) {
  const py = [process.env.WB_PYTHON, 'python', 'python3', 'py'].filter(Boolean).find(p => spawnSync(p, ['-c', 'import faster_whisper'], {encoding: 'utf8'}).status === 0);
  if (!py) {
    console.log('[audio] word timings skipped: Python with faster-whisper was not found (pip install faster-whisper, or set WB_PYTHON).');
    console.log('        Cue beats by seconds from the segments above instead ("at": 12.3 in src/storyboard.json).');
  } else {
    const r = spawnSync(py, ['-X', 'utf8', path.join(SKILL, 'scripts', 'transcribe.py'), dest, dir, '--model', String(a.model ?? 'small'), '--language', String(a.language ?? 'auto'), '--ffmpeg', ffmpeg], {stdio: 'inherit'});
    if (r.status !== 0) console.log('[audio] the transcription failed (see above); segments are still available.');
    else {
      // A recogniser often places the first word after a pause a little early (inside the silence).
      // The measured speech onsets are exact, so such words are moved to the onset.
      const wordsFile = path.join(dir, 'words.json');
      const words = readJson(wordsFile, []);
      let snapped = 0;
      for (const w of words) {
        const pause = silences.find(([s, e]) => w.start >= s - 0.02 && w.start < e - 0.04);
        if (pause && pause[1] < w.end + 0.6) {
          w.heard = w.start;
          w.start = +pause[1].toFixed(3);
          if (w.end <= w.start) w.end = +(w.start + 0.2).toFixed(3);
          snapped++;
        }
      }
      fs.writeFileSync(wordsFile, JSON.stringify(words, null, 1));
      if (snapped) console.log(`[audio] ${snapped} word start(s) moved from inside a pause to the measured speech onset`);
    }
  }
}
console.log(`[audio] next: put "audio": {"narration": "${info.file}", "duration": ${info.duration}} in src/storyboard.json and plan scenes on these times.`);
