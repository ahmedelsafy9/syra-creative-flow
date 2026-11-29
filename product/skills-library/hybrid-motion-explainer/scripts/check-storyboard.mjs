#!/usr/bin/env node
// Check the creative plan before any scene is animated.
//
//   node check-storyboard.mjs <project> [--strict]
//
// Reads src/storyboard.json (format: references/creative-direction.md) and reports:
//   - the direction block (message, metaphor, palette meaning, style) is filled in
//   - every scene has its objective, treatment, composition, camera, drawing sequence, transition and beats
//   - key scenes ("key": true) compared 3 to 5 concepts, scored them, and say which one won and why
//   - scenes are in order without gaps or overlaps, and cover the narration
//   - beats point at real words inside their scene (audio/words.json)
//   - every asset the plan names exists: src/sketches/<name>.svg, and stock assets are recorded with their licence in assets.json
//   - the style is a known theme or a preset in src/styles/
// Exit code 1 on failures (with --strict also on warnings).
import fs from 'node:fs';
import path from 'node:path';
import {fail, parseArgs, projectDir, readJson} from './lib.mjs';

export const CRITERIA = ['clarity', 'originality', 'impact', 'metaphor', 'relevance', 'feasibility', 'complexity', 'consistency', 'effort'];
const SCENE_FIELDS = ['objective', 'treatment', 'composition', 'camera', 'sequence', 'transition'];
const BUILTIN_THEMES = ['editorial', 'minimal', 'ink', 'sketchbook', 'technical', 'blueprint'];

export function checkStoryboard(sb, ctx = {}) {
  const fails = [], warns = [];
  const F = m => fails.push(m), W = m => warns.push(m);
  const d = sb.direction ?? {};
  for (const k of ['message', 'metaphor', 'palette']) if (!d[k] || /^(The one thing|The visual idea|Which accent)/.test(d[k])) F(`direction.${k} is missing or still the template text`);
  if (!sb.style) W('no "style": the default editorial theme will be used');
  else if (ctx.styles && !ctx.styles.includes(sb.style)) F(`style "${sb.style}" is neither a built-in theme (${BUILTIN_THEMES.join(', ')}) nor a preset in src/styles/`);
  const scenes = sb.scenes ?? [];
  if (!scenes.length) F('no scenes');
  const ids = new Set();
  let prevEnd = null;
  const words = ctx.words ?? null;
  for (const s of scenes) {
    const tag = `scene ${s.id ?? '?'}`;
    if (!s.id) F(`a scene has no id`);
    if (ids.has(s.id)) F(`${tag}: duplicate id`);
    ids.add(s.id);
    if (!(s.end > s.start)) F(`${tag}: end ${s.end} is not after start ${s.start}`);
    if (prevEnd != null && Math.abs(s.start - prevEnd) > 0.02) (s.start > prevEnd ? W : F)(`${tag}: starts at ${s.start}, the previous scene ends at ${prevEnd} (${s.start > prevEnd ? 'gap' : 'overlap'})`);
    prevEnd = s.end;
    if (!s.narration && !s.intent) W(`${tag}: no narration text or intent`);
    for (const k of SCENE_FIELDS) if (!s[k]) W(`${tag}: no "${k}"`);
    if (!s.beats?.length) W(`${tag}: no beats (nothing is tied to the voice)`);
    for (const b of s.beats ?? []) {
      if (!b.id) F(`${tag}: a beat has no id`);
      if (b.word == null && b.at == null) F(`${tag}: beat ${b.id} has neither "word" nor "at"`);
      if (b.word != null && words) {
        const w = words[b.word];
        if (!w) F(`${tag}: beat ${b.id} points at word ${b.word}, but there are only ${words.length} words`);
        else if (w.start < s.start - 0.3 || w.start > s.end) W(`${tag}: beat ${b.id} is on word ${b.word} "${w.text}" at ${w.start.toFixed(2)}s, outside the scene (${s.start}–${s.end})`);
      }
      if (b.at != null && (b.at < s.start - 0.01 || b.at > s.end)) W(`${tag}: beat ${b.id} at ${b.at}s is outside the scene`);
    }
    if (s.key) {
      const c = s.concepts ?? [];
      if (c.length < 3 || c.length > 5) F(`${tag}: a key scene compares 3 to 5 concepts (has ${c.length})`);
      for (const [i, con] of c.entries()) {
        if (!con.idea) F(`${tag}: concept ${i + 1} has no "idea"`);
        const missing = CRITERIA.filter(k => typeof con.scores?.[k] !== 'number');
        if (missing.length) F(`${tag}: concept ${i + 1} is not scored on ${missing.join(', ')}`);
      }
      const chosen = c.filter(x => x.chosen);
      if (chosen.length !== 1) F(`${tag}: exactly one concept must be "chosen" (has ${chosen.length})`);
      else if (!chosen[0].why) F(`${tag}: the chosen concept does not say why it won`);
    }
    for (const asset of s.assets ?? []) {
      const name = typeof asset === 'string' ? asset : asset.sketch;
      const src = typeof asset === 'string' ? 'original' : asset.source ?? 'original';
      if (name && ctx.sketches && !ctx.sketches.includes(name)) W(`${tag}: asset "${name}" is planned but src/sketches/${name}.svg does not exist yet`);
      if (src === 'stock' && ctx.stock && !ctx.stock.includes(name)) F(`${tag}: stock asset "${name}" is not recorded in assets.json (use: node assets.mjs use <id> <project> --as ${name})`);
    }
  }
  if (ctx.audioDuration && prevEnd != null && prevEnd < ctx.audioDuration - 0.05) F(`the last scene ends at ${prevEnd}s but the narration runs ${ctx.audioDuration.toFixed(2)}s`);
  return {fails, warns, scenes: scenes.length, key: scenes.filter(s => s.key).length};
}

const isMain = process.argv[1] && path.resolve(process.argv[1]).endsWith('check-storyboard.mjs');
if (isMain) {
  const a = parseArgs(process.argv.slice(2), {strict: 'bool'});
  const project = projectDir(a._[0]);
  const sbFile = path.join(project, 'src', 'storyboard.json');
  if (!fs.existsSync(sbFile)) fail(`no ${sbFile}`);
  const sb = readJson(sbFile);
  const wordsFile = path.join(project, 'audio', 'words.json');
  const wj = readJson(wordsFile, null);
  const words = wj ? (Array.isArray(wj) ? wj : wj.words) : null;
  const stylesDir = path.join(project, 'src', 'styles');
  const styles = [...BUILTIN_THEMES, ...(fs.existsSync(stylesDir) ? fs.readdirSync(stylesDir).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)) : [])];
  // themes a project added to its own theme.ts count too
  const themeTs = path.join(project, 'src', 'wb', 'theme.ts');
  if (fs.existsSync(themeTs)) for (const m of fs.readFileSync(themeTs, 'utf8').matchAll(/^ {2}'?([\w-]+)'?: \{/gm)) styles.push(m[1]);
  const skDir = path.join(project, 'src', 'sketches');
  const sketches = fs.existsSync(skDir) ? fs.readdirSync(skDir).filter(f => f.endsWith('.svg')).map(f => f.slice(0, -4)) : [];
  const man = readJson(path.join(project, 'assets.json'), {assets: []});
  const stock = man.assets.map(x => path.basename(x.file, '.svg'));
  const aj = readJson(path.join(project, 'audio', 'audio.json'), null);
  const r = checkStoryboard(sb, {words, styles, sketches, stock, audioDuration: aj?.duration ?? sb.audio?.duration ?? null});
  for (const f of r.fails) console.log(`[fail] ${f}`);
  for (const w of r.warns) console.log(`[warn] ${w}`);
  console.log(`[storyboard] ${r.scenes} scene(s), ${r.key} key scene(s) with compared concepts: ${r.fails.length} failure(s), ${r.warns.length} warning(s)`);
  process.exitCode = r.fails.length || (a.strict && r.warns.length) ? 1 : 0;
}
