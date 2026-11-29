// Tests for the whiteboard studio: easing, the gates (A-C, the whiteboard rule, diversity) on a real
// project and on broken copies of it, style novelty, the pen-error filter, the orchestrator's cache keys,
// and asset registration. Needs WB_TEST_PROJECT = a studio project (e.g. the whiteboard pilot).
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {PROJECT, SKILL, loadTs} from './helpers.mjs';

const script = name => path.join(SKILL, 'scripts', name);
const isStudio = PROJECT && fs.existsSync(path.join(PROJECT, 'src', 'visual_narrative.json'));

test('easing curves start at 0, end at 1; outBack overshoots, anticipate dips first; hash is deterministic', {skip: !PROJECT}, async () => {
  const e = await loadTs(path.join(SKILL, 'templates', 'project-template', 'src', 'studio', 'ease.ts'));
  for (const [name, f] of Object.entries(e.EASE)) {
    if (name === 'step') continue;
    assert.ok(Math.abs(f(0)) < 1e-9, `${name}(0)`);
    assert.ok(Math.abs(f(1) - 1) < 1e-6, `${name}(1)`);
  }
  assert.ok(Math.max(...Array.from({length: 50}, (_, i) => e.EASE.outBack(i / 49))) > 1.05, 'outBack overshoots');
  assert.ok(Math.min(...Array.from({length: 50}, (_, i) => e.EASE.anticipate(i / 49))) < -0.05, 'anticipate pulls back first');
  assert.equal(e.ease('nope', 0.5), e.EASE.outCubic(0.5), 'unknown easing falls back');
  assert.equal(e.hash01(3, 4, 5), e.hash01(3, 4, 5));
  assert.ok(e.hash01(3, 4, 5) >= 0 && e.hash01(3, 4, 5) < 1);
});

/** copy the parts of the project the gates read into a temp folder, optionally breaking something */
function scratchCopy(mutate) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hme-'));
  for (const rel of ['package.json', 'src/project.ts', 'src/storyboard.json', 'src/visual_narrative.json', 'audio/words.json', 'assets.json']) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), {recursive: true});
    fs.copyFileSync(path.join(PROJECT, rel), path.join(dir, rel));
  }
  for (const sub of ['src/design', 'src/motion', 'src/scenes', 'src/sketches', 'src/styles', 'src/wb', 'assets']) fs.cpSync(path.join(PROJECT, sub), path.join(dir, sub), {recursive: true});
  mutate?.(dir);
  return dir;
}
const gates = dir => spawnSync(process.execPath, [script('validate-project.mjs'), dir, '--json', path.join(dir, 'g.json')], {encoding: 'utf8'});

test('gates A-C pass on the studio project', {skip: !isStudio}, () => {
  const dir = scratchCopy();
  const r = gates(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const g = JSON.parse(fs.readFileSync(path.join(dir, 'g.json'), 'utf8'));
  assert.deepEqual([g.A.fails, g.B.fails, g.C.fails], [[], [], []]);
  assert.ok(g.diversity.length >= 3);
});

test('gate A fails when spoken words are left without a segment', {skip: !isStudio}, () => {
  const dir = scratchCopy(d => {
    const p = path.join(d, 'src', 'visual_narrative.json');
    const n = JSON.parse(fs.readFileSync(p, 'utf8'));
    n.segments[1].words[1] -= 3; // the last three words of segment 2 now belong to nobody
    fs.writeFileSync(p, JSON.stringify(n));
  });
  const r = gates(dir);
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /gate A: .*belong to no segment|gate A: segment .* starts at word/);
});

test('gate C fails on an unknown target, an unregistered asset and a word-count mismatch', {skip: !isStudio}, () => {
  const dir = scratchCopy(d => {
    // the scene with synced kinetic text
    const mp = fs.readdirSync(path.join(d, 'src', 'motion')).find(f => /"sync"/.test(fs.readFileSync(path.join(d, 'src', 'motion', f), 'utf8')));
    const m = JSON.parse(fs.readFileSync(path.join(d, 'src', 'motion', mp), 'utf8'));
    m.events.push({time: m.events[0].time, target: 'no_such_layer', action: 'pulse'});
    const k = m.events.find(e => e.action === 'type' && e.sync);
    if (k) k.sync = [k.sync[0], k.sync[1] + 1];
    fs.writeFileSync(path.join(d, 'src', 'motion', mp), JSON.stringify(m));
    const a = JSON.parse(fs.readFileSync(path.join(d, 'assets.json'), 'utf8'));
    a.assets = a.assets.filter(x => !x.file.endsWith('megaphone.svg'));
    fs.writeFileSync(path.join(d, 'assets.json'), JSON.stringify(a));
  });
  const r = gates(dir);
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /unknown layer "no_such_layer"/);
  assert.match(r.stdout, /megaphone\.svg is not registered/);
  assert.match(r.stdout, /synced to \d+ spoken words but shows \d+/);
});

const editJson = (file, f) => {
  const v = JSON.parse(fs.readFileSync(file, 'utf8'));
  f(v);
  fs.writeFileSync(file, JSON.stringify(v));
};
const firstScene = d => JSON.parse(fs.readFileSync(path.join(d, 'src', 'storyboard.json'), 'utf8')).scenes;

test('the whiteboard rule: every layer is put on the board by exactly one pen action', {skip: !isStudio}, () => {
  const dir = scratchCopy(d => {
    const [s1, s2] = firstScene(d);
    // s1: one layer loses its pen event, another gets a second one, an "enter" appears, a layer goes behind the board
    editJson(path.join(d, 'src', 'motion', `${s1.id}.motion.json`), m => {
      const pens = m.events.filter(e => ['draw', 'write', 'paint', 'type'].includes(e.action));
      m.events = m.events.filter(e => e !== pens[0]);
      m.events.push({...pens[1]});
      m.events.push({time: pens[1].time, target: pens[1].target, action: 'enter', style: 'fade'});
    });
    editJson(path.join(d, 'src', 'design', `${s1.id}.design.json`), x => {
      x.layers[x.layers.length - 1].depth = 0.5;
      x.layers.push({id: 'pops_in', type: 'particles', x: 0, y: 0, width: 10, height: 10});
    });
    // s2: claims a layer carried from s1 that s1 does not have
    editJson(path.join(d, 'src', 'design', `${s2.id}.design.json`), x => x.layers.push({id: 'ghost', type: 'sketch', svg: 'cross.svg', x: 0, y: 0, width: 100, carried: true}));
  });
  const r = gates(dir);
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /appears without the hand/);
  assert.match(r.stdout, /2 pen actions; one layer is drawn once/);
  assert.match(r.stdout, /"enter" on .*nothing appears by itself/);
  assert.match(r.stdout, /depth 0\.5: on the whiteboard every element is on the board/);
  assert.match(r.stdout, /type "particles" cannot be drawn by the hand/);
  assert.match(r.stdout, /ghost: carried, but the previous scene has no layer "ghost"/);
});

test('style-check: the video style passes once, then a copy of it is refused; presets and built-ins are refused', {skip: !isStudio}, () => {
  const hist = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hme-h-')), 'styles.json');
  const env = {...process.env, WB_STYLE_HISTORY: hist};
  const check = (dir, ...more) => spawnSync(process.execPath, [script('style-check.mjs'), dir, ...more], {encoding: 'utf8', env});
  const a = scratchCopy();
  let r = check(a);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /new/);
  assert.equal(check(a, '--record').status, 0);
  // another video with the same look
  const b = scratchCopy();
  r = check(b);
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /repeats .*the same paper and ink/);
  // a style that is not marked as made for this video
  const c = scratchCopy(d => {
    for (const f of fs.readdirSync(path.join(d, 'src', 'styles')).filter(f => f.endsWith('.json'))) editJson(path.join(d, 'src', 'styles', f), x => delete x.origin);
  });
  assert.match(check(c).stdout, /not marked "origin": "this-video"/);
  // a built-in theme
  const e = scratchCopy(d => editJson(path.join(d, 'src', 'storyboard.json'), x => (x.style = 'blueprint')));
  assert.match(check(e).stdout, /"blueprint" is a built-in theme/);
  // the format examples shipped with the skill count as used
  const f = scratchCopy(d => {
    fs.copyFileSync(path.join(SKILL, 'references', 'style-examples', 'ink-watercolor.json'), path.join(d, 'src', 'styles', 'ink-watercolor.json'));
    editJson(path.join(d, 'src', 'styles', 'ink-watercolor.json'), x => (x.origin = 'this-video'));
    editJson(path.join(d, 'src', 'storyboard.json'), x => (x.style = 'ink-watercolor'));
  });
  assert.match(check(f).stdout, /repeats "ink-watercolor" \(skill example\)/);
});

test('produce.mjs treats every pen timing warning of the engine as an error', {skip: !PROJECT}, () => {
  const src = fs.readFileSync(script('produce.mjs'), 'utf8');
  const PEN_ERROR = new RegExp(src.match(/const PEN_ERROR = \/(.+)\/;/)[1]);
  const engine = fs.readFileSync(path.join(SKILL, 'templates', 'project-template', 'src', 'wb', 'whiteboard.ts'), 'utf8');
  const samples = [
    'sketch3:main: starts 0.74s late (the pen was still busy with the piece before it)',
    'text4 "هو": rushed ×3.3 because the next cue came early',
    'sketch4:main: pen speed 6902 px/s is faster than a hand (give it more time or simplify)',
    'sketch2: still drawing when the scene ends (5.2s > 5.0s)',
    'sketch7:main: the hand has no time to leave before the scene ends (0.18s left, it needs 0.62s)',
    'sketch2: declared after a later piece; declare pen pieces in time order',
    'studio s1: layer x is never drawn by the pen and is not carried from an earlier scene: it will not appear',
  ];
  for (const w of samples) assert.ok(PEN_ERROR.test(w), w);
  // the messages still exist in the engine as written
  for (const key of ['s late (the pen was still busy', 'because the next cue came early', 'is faster than a hand', 'still drawing when the scene ends', 'no time to leave', 'declared after a later piece']) assert.ok(engine.includes(key), key);
  assert.ok(!PEN_ERROR.test('text on text: "a" overlaps "b"'), 'layout warnings stay warnings');
});

test('the diversity manager flags repetition', {skip: !isStudio}, () => {
  const dir = scratchCopy(d => {
    for (const f of fs.readdirSync(path.join(d, 'src', 'motion'))) {
      const p = path.join(d, 'src', 'motion', f);
      const m = JSON.parse(fs.readFileSync(p, 'utf8'));
      m.transition_in = {type: 'fade', duration: 0.5};
      fs.writeFileSync(p, JSON.stringify(m));
    }
  });
  const r = gates(dir);
  assert.match(r.stdout, /three fade transitions in a row/);
});

test('assets.mjs register records size, transparency and licence', {skip: !PROJECT}, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hme-a-'));
  fs.writeFileSync(path.join(dir, 'package.json'), '{}');
  fs.mkdirSync(path.join(dir, 'src'), {recursive: true});
  fs.writeFileSync(path.join(dir, 'src', 'project.ts'), '');
  fs.mkdirSync(path.join(dir, 'assets', 'x'), {recursive: true});
  fs.writeFileSync(path.join(dir, 'assets', 'x', 'a.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"></svg>');
  execFileSync(process.execPath, [script('assets.mjs'), 'register', path.join(dir, 'assets', 'x'), '--project', dir, '--source', 'test', '--license', 'Original (this project)'], {encoding: 'utf8'});
  const man = JSON.parse(fs.readFileSync(path.join(dir, 'assets.json'), 'utf8'));
  assert.equal(man.assets[0].file, 'assets/x/a.svg');
  assert.deepEqual(man.assets[0].dimensions, [320, 200]);
  assert.equal(man.assets[0].attribution_required, false);
});

test('produce.mjs status reads the manifest and every scene has a cache state', {skip: !isStudio}, () => {
  const out = execFileSync(process.execPath, [script('produce.mjs'), PROJECT, 'status'], {encoding: 'utf8'});
  const sb = JSON.parse(fs.readFileSync(path.join(PROJECT, 'src', 'storyboard.json'), 'utf8'));
  for (const s of sb.scenes) assert.match(out, new RegExp(`${s.id}\\s+\\d`));
  assert.match(out, /gates: A=/);
});
