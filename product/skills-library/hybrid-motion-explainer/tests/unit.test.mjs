// Unit tests: skill structure, asset registry, storyboard checks, engine geometry and scheduling,
// hand calibration. Run with: node tests/run.mjs --project <project>   (or WB_TEST_PROJECT=<p> node --test tests/)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {PROJECT, SKILL, WB, loadTs, readPng} from './helpers.mjs';

// ------------------------------------------------------------------ skill structure

test('SKILL.md has valid frontmatter and names only files that exist', () => {
  const md = fs.readFileSync(path.join(SKILL, 'SKILL.md'), 'utf8');
  const fm = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  assert.ok(fm, 'frontmatter block');
  assert.match(fm[1], /^name: hybrid-motion-explainer$/m);
  const desc = fm[1].match(/^description: (.+)$/m);
  assert.ok(desc && desc[1].length > 80 && desc[1].length <= 1024, 'description present and under 1024 characters');
  for (const m of md.matchAll(/`(scripts|references|templates|docs|examples|assets|tests)\/([\w./-]+)`/g)) {
    const p = path.join(SKILL, m[1], m[2]);
    assert.ok(fs.existsSync(p), `SKILL.md names ${m[1]}/${m[2]} which does not exist`);
  }
  for (const m of md.matchAll(/scripts\/([\w-]+\.mjs)/g)) assert.ok(fs.existsSync(path.join(SKILL, 'scripts', m[1])), `script ${m[1]}`);
  for (const m of md.matchAll(/references\/([\w-]+\.md)/g)) assert.ok(fs.existsSync(path.join(SKILL, 'references', m[1])), `reference ${m[1]}`);
});

test('the skill does not depend on HyperFrames or paid services', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SKILL, 'templates', 'project-template', 'package.json'), 'utf8'));
  const deps = Object.keys({...pkg.dependencies, ...pkg.devDependencies});
  assert.ok(!deps.some(d => /hyperframes|gsap/i.test(d)), 'no hyperframes / gsap packages');
  const walk = d => fs.readdirSync(d, {withFileTypes: true}).flatMap(e => (e.isDirectory() ? (e.name === 'node_modules' || e.name === 'tests' ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]));
  for (const f of walk(SKILL).filter(f => /\.(ts|tsx|mjs|js)$/.test(f))) {
    const src = fs.readFileSync(f, 'utf8');
    assert.ok(!/from ['"][^'"]*hyperframes/i.test(src) && !/require\(['"][^'"]*hyperframes/i.test(src), `${path.relative(SKILL, f)} imports hyperframes`);
    assert.ok(!/api\.openai|elevenlabs|api\.anthropic/i.test(src), `${path.relative(SKILL, f)} calls a paid API`);
  }
});

test('every script parses (node --check)', async () => {
  const {execFileSync} = await import('node:child_process');
  for (const f of fs.readdirSync(path.join(SKILL, 'scripts')).filter(f => f.endsWith('.mjs'))) execFileSync(process.execPath, ['--check', path.join(SKILL, 'scripts', f)]);
});

test('no style ships to be reused: the project template has no style, the format examples are complete', () => {
  assert.deepEqual(fs.readdirSync(path.join(SKILL, 'templates', 'project-template', 'src', 'styles')).filter(f => f.endsWith('.json')), [], 'each video designs its own style');
  const dir = path.join(SKILL, 'references', 'style-examples');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
  assert.ok(files.length >= 5);
  const names = new Set(['editorial', 'minimal', 'ink', 'sketchbook', 'technical', 'blueprint', ...files.map(f => f.slice(0, -5))]);
  for (const f of files) {
    const p = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    assert.equal(p.name + '.json', f, 'file name = preset name');
    assert.ok(names.has(p.extends ?? 'editorial'), `${p.name} extends a known theme`);
    for (const k of ['use_for', 'line', 'shading', 'texture', 'complexity', 'typography', 'animation', 'composition', 'asset_kinds']) assert.ok(p.direction?.[k], `${p.name}.direction.${k}`);
    for (const [k, v] of Object.entries(p.theme?.palette ?? {})) assert.match(v, /^#[0-9A-Fa-f]{6}$/, `${p.name} palette ${k}`);
  }
});

// ------------------------------------------------------------------ asset registry

test('asset registry: every record complete, licensed, present on disk', async () => {
  const {load, REQUIRED, KNOWN_LICENSES, LIB} = await import('../scripts/assets.mjs');
  const reg = load();
  assert.ok(reg.assets.length >= 20);
  for (const x of reg.assets) {
    for (const k of REQUIRED) assert.notEqual(x[k], undefined, `${x.asset_id}.${k}`);
    assert.ok(KNOWN_LICENSES.includes(x.license), `${x.asset_id} licence ${x.license}`);
    assert.ok(fs.existsSync(path.join(LIB, x.file)), `${x.asset_id} file`);
    if (x.attribution_required) assert.ok(x.attribution, `${x.asset_id} attribution text`);
    assert.ok([true, false, 'contour'].includes(x.stroke_animation_supported));
  }
  assert.equal(new Set(reg.assets.map(x => x.asset_id)).size, reg.assets.length, 'unique ids');
});

test('asset search ranks by meaning and filters by kind and animatability', async () => {
  const {load, search} = await import('../scripts/assets.mjs');
  const reg = load();
  assert.equal(search(reg, ['microscope'])[0].x.asset_id, 'tabler-microscope');
  const people = search(reg, ['fear'], {kind: 'character'});
  assert.ok(people.length && people.every(h => h.x.kind === 'character'));
  assert.equal(people[0].x.asset_id, 'peep-fear-afro');
  assert.deepEqual(search(reg, ['zzzz-nothing']), []);
  assert.ok(search(reg, ['leaf'], {animatable: true}).every(h => h.x.stroke_animation_supported !== false));
});

// ------------------------------------------------------------------ storyboard

test('storyboard check: template text fails, a real plan passes, key scenes need 3-5 scored concepts', async () => {
  const {checkStoryboard, CRITERIA} = await import('../scripts/check-storyboard.mjs');
  const tpl = JSON.parse(fs.readFileSync(path.join(SKILL, 'templates', 'storyboard-template.json'), 'utf8'));
  assert.ok(checkStoryboard(tpl).fails.some(f => f.includes('template text')));
  const scores = Object.fromEntries(CRITERIA.map(k => [k, 3]));
  const scene = {id: 'a', start: 0, end: 5, narration: 'x', objective: 'o', treatment: 't', composition: 'c', camera: 'static', sequence: 's', transition: 'cut', beats: [{id: 'b', word: 1}], key: true,
    concepts: [{idea: 'one', scores, chosen: true, why: 'clearest'}, {idea: 'two', scores}, {idea: 'three', scores}]};
  const good = {style: 'editorial', direction: {message: 'm', metaphor: 'k', palette: 'p'}, scenes: [scene, {...scene, id: 'b', start: 5, end: 9, key: false, concepts: undefined}]};
  const words = [{text: 'a', start: 0.5}, {text: 'b', start: 1.2}];
  const r = checkStoryboard(good, {words, styles: ['editorial']});
  assert.deepEqual(r.fails, []);
  const two = structuredClone(good);
  two.scenes[0].concepts.pop();
  assert.ok(checkStoryboard(two, {words}).fails.some(f => f.includes('3 to 5')));
  const gap = structuredClone(good);
  gap.scenes[1].start = 4;
  assert.ok(checkStoryboard(gap).fails.some(f => f.includes('overlap')));
  const badWord = structuredClone(good);
  badWord.scenes[0].beats[0].word = 99;
  assert.ok(checkStoryboard(badWord, {words}).fails.some(f => f.includes('only 2 words')));
});

// ------------------------------------------------------------------ engine (needs a project for esbuild)

test('svg paths flatten to the right geometry', {skip: !PROJECT}, async () => {
  const {flattenPath, parseTransform, apply, shapeToPath} = await loadTs(path.join(WB, 'svgpath.ts'));
  const [line] = flattenPath('M0 0 L100 0');
  assert.deepEqual(line.points[0], [0, 0]);
  assert.deepEqual(line.points.at(-1), [100, 0]);
  const [circle] = flattenPath(shapeToPath('circle', n => ({cx: '50', cy: '50', r: '40'})[n] ?? null), 1);
  assert.ok(circle.closed);
  for (const p of circle.points) assert.ok(Math.abs(Math.hypot(p[0] - 50, p[1] - 50) - 40) < 0.6, 'points on the circle');
  const m = parseTransform('translate(10 20) rotate(90)');
  const q = apply(m, [1, 0]);
  assert.ok(Math.abs(q[0] - 10) < 1e-9 && Math.abs(q[1] - 21) < 1e-9);
});

test('hatching fills a shape with parallel lines inside it, cross-hatch and scribble zigzags stay inside', {skip: !PROJECT}, async () => {
  const g = await loadTs(path.join(WB, 'geometry.ts'));
  const square = [[0, 0], [100, 0], [100, 100], [0, 100]];
  const lines = g.hatch([square], 0, 10);
  assert.equal(lines.length, 10);
  for (const l of lines) for (const p of l) assert.ok(p[0] >= -0.01 && p[0] <= 100.01 && p[1] >= 0 && p[1] <= 100);
  const diag = g.hatch([square], 45, 10);
  assert.ok(diag.length >= 13 && diag.length <= 15, `45° rows: ${diag.length}`);
  // a ring (even-odd): no hatch line crosses the hole
  const hole = [[40, 40], [60, 40], [60, 60], [40, 60]];
  for (const l of g.hatch([square, hole], 0, 10)) {
    const mid = [(l[0][0] + l[1][0]) / 2, (l[0][1] + l[1][1]) / 2];
    assert.ok(!(mid[0] > 41 && mid[0] < 59 && mid[1] > 41 && mid[1] < 59), 'line in the hole');
  }
});

test('the pen schedule draws strokes one after another, lifts between them, and honours cues', {skip: !PROJECT}, async () => {
  const s = await loadTs(path.join(WB, 'schedule.ts'));
  const cfg = s.defaultPen(1920, 1080);
  const seg = (a, b) => ({length: Math.hypot(b[0] - a[0], b[1] - a[1]), start: a, end: b, tip: u => ({x: a[0] + (b[0] - a[0]) * u, y: a[1] + (b[1] - a[1]) * u, lift: 0}), speed: 1, pause: 0, t0: 0, t1: 0});
  const op = (id, at, segs) => ({id, label: id, kind: 'draw', at, duration: null, speed: 1150, hand: true, segs, start: 0, end: 0, natural: 0, k: 1, delay: 0, rushed: 1});
  const A = op('a', 1, [seg([100, 100], [500, 100]), seg([600, 300], [900, 300])]);
  const B = op('b', 3, [seg([200, 700], [700, 700])]);
  s.schedule([A, B], cfg);
  assert.ok(Math.abs(A.start - 1) < 0.02, `A starts on its cue (${A.start})`);
  assert.ok(A.segs[0].t1 < A.segs[1].t0, 'a lift between the two strokes');
  assert.ok(Math.abs(B.start - 3) < 0.02, `B starts on its cue (${B.start})`);
  assert.ok(B.start >= A.end, 'one pen: B never starts before A ends');
  const pen = s.penTimeline([A, B], cfg);
  const mid = (A.segs[0].t0 + A.segs[0].t1) / 2;
  const st = pen(mid);
  assert.ok(st.visible && st.lift === 0 && Math.abs(st.y - 100) < 1, 'mid-stroke the tip is on the line, pen down');
  const gap = pen((A.segs[0].t1 + A.segs[1].t0) / 2);
  assert.ok(gap.lift > 0, 'between strokes the pen is lifted');
  // the revealed part of a stroke never runs ahead of the tip
  for (let k = 1; k < 20; k++) {
    const t = A.segs[0].t0 + ((A.segs[0].t1 - A.segs[0].t0) * k) / 20;
    const head = 100 + 400 * s.segProgress(A.segs[0], t);
    assert.ok(Math.abs(pen(t).x - head) < 1.5, `tip at the head of the ink at t=${t.toFixed(3)} (${pen(t).x.toFixed(1)} vs ${head.toFixed(1)})`);
  }
});

// ------------------------------------------------------------------ hand calibration

test('stock hand: the calibrated pen tip sits on the nib of the picture', () => {
  const dir = path.join(SKILL, 'templates', 'project-template', 'assets', 'hands', 'stock');
  const man = JSON.parse(fs.readFileSync(path.join(dir, 'hand.json'), 'utf8'));
  const pose = man.poses.draw;
  const png = readPng(path.join(dir, pose.src));
  assert.deepEqual([png.width, png.height], pose.size, 'manifest size = picture size');
  const [tx, ty] = pose.tip;
  // the tip pixel (or one right next to it) is solid ink of the nib
  let solid = false;
  for (let dx = 0; dx <= 3; dx++) for (let dy = -2; dy <= 2; dy++) if (png.alpha(tx + dx, ty + dy) > 128) solid = true;
  assert.ok(solid, 'opaque pixel at the tip');
  // nothing in the picture lies further in the pen's direction (left) than the tip
  let minX = Infinity;
  for (let y = 0; y < png.height; y++) for (let x = 0; x < png.width; x++) if (png.alpha(x, y) > 128) { minX = Math.min(minX, x); break; }
  assert.ok(Math.abs(minX - tx) <= 2, `leftmost opaque pixel ${minX} = tip x ${tx}`);
  // the region around the tip is transparent on the board side, so the ink is not hidden under the hand
  let clear = 0, n = 0;
  for (let dx = -30; dx < -4; dx++) for (let dy = -30; dy <= 30; dy++) {
    if (tx + dx < 0) { clear++; n++; continue; }
    n++;
    if (png.alpha(tx + dx, ty + dy) < 20) clear++;
  }
  assert.ok(clear / n > 0.95, 'board side of the tip is clear');
});
