#!/usr/bin/env node
// Quality gates A, B and the structural part of C, plus the visual diversity report.
//
//   node validate-project.mjs <project> [--json out.json] [--strict]
//
// Gate A (story): every spoken word belongs to exactly one narrative segment, segments are in order,
//   each maps to a scene, scenes cover the whole narration, nothing is omitted.
// Gate B (creative): each scene has a treatment; repetition is reported by the diversity manager
//   (treatment, composition family, camera, transition, hand use, typography) with the reason it matters.
// Whiteboard rule (gate C): every layer reaches the board through the stock hand's pen: exactly one pen
//   action (draw, write, paint, type) per layer, unless it is carried over from the previous scene; no
//   'enter' that makes something appear by itself; every layer on the board (depth 1).
// Gate C structure (design): every scene has a design + motion blueprint (or a hand-written scene file),
//   every layer is complete, every asset exists and is licensed in assets.json, every event targets a
//   layer and falls inside its scene, kinetic text synced to words has as many words as it syncs, Arabic
//   text is right-to-left, layers stay inside the motion-safe frame.
// Visual acceptability of the designs is NOT decided here: that needs eyes on the keyframes (produce.mjs keyframes).
import fs from 'node:fs';
import path from 'node:path';
import {fail, parseArgs, projectDir, readJson} from './lib.mjs';

const a = parseArgs(process.argv.slice(2), {strict: 'bool'});
const project = projectDir(a._[0]);
const sb = readJson(path.join(project, 'src', 'storyboard.json'), null);
if (!sb) fail('no src/storyboard.json');
const wj = readJson(path.join(project, 'audio', 'words.json'), null);
const words = wj ? (Array.isArray(wj) ? wj : wj.words) : [];
const narr = readJson(path.join(project, 'src', 'visual_narrative.json'), null);
const assets = readJson(path.join(project, 'assets.json'), {assets: []}).assets;
const G = {A: {fails: [], warns: []}, B: {fails: [], warns: []}, C: {fails: [], warns: []}};
const F = (g, m) => G[g].fails.push(m), Wn = (g, m) => G[g].warns.push(m);
const scenes = sb.scenes ?? [];
const audioDur = sb.audio?.duration ?? null;

// ------------------------------------------------------------------ gate A: story
if (!narr) F('A', 'no src/visual_narrative.json (the narrative structure: segments of spoken words -> scenes)');
else {
  const segs = narr.segments ?? [];
  const owner = new Array(words.length).fill(null);
  let prevEnd = -1;
  for (const s of segs) {
    const [w0, w1] = s.words ?? [];
    if (w0 == null || w1 == null) F('A', `segment ${s.id}: no word range`);
    if (w0 !== prevEnd + 1) F('A', `segment ${s.id} starts at word ${w0}, expected ${prevEnd + 1} (gap or overlap in the narration)`);
    for (let i = w0; i <= w1; i++) {
      if (owner[i]) F('A', `word ${i} "${words[i]?.text}" is in both ${owner[i]} and ${s.id}`);
      owner[i] = s.id;
    }
    prevEnd = w1;
    if (!scenes.some(sc => sc.id === s.scene)) F('A', `segment ${s.id} points at scene "${s.scene}", which is not in the storyboard`);
    else {
      const sc = scenes.find(x => x.id === s.scene);
      const ws = words[w0], we = words[w1];
      if (ws && ws.start < sc.start - 0.35) Wn('A', `segment ${s.id}: its first word (${ws.start.toFixed(2)}s) is spoken before scene ${sc.id} starts (${sc.start}s)`);
      if (we && we.start > sc.end + 0.05) F('A', `segment ${s.id}: its last word (${we.start.toFixed(2)}s) is spoken after scene ${sc.id} ends (${sc.end}s)`);
    }
  }
  const lost = owner.map((o, i) => (o ? null : i)).filter(i => i != null);
  if (words.length && lost.length) F('A', `${lost.length} spoken word(s) belong to no segment (first: ${lost.slice(0, 6).map(i => `${i} "${words[i].text}"`).join(', ')}): spoken content would be left without a visual plan`);
}
let prev = null;
for (const s of scenes) {
  if (prev && Math.abs(s.start - prev.end) > 0.02) F('A', `scene ${s.id} starts at ${s.start}, previous ends at ${prev.end}`);
  prev = s;
}
if (audioDur && prev && prev.end < audioDur - 0.05) F('A', `scenes end at ${prev.end}s but the narration runs ${audioDur}s: the end of the voice would be cut`);

// ------------------------------------------------------------------ gate C structure, and the features the diversity manager compares
const feats = [];
const PEN = ['draw', 'write', 'paint', 'type'];
const TYPES = ['sketch', 'image', 'kinetic', 'handwrite', 'equation', 'rect', 'ellipse', 'path', 'shadow', 'glow', 'cone'];
let prevDesign = null;
for (const s of scenes) {
  const dPath = path.join(project, 'src', 'design', `${s.id}.design.json`);
  const mPath = path.join(project, 'src', 'motion', `${s.id}.motion.json`);
  const tsx = path.join(project, 'src', 'scenes', `${s.id}.tsx`);
  const d = readJson(dPath, null), mo = readJson(mPath, null);
  if (!d || !mo) {
    if (fs.existsSync(tsx) && !/studioScene/.test(fs.readFileSync(tsx, 'utf8'))) {
      Wn('C', `${s.id}: hand-written scene (no design/motion contract): structure not checked, keyframe review still required`);
      feats.push({id: s.id, treatment: s.treatment ?? '?', camera: '?', transition: '?', hand: true, kinetic: false, layers: 0, family: '?'});
      continue;
    }
    F('C', `${s.id}: missing ${!d ? 'src/design/' + s.id + '.design.json' : ''} ${!mo ? 'src/motion/' + s.id + '.motion.json' : ''}`.trim());
    continue;
  }
  const ids = new Set();
  // ---- the whiteboard rule
  const evs = mo.events ?? [];
  const targetsOf = e => (Array.isArray(e.target) ? e.target : [e.target]);
  for (const l of d.layers ?? []) {
    if (!TYPES.includes(l.type)) F('C', `${s.id}/${l.id}: type "${l.type}" cannot be drawn by the hand (allowed: ${TYPES.join(', ')})`);
    if (l.depth != null && l.depth !== 1) F('C', `${s.id}/${l.id}: depth ${l.depth}: on the whiteboard every element is on the board, where the pen can reach it`);
    const pens = evs.filter(e => PEN.includes(e.action) && targetsOf(e).includes(l.id));
    if (l.carried) {
      if (!prevDesign || !(prevDesign.layers ?? []).some(x => x.id === l.id)) F('C', `${s.id}/${l.id}: carried, but the previous scene has no layer "${l.id}"`);
      if (pens.length) F('C', `${s.id}/${l.id}: carried from the previous scene and drawn again`);
    } else if (pens.length === 0) F('C', `${s.id}/${l.id}: appears without the hand (no draw/write/paint/type event): everything on the board is put there by the pen`);
    else if (pens.length > 1) F('C', `${s.id}/${l.id}: ${pens.length} pen actions; one layer is drawn once`);
  }
  for (const e of evs) if (['enter', 'emit', 'reveal'].includes(e.action)) F('C', `${s.id}: "${e.action}" on ${targetsOf(e).join(', ')}: on a whiteboard nothing appears by itself; let the pen draw, write or paint it`);  const isArabic = t => /[؀-ۿ]/.test(t ?? '');
  for (const l of d.layers ?? []) {
    if (!l.id) F('C', `${s.id}: a layer without id`);
    if (ids.has(l.id)) F('C', `${s.id}: duplicate layer id ${l.id}`);
    ids.add(l.id);
    if (!l.type) F('C', `${s.id}/${l.id}: no type`);
    if (['rect', 'ellipse', 'image', 'kinetic', 'glow', 'particles'].includes(l.type) && (l.width == null || l.height == null)) F('C', `${s.id}/${l.id}: ${l.type} needs x, y, width, height`);
    if (l.type === 'image') {
      if (!l.src || !fs.existsSync(path.join(project, l.src))) F('C', `${s.id}/${l.id}: image ${l.src} not found`);
      else if (!assets.some(x => path.normalize(x.file) === path.normalize(l.src) || (x.file.endsWith('*.svg') && path.normalize(l.src).startsWith(path.normalize(x.file.replace('*.svg', '')))))) F('C', `${s.id}/${l.id}: ${l.src} is not registered in assets.json (source + licence)`);
    }
    if (l.type === 'sketch' && !fs.existsSync(path.join(project, 'src', 'sketches', String(l.svg).replace(/^src\/sketches\//, '')))) F('C', `${s.id}/${l.id}: sketch ${l.svg} not found`);
    if ((l.type === 'kinetic' || l.type === 'text') && isArabic(l.text) && l.dir === 'ltr') F('C', `${s.id}/${l.id}: Arabic text set left-to-right`);
    if ((l.depth ?? 1) > 0.95 && (l.depth ?? 1) < 1.05 && l.width && ['kinetic', 'text', 'image'].includes(l.type) && l.role !== 'background' && l.role !== 'foreground') {
      if (l.x < 40 || l.y < 30 || l.x + l.width > 1880 || l.y + l.height > 1050) Wn('C', `${s.id}/${l.id}: reaches outside the motion-safe frame (40 px margin) at rest; check that the camera keeps it in view`);
    }
  }
  const t0 = s.start, t1 = s.end;
  const at = ref => (typeof ref === 'number' ? ref : ref?.word != null ? (words[ref.word]?.start ?? NaN) - (ref.lead ?? 0) + (ref.offset ?? 0) : ref?.rel != null ? t0 + ref.rel : NaN);
  for (const e of mo.events ?? []) {
    for (const id of Array.isArray(e.target) ? e.target : [e.target]) if (!ids.has(id)) F('C', `${s.id}: event "${e.action}" targets unknown layer "${id}"`);
    const t = at(e.time);
    if (Number.isNaN(t)) F('C', `${s.id}: event "${e.action}" on ${e.target} has an unresolvable time`);
    else if (t < t0 - 0.05 || t > t1 + 0.05) F('C', `${s.id}: event "${e.action}" on ${e.target} at ${t.toFixed(2)}s lies outside the scene (${t0}–${t1})`);
    if (e.action === 'type' && e.sync) {
      const l = d.layers.find(x => x.id === e.target);
      const n = (l?.text ?? '').split(/\s+/).filter(Boolean).length;
      if (n !== e.sync[1] - e.sync[0] + 1) F('C', `${s.id}/${e.target}: synced to ${e.sync[1] - e.sync[0] + 1} spoken words but shows ${n}`);
    }
  }
  const camMoves = (mo.camera ?? []).filter(k => k.duration == null || k.duration > 0.05).length;
  const types = (d.layers ?? []).map(l => l.type);
  prevDesign = d;
  feats.push({
    id: s.id,
    treatment: s.treatment ?? d.treatment ?? '?',
    family: d.family ?? (types.filter(t => t === 'image').length >= 3 ? 'painted-pictures' : types.includes('kinetic') && types.length <= 3 ? 'written-words' : types.filter(t => t === 'sketch').length >= 2 ? 'line-drawing' : 'mixed'),
    camera: camMoves ? 'moving' : 'static',
    transition: mo.transition_in?.type ?? 'none',
    hand: types.includes('sketch') || types.includes('handwrite') || types.includes('equation'),
    kinetic: types.includes('kinetic'),
    depth: new Set((d.layers ?? []).map(l => l.depth ?? 1)).size,
    layers: types.length,
    theme: d.theme ?? sb.style ?? '?',
  });
  if (!s.treatment) Wn('B', `${s.id}: no treatment named in the storyboard`);
  if (d.keyframe == null) Wn('C', `${s.id}: no keyframe time: keyframes.mjs will use the scene end`);
}

// ------------------------------------------------------------------ gate B: the visual diversity manager
const div = [];
for (let i = 1; i < feats.length; i++) {
  const p = feats[i - 1], c = feats[i];
  if (p.family === c.family && p.camera === c.camera && p.transition === c.transition && p.family !== '?') div.push(`${p.id} -> ${c.id}: same composition family (${c.family}), same camera (${c.camera}) and same transition (${c.transition}). Repeat on purpose (a continuing image) or vary one of them.`);
}
for (let i = 2; i < feats.length; i++) if (feats[i].transition === feats[i - 1].transition && feats[i].transition === feats[i - 2].transition && !['cut', 'none'].includes(feats[i].transition)) div.push(`three ${feats[i].transition} transitions in a row ending at ${feats[i].id}`);
if (feats.length >= 3 && feats.every(f => f.camera === 'static')) div.push('the camera never moves: consider a push-in, a travel or parallax where the story turns');
if (feats.length >= 4 && new Set(feats.map(f => f.family)).size < 2) div.push('every scene uses the same composition family');
for (const d of div) Wn('B', `diversity: ${d}`);

// ------------------------------------------------------------------ report
for (const g of ['A', 'B', 'C']) {
  for (const f of G[g].fails) console.log(`[fail] gate ${g}: ${f}`);
  for (const w of G[g].warns) console.log(`[warn] gate ${g}: ${w}`);
}
console.log('[diversity] scene            family                camera   transition hand kinetic depths layers');
for (const f of feats) console.log(`            ${f.id.padEnd(16)} ${String(f.family).padEnd(21)} ${f.camera.padEnd(8)} ${String(f.transition).padEnd(10)} ${f.hand ? 'yes ' : 'no  '} ${f.kinetic ? 'yes    ' : 'no     '} ${String(f.depth ?? '?').padEnd(6)} ${f.layers}`);
const nf = G.A.fails.length + G.B.fails.length + G.C.fails.length, nw = G.A.warns.length + G.B.warns.length + G.C.warns.length;
console.log(`[gates] A ${G.A.fails.length ? 'FAILED' : 'passed'} · B ${G.B.fails.length ? 'FAILED' : 'passed'} · C(structure) ${G.C.fails.length ? 'FAILED' : 'passed'}  (${nf} failure(s), ${nw} warning(s))`);
if (a.json) fs.writeFileSync(path.resolve(a.json), JSON.stringify({...G, diversity: feats, checked: new Date().toISOString()}, null, 2));
process.exitCode = nf || (a.strict && nw) ? 1 : 0;
