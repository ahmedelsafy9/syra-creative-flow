#!/usr/bin/env node
// Text-in-safe-zone check for a built reel. Zero npm dependencies (Node 22+: fetch + WebSocket).
// Loads public/index.html in headless Chrome at 1080x1920, seeks the reel timeline to each time and
// lists every visible piece of card text that falls outside the safe box (platform UI covers it).
// Usage: node safezones.mjs <options.json>   {chrome, page, times:[...], safe:{top,bottom,left,right}, width, height}
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const o = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CDP {
  constructor(url) {
    this.ws = new WebSocket(url); this.seq = 0; this.pending = new Map();
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { res, rej } = this.pending.get(m.id); this.pending.delete(m.id);
        m.error ? rej(new Error(m.error.message)) : res(m.result);
      }
    };
  }
  open() { return new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = () => rej(new Error('CDP socket error')); }); }
  send(method, params = {}) { const id = ++this.seq; this.ws.send(JSON.stringify({ id, method, params })); return new Promise((res, rej) => this.pending.set(id, { res, rej })); }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
}

const CHECK = (t, safe, W, H) => {
  const tl = window.__timelines && window.__timelines.reel;
  if (!tl) return { error: 'no reel timeline on the page' };
  tl.seek(t, false);
  const box = { x0: safe.left, y0: safe.top, x1: W - safe.right, y1: H - safe.bottom };
  const out = [];
  const opacity = (el) => { let o = 1; for (let e = el; e && e !== document.body; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none') return 0; o *= parseFloat(cs.opacity); } return o; };
  document.querySelectorAll('.card-host').forEach((host) => {
    if (getComputedStyle(host).visibility === 'hidden') return;
    const w = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (!/\S/.test(n.data) || !n.parentElement || opacity(n.parentElement) < 0.05) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width < 2 || r.height < 2) continue;
        if (r.right <= 0 || r.bottom <= 0 || r.left >= W || r.top >= H) continue;  // fully off-canvas: not shown
        const bad = [];
        if (r.top < box.y0) bad.push('top'); if (r.bottom > box.y1) bad.push('bottom');
        if (r.left < box.x0) bad.push('left'); if (r.right > box.x1) bad.push('right');
        if (bad.length) out.push({ card: host.dataset.cardId, text: n.data.trim().slice(0, 40), edges: bad,
          rect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] });
      }
    }
  });
  return { t, issues: out };
};

const profile = mkdtempSync(join(tmpdir(), 'reel-safe-'));
const chrome = spawn(o.chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
  '--hide-scrollbars', '--allow-file-access-from-files', `--window-size=${o.width},${o.height}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
let code = 0;
try {
  const wsUrl = await new Promise((res, rej) => {
    let buf = ''; const t = setTimeout(() => rej(new Error('Chrome did not start')), 30000);
    chrome.stderr.on('data', (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(t); res(m[1]); } });
    chrome.on('exit', (c) => rej(new Error('Chrome exited early (' + c + ')')));
  });
  const port = new URL(wsUrl).port;
  const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
  const c = new CDP(page.webSocketDebuggerUrl); await c.open();
  await c.send('Page.enable'); await c.send('Runtime.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: o.width, height: o.height, deviceScaleFactor: 1, mobile: false });
  await c.send('Page.navigate', { url: pathToFileURL(o.page).href });
  for (let i = 0; i < 50; i++) { await sleep(200); if (await c.eval('!!(window.__timelines && window.__timelines.reel) && document.readyState === "complete"')) break; }
  await c.eval('document.fonts.ready.then(() => true)');
  const results = [];
  for (const t of o.times) results.push(await c.eval(`(${CHECK.toString()})(${t}, ${JSON.stringify(o.safe)}, ${o.width}, ${o.height})`));
  console.log(JSON.stringify({ ok: true, results }));
} catch (e) {
  console.log(JSON.stringify({ ok: false, error: String(e.message || e) })); code = 1;
} finally {
  chrome.kill(); await sleep(300);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* Windows may hold files briefly */ }
  process.exit(code);
}
