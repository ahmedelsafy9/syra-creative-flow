#!/usr/bin/env node
// A real browser on the built board: measured facts instead of guesses. Uses HyperFrames' own Chrome.
//
//   node wb_browser.mjs sense <workdir>                     what the marker really does, frame by frame → sense.json
//   node wb_browser.mjs stills <workdir> --at 1.2,3.4       full frames at those seconds → qa/stills/*.png (no video)
//   node wb_browser.mjs seek-test <workdir>                 the same frame reached forwards, backwards and at random must match
//   node wb_browser.mjs sketch <out.png> <a.svg> [b.svg…] [--bg design-tokens.css]
//                                                           drawings on the board colour at 1/3, 2/3 and done, to look at them
// Prints warnings. Exit 1 only if the page itself fails.
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.resolve(here, '..');
const require = createRequire(path.join(skill, 'package.json'));

function chromePath() {
  if (process.env.WB_CHROME) return process.env.WB_CHROME;
  const bin = path.join(skill, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs');
  const r = spawnSync(process.execPath, [bin, 'browser', 'path'], { encoding: 'utf8' });
  const p = (r.stdout || '').trim().split(/\r?\n/).pop();
  if (!p || !fs.existsSync(p)) throw new Error('no Chrome found: run  npx hyperframes browser ensure  in the skill folder');
  return p;
}

async function launch(width, height) {
  const puppeteer = require('puppeteer-core');
  const browser = await puppeteer.launch({ executablePath: chromePath(), headless: 'shell',
    args: ['--allow-file-access-from-files', '--force-color-profile=srgb', '--disable-lcd-text', '--font-render-hinting=none', '--hide-scrollbars'] });
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  return { browser, page };
}

function board(workdir) {
  const report = JSON.parse(fs.readFileSync(path.join(workdir, 'build_report.json'), 'utf8'));
  return { report, url: pathToFileURL(path.join(workdir, 'public', 'index.html')).href };
}

async function open(page, url) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url, { waitUntil: 'load' });
  try {
    await page.waitForFunction('window.__wbReady === true || !!window.__wbError', { timeout: 30000 });
  } catch { errors.push('the board never became ready'); }
  const bad = await page.evaluate(() => window.__wbError || null);
  if (bad) errors.push(bad);
  if (errors.length) throw new Error('the page failed:\n' + errors.join('\n'));
  await page.evaluate(() => { window.__tl = window.__timelines.whiteboard; window.__tl.pause(); window.__seek = t => { window.__tl.seek(t, false); }; });
}

const seekTo = (page, t) => page.evaluate(x => window.__seek(x), t);

async function sense(workdir) {
  const { report, url } = board(workdir);
  const { browser, page } = await launch(report.width, report.height);
  await open(page, url);
  const events = await page.evaluate(() => WB.report());
  const fps = report.fps, N = Math.round(report.duration * fps), S = report.safe_area, W = report.width, H = report.height;
  const out = { events, warnings: [] };

  // the pen on every frame: teleports and leaving the frame
  const tips = await page.evaluate((N, fps) => {
    const r = []; for (let f = 0; f < N; f++) { const p = WB.penAt(f / fps); r.push(p ? [+p.x.toFixed(1), +p.y.toFixed(1), p.id, p.card] : null); } return r;
  }, N, fps);
  let outside = 0, worstJump = 0;
  const jumps = [];
  tips.forEach((p, f) => {
    if (!p) return;
    if (p[0] < 0 || p[1] < 0 || p[0] > W || p[1] > H) outside++;
    const q = tips[f - 1];
    if (!q || q[3] !== p[3]) return;     // a new board is a clean start, not a jump
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    worstJump = Math.max(worstJump, d);
    if (d > 260) jumps.push({ at: +(f / fps).toFixed(2), px: Math.round(d), from: q[2] || 'moving', to: p[2] || 'moving' });
  });
  out.pen = { frames_with_pen: tips.filter(Boolean).length, jumps, worst_step_px: Math.round(worstJump), outside };
  if (jumps.length) {
    const shown = jumps.slice(0, 8).map(j => `${j.at}s ${j.px}px ${j.from}→${j.to}`).join(', ');
    out.warnings.push(`the pen jumps on ${jumps.length} frame(s): ${shown}${jumps.length > 8 ? ', …' : ''} — give it more time between those pieces, or draw them closer together`);
  }
  if (outside) out.warnings.push(`pen outside the frame on ${outside} frames`);

  for (const e of events) {
    if (e.delay > 0.2) out.warnings.push(`#${e.id} starts ${e.delay.toFixed(2)}s after its word (the marker was busy) — move its cue or the one before`);
    if (e.kind !== 'wash' && e.speed > 3000) out.warnings.push(`#${e.id} is rushed: ${e.speed} px/s (wanted ${e.wanted}s, got ${e.dur}s) — it has to finish before the next word; simplify it or give it more time`);
    if (e.kind === 'draw' && !e.strokes) out.warnings.push(`#${e.id} has no strokes to draw`);
  }

  // each board at its finished moment: where everything really is
  const cards = await page.evaluate(() => [...document.querySelectorAll('.card-host')].map(h => ({ id: h.dataset.cardId, start: +h.dataset.start, dur: +h.dataset.duration })));
  out.boards = [];
  for (const c of cards) {
    const t = c.start + c.dur - 0.45;
    await seekTo(page, t);
    const m = await page.evaluate((id, S, W, H) => {
      const host = document.querySelector(`.card-host[data-card-id="${id}"]`), st = document.getElementById('stage').getBoundingClientRect();
      const boxes = [];
      host.querySelectorAll('[data-anim="pen-write"], [data-drawing], svg.board > g, img').forEach(el => {
        const r = el.getBoundingClientRect(); if (!r.width && !r.height) return;
        boxes.push({ id: el.id || el.tagName, text: el.matches('[data-anim="pen-write"]'), l: r.left - st.left, t: r.top - st.top, r: r.right - st.left, b: r.bottom - st.top });
      });
      const off = boxes.filter(b => b.l < S.left - 2 || b.t < S.top - 2 || b.r > W - S.right + 2 || b.b > H - S.bottom + 2).map(b => b.id);
      const texts = boxes.filter(b => b.text), hits = [];
      for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
        const a = texts[i], c = texts[j];
        if (a.l < c.r - 4 && c.l < a.r - 4 && a.t < c.b - 4 && c.t < a.b - 4) hits.push(a.id + ' × ' + c.id);
      }
      return { n: boxes.length, off, hits };
    }, c.id, S, W, H);
    out.boards.push({ id: c.id, at: +t.toFixed(2), ...m });
    if (m.off.length) out.warnings.push(`board ${c.id}: outside the safe area: ${m.off.join(', ')}`);
    if (m.hits.length) out.warnings.push(`board ${c.id}: text on text: ${m.hits.join(', ')}`);
  }
  fs.writeFileSync(path.join(workdir, 'sense.json'), JSON.stringify(out, null, 1));
  const delays = events.map(e => e.delay), speeds = events.filter(e => e.kind !== 'wash').map(e => e.speed);
  console.log(`[sense] ${events.length} pen events · latest start after its word ${Math.max(0, ...delays).toFixed(2)}s · fastest ${Math.max(0, ...speeds)} px/s · pen jumps ${jumps.length} · worst step ${Math.round(worstJump)} px`);
  out.warnings.forEach(w => console.log('[warn]  ' + w));
  await browser.close();
}

async function stills(workdir, at, dir) {
  const { report, url } = board(workdir);
  const { browser, page } = await launch(report.width, report.height);
  await open(page, url);
  const out = dir || path.join(workdir, 'qa', 'stills');
  fs.mkdirSync(out, { recursive: true });
  const times = at.length ? at : report.hero_times;
  for (const t of times) {
    await seekTo(page, t);
    const f = path.join(out, `${t.toFixed(2).padStart(7, '0')}.png`);
    await page.screenshot({ path: f });
    console.log(f);
  }
  await browser.close();
}

async function seekTest(workdir) {
  const { report, url } = board(workdir);
  const { browser, page } = await launch(report.width, report.height);
  await open(page, url);
  const hash = async t => { await seekTo(page, t); return createHash('sha256').update(await page.screenshot({ type: 'png' })).digest('hex').slice(0, 16); };
  const D = report.duration, ts = [0.1, 0.3, 0.5, 0.72, 0.9].map(k => +(D * k).toFixed(3));
  const forward = []; for (const t of ts) forward.push(await hash(t));
  const backward = []; for (const t of [...ts].reverse()) backward.push(await hash(t));
  backward.reverse();
  const bad = ts.filter((_, i) => forward[i] !== backward[i]);
  console.log(bad.length ? `[seek-test] DIFFERENT at ${bad.join(', ')}s` : `[seek-test] same pixels forwards and backwards at ${ts.join(', ')}s`);
  await browser.close();
  if (bad.length) process.exit(1);
}

async function sketchSheet(outPng, files, bgCss) {
  const cell = 420, rows = files.length, W = cell * 3 + 40, H = rows * (cell + 44) + 20;
  const css = bgCss && fs.existsSync(bgCss) ? fs.readFileSync(bgCss, 'utf8').replace(/@font-face\s*\{[^}]*\}/g, '') : ':root{--bg:#fff;--text:#222;--accent-0:#e4572e;--accent-1:#2a9d8f;--accent-2:#2e73fc;--muted:#888;--surface:#f4f4f4;--stroke:#ddd}';
  const rowsHtml = files.map(f => {
    const raw = fs.readFileSync(f, 'utf8').replace(/<\?xml[^>]*>/, '');
    return `<h4>${path.basename(f)}</h4><div class="row">${[1 / 3, 2 / 3, 1].map(p => `<div class="cell" data-p="${p}">${raw}</div>`).join('')}</div>`;
  }).join('');
  const page_ = `<!doctype html><meta charset="utf-8"><style>${css}
  body{margin:0;padding:10px 20px;background:var(--bg);color:var(--text);font:18px sans-serif} h4{margin:8px 0 4px;font-weight:500;opacity:.7}
  .row{display:flex;gap:0}.cell{width:${cell}px;height:${cell}px;border:1px solid var(--stroke);fill:none;stroke:var(--text);stroke-width:7;stroke-linecap:round;stroke-linejoin:round}
  .cell svg{width:100%;height:100%}</style>${rowsHtml}`;
  const { browser, page } = await launch(W, H);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setContent(page_, { waitUntil: 'load' });
  const stats = await page.evaluate(() => {
    const SH = 'path,line,polyline,polygon,circle,ellipse,rect', res = [];
    document.querySelectorAll('.cell').forEach(c => {
      const P = +c.dataset.p, ss = [...c.querySelectorAll(SH)], tot = ss.reduce((n, s) => n + s.getTotalLength(), 0); let acc = 0;
      ss.forEach(s => { const L = s.getTotalLength(), u = Math.max(0, Math.min(1, (P * tot - acc) / (L || 1))); acc += L;
        s.setAttribute('stroke-dasharray', `${L + 2} ${L + 6}`); s.setAttribute('stroke-dashoffset', (L + 2) * (1 - u)); s.style.opacity = u > 0 ? '' : '0'; });
      if (P === 1) res.push({ strokes: ss.length, length: Math.round(tot) });
    });
    return res;
  });
  fs.mkdirSync(path.dirname(path.resolve(outPng)), { recursive: true });
  await page.screenshot({ path: outPng });
  await browser.close();
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(`[sketch] ${outPng}  ${files.map((f, i) => `${path.basename(f)}: ${stats[i].strokes} strokes`).join(' · ')}`);
}

const [cmd, a, ...rest] = process.argv.slice(2);
const opt = k => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : null; };
try {
  if (cmd === 'sense') await sense(path.resolve(a));
  else if (cmd === 'stills') await stills(path.resolve(a), (opt('--at') || '').split(',').filter(Boolean).map(Number), opt('-o'));
  else if (cmd === 'seek-test') await seekTest(path.resolve(a));
  else if (cmd === 'sketch') {
    const skip = new Set(); rest.forEach((x, i) => { if (x === '--bg') { skip.add(i); skip.add(i + 1); } });
    await sketchSheet(a, rest.filter((_, i) => !skip.has(i)), opt('--bg'));
  } else { console.log('usage: wb_browser.mjs sense|stills|seek-test|sketch …'); process.exit(2); }
} catch (e) { console.error('[error] ' + e.message); process.exit(1); }
