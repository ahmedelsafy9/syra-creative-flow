// Integration tests on a real project (WB_TEST_PROJECT): the scenes run in the headless browser,
// the pen timeline obeys the one-pen rules, and real frames come out of the renderer.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {PROJECT, SKILL, readPng} from './helpers.mjs';

const node = (script, ...args) => execFileSync(process.execPath, [path.join(SKILL, 'scripts', script), PROJECT, ...args], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 600000});

test('every scene runs and the measure pass writes sense.json', {skip: !PROJECT, timeout: 600000}, () => {
  const out = node('render-video.mjs', '--check-only');
  assert.match(out, /\[render\] \d+ scene\(s\)/);
  assert.doesNotMatch(out, /\[error\]/);
  const sense = JSON.parse(fs.readFileSync(path.join(PROJECT, 'output', 'sense.json'), 'utf8'));
  assert.ok(sense.scenes.length >= 1 && sense.duration > 0);
});

test('one pen: hand strokes never overlap, never start before their cue, and lift between strokes', {skip: !PROJECT}, () => {
  const sense = JSON.parse(fs.readFileSync(path.join(PROJECT, 'output', 'sense.json'), 'utf8'));
  let strokes = 0, lifts = 0;
  for (const [scene, rep] of Object.entries(sense.reports)) {
    const pen = rep.ops.filter(o => o.hand || (o.times && o.times.length));
    const times = pen.flatMap(o => o.times ?? []).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < times.length; i++) {
      assert.ok(times[i][1] >= times[i][0], `${scene}: stroke ends after it starts`);
      if (i) {
        assert.ok(times[i][0] >= times[i - 1][1] - 1e-3, `${scene}: two strokes at once at ${times[i][0]}`);
        if (times[i][0] - times[i - 1][1] > 0.01) lifts++;
      }
      strokes++;
    }
    for (const o of rep.ops) if (typeof o.cue === 'number' && o.hand) assert.ok(o.start >= o.cue - 0.02, `${scene} ${o.label}: starts ${o.start} before its cue ${o.cue}`);
    if (rep.duration != null) for (const o of rep.ops) assert.ok(o.end <= rep.duration + 0.02, `${scene} ${o.label}: still drawing after the scene ends`);
  }
  assert.ok(strokes > 20, 'the project draws');
  assert.ok(lifts > 5, 'the pen lifts between strokes');
});

test('stills renders real frames with ink on them', {skip: !PROJECT, timeout: 600000}, () => {
  const sense = JSON.parse(fs.readFileSync(path.join(PROJECT, 'output', 'sense.json'), 'utf8'));
  const t = (sense.duration * 0.5).toFixed(2);
  const out = node('stills.mjs', '--at', t, '--scale', '1', '--out', 'output/test-stills');
  assert.match(out, /frame/);
  const dir = path.join(PROJECT, 'output', 'test-stills');
  const pngs = fs.readdirSync(dir).filter(f => f.endsWith('.png') && !f.startsWith('sheet'));
  assert.ok(pngs.length >= 1);
  const img = readPng(path.join(dir, pngs[0]));
  assert.equal(img.width, sense.width);
  // ink: a real share of pixels differ clearly from the paper colour in the corner
  const paper = img.rgb(2, 2);
  let ink = 0, n = 0;
  for (let y = 0; y < img.height; y += 4) for (let x = 0; x < img.width; x += 4, n++) if (img.rgb(x, y).some((v, i) => Math.abs(v - paper[i]) > 60)) ink++;
  assert.ok(ink / n > 0.003, `ink on the frame (${((100 * ink) / n).toFixed(2)}% of pixels)`);
});
