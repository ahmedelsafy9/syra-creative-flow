#!/usr/bin/env node
// The production orchestrator. Keeps the project's state in production/manifest.json (never in the
// conversation), runs the stages in order, renders scenes independently and only when they changed,
// and refuses to move on while a quality gate is open.
//
//   node produce.mjs <project> status                 stages, gates, scenes and what is stale
//   node produce.mjs <project> check                  gates A + B (+ C structure): narrative, plan, designs, assets, diversity
//   node produce.mjs <project> keyframes              static design frames of every scene -> production/keyframes (Gate C needs eyes)
//   node produce.mjs <project> approve <ids|all> --gate C --note "looked at the keyframes: ..."
//   node produce.mjs <project> render [--scene id[,id]] [--force] [--scale 1]
//                                                      renders only scenes whose inputs changed (frame cache per scene)
//   node produce.mjs <project> assemble               joins the cached frames, adds the untouched narration, validates
//   node produce.mjs <project> critic                 motion + audio critic on the master (Gate D/E evidence)
//   node produce.mjs <project> all [--force]          check -> render -> assemble -> critic (keyframes must be approved first)
//
// A scene's cache key covers its scene file, design, motion blueprint, storyboard entry, the word timings,
// every asset and sketch it names, the engine (src/wb, src/studio), fonts and styles, and the previous scene's
// key when its transition reaches back into it. Change one scene and only that scene (and a scene that
// transitions out of it) renders again.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {SKILL, fail, findBinary, openHarness, parseArgs, probe, projectDir, readJson, run, runAsync, runHarness, tc} from './lib.mjs';

const a = parseArgs(process.argv.slice(2), {force: 'bool'});
const project = projectDir(a._[0]);
const cmd = a._[1] ?? 'status';
const prodDir = path.join(project, 'production');
const manPath = path.join(prodDir, 'manifest.json');
fs.mkdirSync(prodDir, {recursive: true});
const sb = readJson(path.join(project, 'src', 'storyboard.json'), null);
if (!sb) fail('no src/storyboard.json');

// ------------------------------------------------------------------ the manifest
function loadManifest() {
  const m = readJson(manPath, null) ?? {
    version: 1,
    project: path.basename(project),
    created: new Date().toISOString(),
    inputs: {},
    settings: {},
    gates: {A: {status: 'open'}, B: {status: 'open'}, C: {status: 'open', scenes: {}}, D: {status: 'open'}, E: {status: 'open'}},
    scenes: {},
    outputs: {},
    log: [],
  };
  const canvas = {width: 1920, height: 1080, fps: 30, ...(sb.canvas ?? {})};
  m.settings = {...canvas, ...m.settings, width: canvas.width, height: canvas.height, fps: canvas.fps};
  const narr = sb.audio?.narration ? path.join(project, sb.audio.narration) : null;
  if (narr && fs.existsSync(narr)) m.inputs.narration = {file: path.relative(project, narr), sha256: sha(fs.readFileSync(narr)), duration: sb.audio.duration ?? null};
  const scriptFile = ['script.txt', 'script.md', 'audio/transcript.txt'].map(f => path.join(project, f)).find(f => fs.existsSync(f));
  if (scriptFile) m.inputs.script = path.relative(project, scriptFile);
  for (const s of sb.scenes) {
    m.scenes[s.id] ??= {status: 'planned'};
    Object.assign(m.scenes[s.id], {start: s.start, end: s.end, treatment: s.treatment ?? null});
  }
  for (const id of Object.keys(m.scenes)) if (!sb.scenes.some(s => s.id === id)) delete m.scenes[id];
  return m;
}
const save = m => fs.writeFileSync(manPath, JSON.stringify(m, null, 2) + '\n');
const log = (m, text) => {
  m.log.push({at: new Date().toISOString(), text});
  console.log(`[produce] ${text}`);
};
const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
// Motion Canvas transitions draw the previous scene, so a scene is rendered from a few frames before
// its start (the pre-roll) and those frames are discarded at assembly. Part of every cache key.
const PREROLL = 6;
const RENDER_STRATEGY = `preroll-${PREROLL}`;

// ------------------------------------------------------------------ scene cache keys
function filesUnder(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, {withFileTypes: true}).flatMap(e => (e.isDirectory() ? filesUnder(path.join(dir, e.name)) : [path.join(dir, e.name)])).sort();
}
const engineKey = (() => {
  let k = '';
  return () => {
    if (k) return k;
    const h = crypto.createHash('sha256');
    for (const f of [...filesUnder(path.join(project, 'src', 'wb')), ...filesUnder(path.join(project, 'src', 'studio')), ...filesUnder(path.join(project, 'src', 'styles')), path.join(project, 'src', 'fonts.ts'), path.join(project, 'src', 'project.ts'), path.join(project, 'audio', 'words.json')]) if (fs.existsSync(f)) h.update(f + fs.readFileSync(f));
    return (k = h.digest('hex'));
  };
})();
function sceneFiles(id) {
  const out = [path.join(project, 'src', 'scenes', `${id}.tsx`), path.join(project, 'src', 'design', `${id}.design.json`), path.join(project, 'src', 'motion', `${id}.motion.json`)].filter(f => fs.existsSync(f));
  const design = readJson(path.join(project, 'src', 'design', `${id}.design.json`), null);
  for (const l of design?.layers ?? []) {
    if (l.src) out.push(path.join(project, l.src));
    if (l.svg) out.push(path.join(project, 'src', 'sketches', l.svg.replace(/^src\/sketches\//, '')));
  }
  // hand-written scene files may import sketches directly
  const tsx = out[0] && fs.existsSync(out[0]) ? fs.readFileSync(out[0], 'utf8') : '';
  for (const m of tsx.matchAll(/'\.\.\/sketches\/([^'?]+)/g)) out.push(path.join(project, 'src', 'sketches', m[1]));
  return [...new Set(out)];
}
function sceneKeys() {
  const keys = {};
  let prev = '';
  for (const s of sb.scenes) {
    const h = crypto.createHash('sha256').update(RENDER_STRATEGY).update(engineKey()).update(JSON.stringify(s));
    for (const f of sceneFiles(s.id)) h.update(f + (fs.existsSync(f) ? sha(fs.readFileSync(f)) : 'missing'));
    const motion = readJson(path.join(project, 'src', 'motion', `${s.id}.motion.json`), null);
    const tin = motion?.transition_in?.type;
    if (tin && tin !== 'cut' && tin !== 'none') h.update(prev); // the transition shows the previous scene
    keys[s.id] = h.digest('hex').slice(0, 16);
    prev = keys[s.id];
  }
  return keys;
}
const frameDir = id => path.join(project, 'output', `frames_${id}`);
const framesIn = dir => (fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /^\d+\.png$/.test(f)).map(f => parseInt(f, 10)) : []);

// ------------------------------------------------------------------ commands
const m = loadManifest();
const node = (script, args, opts = {}) => run(process.execPath, [path.join(SKILL, 'scripts', script), ...args], {stdio: 'inherit', allowFail: true, ...opts});

if (cmd === 'status') {
  const keys = sceneKeys();
  console.log(`[produce] ${m.project}: ${sb.scenes.length} scene(s), ${m.settings.width}×${m.settings.height} @ ${m.settings.fps} fps`);
  console.log(`          inputs: narration ${m.inputs.narration?.file ?? '(none)'}${m.inputs.script ? `, script ${m.inputs.script}` : ''}`);
  console.log(`          gates: ${Object.entries(m.gates).map(([g, v]) => `${g}=${v.status}`).join('  ')}`);
  for (const s of sb.scenes) {
    const r = m.scenes[s.id]?.render;
    const stale = !r || r.key !== keys[s.id];
    const gc = m.gates.C.scenes?.[s.id]?.status ?? 'open';
    console.log(`          ${s.id.padEnd(16)} ${tc(s.start)}–${tc(s.end)}  design ${gc.padEnd(8)} render ${r ? (stale ? 'stale' : 'cached') : 'none'}`);
  }
  if (m.outputs.master) console.log(`          master: ${m.outputs.master}`);
} else if (cmd === 'check') {
  const r1 = node('check-storyboard.mjs', [project]);
  const r2 = node('validate-project.mjs', [project, '--json', path.join(prodDir, 'gates.json')]);
  // every video is styled from scratch: its style must be its own and unlike every earlier video's
  const r3 = node('style-check.mjs', [project]);
  const g = readJson(path.join(prodDir, 'gates.json'), {});
  m.gates.A = {status: g.A?.fails?.length ? 'failed' : 'passed', at: new Date().toISOString(), ...g.A};
  m.gates.B = {status: g.B?.fails?.length || r1.status || r3.status ? 'failed' : 'passed', at: new Date().toISOString(), ...g.B, style: r3.status ? 'repeats an earlier style or is not made for this video' : 'new'};
  m.gates.C = {...m.gates.C, structure: g.C ?? null};
  log(m, `check: gate A ${m.gates.A.status}, gate B ${m.gates.B.status}${g.C?.fails?.length ? `, gate C structure has ${g.C.fails.length} failure(s)` : ''}`);
  save(m);
  process.exitCode = r1.status || r2.status || r3.status ? 1 : 0;
} else if (cmd === 'keyframes') {
  const times = sb.scenes.map(s => {
    const d = readJson(path.join(project, 'src', 'design', `${s.id}.design.json`), null);
    return d?.keyframe ?? s.end - 0.4;
  });
  node('stills.mjs', [project, '--at', times.map(t => t.toFixed(2)).join(','), '--scale', String(a.scale ?? 0.5), '--cols', '3', '--out', 'production/keyframes']);
  m.gates.C.scenes ??= {};
  sb.scenes.forEach((s, i) => (m.gates.C.scenes[s.id] = {...(m.gates.C.scenes[s.id] ?? {}), keyframe: times[i], status: m.gates.C.scenes[s.id]?.status === 'approved' ? 'approved' : 'review'}));
  log(m, 'keyframes written to production/keyframes: look at every one, then approve the scenes that are visually acceptable (gate C)');
  save(m);
} else if (cmd === 'approve') {
  const gate = String(a.gate ?? 'C');
  const ids = String(a._[2] ?? '');
  if (!ids) fail('usage: produce.mjs <project> approve <scene,scene|all> --gate C --note "what you looked at"');
  if (!a.note) fail('approve needs --note: say what you inspected (approval is evidence, not a formality)');
  if (gate === 'C') {
    const list = ids === 'all' ? sb.scenes.map(s => s.id) : ids.split(',');
    m.gates.C.scenes ??= {};
    for (const id of list) {
      if (!m.scenes[id]) fail(`no scene ${id}`);
      m.gates.C.scenes[id] = {...(m.gates.C.scenes[id] ?? {}), status: 'approved', note: a.note, at: new Date().toISOString()};
    }
    m.gates.C.status = sb.scenes.every(s => m.gates.C.scenes[s.id]?.status === 'approved') ? 'passed' : 'partial';
  } else {
    m.gates[gate] = {...(m.gates[gate] ?? {}), status: 'passed', note: a.note, at: new Date().toISOString()};
  }
  log(m, `gate ${gate} approved for ${ids}: ${a.note}`);
  save(m);
} else if (cmd === 'render' || cmd === 'all') {
  if (cmd === 'all') {
    const r = node('validate-project.mjs', [project, '--json', path.join(prodDir, 'gates.json')]);
    if (r.status) fail('gates A/B/C structure failed: fix the plan before rendering (produce.mjs check)');
    if (node('style-check.mjs', [project]).status && !a.force) fail('gate B: the style is not new (style-check.mjs): design this video its own style');
  }
  const want = a.scene ? String(a.scene).split(',') : null;
  const unapproved = sb.scenes.filter(s => (!want || want.includes(s.id)) && m.gates.C.scenes?.[s.id]?.status !== 'approved').map(s => s.id);
  if (unapproved.length && !a.force) fail(`gate C: the static design of ${unapproved.join(', ')} has not been approved. Run keyframes, look, approve (or --force for a draft).`);
  const keys = sceneKeys();
  const {width, height, fps} = m.settings;
  const scale = parseFloat(a.scale ?? '1');
  const h = await openHarness(project);
  let rendered = 0;
  try {
    const st = await runHarness(h, {mode: 'info', w: width, h: height, fps, scale: 1});
    const info = st.info;
    fs.writeFileSync(path.join(project, 'output', 'sense.json'), JSON.stringify({project: m.project, generated: new Date().toISOString(), fps, width, height, duration: info.duration, frames: info.frames, scenes: info.scenes, reports: info.reports, logs: st.logs}, null, 2));
    // The whiteboard promise is that the hand puts every element on the board, on its word, at a hand's
    // pace. Any warning that breaks it stops the render (no frames are written) unless --force.
    const PEN_ERROR = /starts .* late|rushed|faster than a hand|still drawing|no time to leave|declared after|never drawn by the pen|cannot be drawn|not part of the whiteboard grammar|not found|font not loaded|which audio\/words\.json does not have|not drawn in this scene/;
    const penErrors = [];
    for (const [scene, rep] of Object.entries(info.reports))
      for (const w of rep.warnings ?? []) {
        const hard = PEN_ERROR.test(w);
        if (hard) penErrors.push(`${scene}: ${w}`);
        console.log(`[${hard ? 'pen error' : 'warn'}] ${scene}: ${w}`);
      }
    m.gates.C = {...m.gates.C, penErrors: penErrors.length};
    if (penErrors.length && !a.force) {
      save(m);
      await h.close();
      fail(`${penErrors.length} pen error(s): the hand must draw every element on time and at a hand's pace. Move the cue, give the piece more time or simplify it, then render again (--force only for a draft).`);
    }
    const byName = Object.fromEntries(info.scenes.map(s => [s.name, s]));
    for (const s of sb.scenes) {
      const mc = byName[s.id];
      if (!mc) fail(`scene ${s.id} is in the storyboard but not in src/project.ts`);
      const rec = (m.scenes[s.id] ??= {});
      const have = framesIn(frameDir(s.id));
      const complete = have.length >= mc.lastFrame - mc.firstFrame && have.includes(mc.firstFrame);
      const fresh = rec.render?.key === keys[s.id] && complete && rec.render?.scale === scale && rec.render?.width === width;
      if ((want && !want.includes(s.id)) || (fresh && !a.force)) {
        if (fresh) console.log(`[produce] ${s.id}: cached (${have.length} frames)`);
        continue;
      }
      fs.rmSync(frameDir(s.id), {recursive: true, force: true});
      const t0 = Date.now();
      const pre = Math.max(0, mc.firstFrame - PREROLL);
      console.log(`[produce] ${s.id}: rendering frames ${mc.firstFrame}–${mc.lastFrame - 1}${pre < mc.firstFrame ? ` (from ${pre}: pre-roll for the transition)` : ''} ...`);
      await runHarness(h, {mode: 'render', exporter: 'png', w: width, h: height, fps, scale, from: (pre / fps).toFixed(6), to: ((mc.lastFrame - 0.5) / fps).toFixed(6), name: `frames_${s.id}`});
      for (const f of framesIn(frameDir(s.id))) if (f < mc.firstFrame) fs.rmSync(path.join(frameDir(s.id), String(f).padStart(6, '0') + '.png'));
      const got = framesIn(frameDir(s.id));
      if (!got.length) fail(`${s.id}: the renderer wrote no frames to ${frameDir(s.id)}`);
      rec.render = {key: keys[s.id], frames: [mc.firstFrame, mc.lastFrame], count: got.length, scale, width, height, seconds: +((Date.now() - t0) / 1000).toFixed(1), at: new Date().toISOString()};
      rec.status = 'rendered';
      rendered++;
      log(m, `${s.id}: ${got.length} frames in ${rec.render.seconds}s`);
      save(m);
    }
  } finally {
    await h.close();
  }
  log(m, `render: ${rendered} scene(s) rendered, ${sb.scenes.length - rendered} from cache`);
  save(m);
  if (cmd === 'all') {
    node('produce.mjs', [project, 'assemble', ...(a.out ? ['--out', a.out] : [])]);
    node('produce.mjs', [project, 'critic']);
  }
} else if (cmd === 'assemble') {
  const sense = readJson(path.join(project, 'output', 'sense.json'), null);
  if (!sense) fail('render first');
  // a scene whose transition shows the previous scene is stale when that scene changed: its first frames
  // would still show the old picture. Never assemble a master from stale frames.
  const keysNow = sceneKeys();
  const stale = sb.scenes.filter(s => m.scenes[s.id]?.render?.key !== keysNow[s.id]).map(s => s.id);
  if (stale.length && !a.force) fail(`stale scene render(s): ${stale.join(', ')} (changed, or their transition shows a scene that changed). Run "produce.mjs render" first (it renders only what is stale).`);
  const fps = sense.fps, total = sense.frames;
  const master = path.join(project, 'output', '_master_frames');
  fs.rmSync(master, {recursive: true, force: true});
  fs.mkdirSync(master, {recursive: true});
  const missing = [];
  let linked = 0;
  for (let f = 0; f < total; f++) {
    const sc = sense.scenes.find(s => f >= s.firstFrame && f < s.lastFrame) ?? sense.scenes[sense.scenes.length - 1];
    const name = String(f).padStart(6, '0') + '.png';
    let src = path.join(frameDir(sc.name), name);
    if (!fs.existsSync(src)) {
      // a neighbouring scene's range may hold the boundary frame
      const alt = sense.scenes.map(s => path.join(frameDir(s.name), name)).find(p => fs.existsSync(p));
      if (!alt) {
        missing.push(f);
        continue;
      }
      src = alt;
    }
    try {
      fs.linkSync(src, path.join(master, name));
    } catch {
      fs.copyFileSync(src, path.join(master, name));
    }
    linked++;
  }
  if (missing.length) fail(`${missing.length} frame(s) missing (first: ${missing.slice(0, 5).join(', ')}): render the scenes that own them`);
  const ffmpeg = findBinary('ffmpeg', project);
  const audio = ['mix', 'narration'].flatMap(s => ['wav', 'm4a', 'mp3', 'flac'].map(e => path.join(project, 'audio', `${s}.${e}`))).find(f => fs.existsSync(f));
  const out = path.resolve(project, a.out ?? `output/${m.project}_master.mp4`);
  fs.mkdirSync(path.dirname(out), {recursive: true});
  const length = total / fps;
  const args = ['-v', 'error', '-y', '-framerate', String(fps), '-start_number', '0', '-i', path.join(master, '%06d.png')];
  if (audio) args.push('-i', audio);
  args.push('-map', '0:v:0', '-c:v', 'libx264', '-preset', String(a.preset ?? 'slow'), '-crf', String(a.crf ?? 16), '-pix_fmt', 'yuv420p', '-r', String(fps), '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2');
  if (audio) args.push('-map', '1:a:0', '-c:a', 'aac', '-b:a', '256k', '-af', 'apad', '-t', length.toFixed(3));
  args.push('-movflags', '+faststart', out);
  const t0 = Date.now();
  await runAsync(ffmpeg, args);
  fs.rmSync(master, {recursive: true, force: true});
  log(m, `assembled ${linked} frames + ${audio ? path.relative(project, audio) : 'no audio'} -> ${path.relative(project, out)} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  const scale = Object.values(m.scenes)[0]?.render?.scale ?? 1;
  const qa = [out, '--project', project];
  if (audio) qa.push('--audio', audio);
  if (scale !== 1) qa.push('--scale', String(scale));
  const r = node('validate-video.mjs', qa);
  m.outputs.master = path.relative(project, out);
  // the style is now used: later videos must not repeat it
  if (r.status === 0) node('style-check.mjs', [project, '--record']);
  m.gates.E = {...m.gates.E, validation: r.status === 0 ? 'passed' : 'failed', qa: path.relative(project, out.replace(/\.mp4$/, '_qa.json'))};
  save(m);
  process.exitCode = r.status ? 1 : 0;
} else if (cmd === 'critic') {
  if (!m.outputs.master) fail('assemble first');
  const masterFile = path.join(project, m.outputs.master);
  const r = node('critic.mjs', [masterFile, '--project', project]);
  const cPath = path.join(prodDir, 'critic.json');
  // never report an old critic run as if it were about this master
  if (!fs.existsSync(cPath) || fs.statSync(cPath).mtimeMs < fs.statSync(masterFile).mtimeMs) {
    m.gates.D = {...m.gates.D, status: 'failed', critic: null};
    log(m, 'critic did not produce a report for this master (see the error above): gate D failed');
    save(m);
    process.exit(1);
  }
  const c = readJson(cPath, null);
  m.gates.D = {...m.gates.D, critic: c ? {problems: c.problems?.length ?? 0, report: 'production/critic.json'} : null, status: m.gates.D.status === 'passed' ? 'passed' : 'review'};
  log(m, `critic: ${c?.problems?.length ?? '?'} problem(s) flagged; filmstrips in production/filmstrips. Look at them, then approve gate D and E.`);
  save(m);
  process.exitCode = r.status ? 1 : 0;
} else {
  fail(`unknown command "${cmd}" (status | check | keyframes | approve | render | assemble | critic | all)`);
}
