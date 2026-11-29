// Shared helpers for the motion-whiteboard scripts. Node 18+, no dependencies of its own:
// vite / puppeteer-core / ffmpeg are taken from the project the script is pointed at.
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

export const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function parseArgs(argv, spec = {}) {
  // spec: {flagName: 'bool' | 'string'}; everything else is positional
  const out = {_: []};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const key = (eq > 0 ? a.slice(2, eq) : a.slice(2)).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      if (eq > 0) out[key] = a.slice(eq + 1);
      else if (spec[key] === 'bool' || i + 1 >= argv.length || argv[i + 1].startsWith('--')) out[key] = true;
      else out[key] = argv[++i];
    } else out._.push(a);
  }
  return out;
}

export function fail(msg) {
  console.error(`[error] ${msg}`);
  process.exit(1);
}

export function projectDir(arg) {
  const dir = path.resolve(arg ?? '.');
  if (!fs.existsSync(path.join(dir, 'package.json')) || !fs.existsSync(path.join(dir, 'src', 'project.ts'))) {
    fail(`${dir} is not a whiteboard project (no package.json + src/project.ts). Create one with: node ${path.join(SKILL, 'scripts', 'setup-project.mjs')} <dir>`);
  }
  return dir;
}

/** Import a package from the project's node_modules (the scripts live elsewhere). */
export async function importFrom(project, name) {
  const require = createRequire(path.join(project, 'package.json'));
  let resolved;
  try {
    resolved = require.resolve(name);
  } catch {
    fail(`"${name}" is not installed in ${project}. Run "npm install" there.`);
  }
  // prefer the ESM entry when the package has one
  try {
    const pkgPath = require.resolve(`${name}/package.json`);
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const esm = pkg.exports?.['.']?.import;
    const entry = typeof esm === 'string' ? esm : esm?.default;
    if (entry) resolved = path.join(path.dirname(pkgPath), entry);
  } catch {
    /* keep the CJS entry */
  }
  return import(pathToFileURL(resolved).href);
}

function onPath(bin) {
  const r = spawnSync(bin, ['-version'], {encoding: 'utf8'});
  return r.status === 0;
}

/** ffmpeg / ffprobe: env override, then PATH, then the copies Motion Canvas' ffmpeg plugin installs. */
export function findBinary(name, project) {
  const env = process.env[name === 'ffmpeg' ? 'WB_FFMPEG' : 'WB_FFPROBE'];
  if (env && fs.existsSync(env)) return env;
  if (onPath(name)) return name;
  if (project) {
    try {
      const require = createRequire(path.join(project, 'package.json'));
      const p = require(name === 'ffmpeg' ? '@ffmpeg-installer/ffmpeg' : '@ffprobe-installer/ffprobe').path;
      if (p && fs.existsSync(p)) return p;
    } catch {
      /* fall through */
    }
  }
  fail(`${name} not found. Install FFmpeg (https://ffmpeg.org) or set ${name === 'ffmpeg' ? 'WB_FFMPEG' : 'WB_FFPROBE'} to its path.`);
}

export function run(bin, args, opts = {}) {
  const r = spawnSync(bin, args, {encoding: opts.encoding === null ? undefined : 'utf8', maxBuffer: 1 << 30, ...opts});
  if (r.error) fail(`${bin}: ${r.error.message}`);
  if (r.status !== 0 && !opts.allowFail) fail(`${path.basename(bin)} ${args.join(' ').slice(0, 300)}\n${(r.stderr || '').toString().slice(-1500)}`);
  return r;
}

export function runAsync(bin, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {stdio: ['ignore', 'pipe', 'pipe'], ...opts});
    let out = '', err = '';
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.on('error', reject);
    child.on('close', code => (code === 0 ? resolve({stdout: out, stderr: err}) : reject(new Error(`${path.basename(bin)} exited ${code}: ${err.slice(-1200)}`))));
  });
}

/** Stream facts of a media file. */
export function probe(file, project) {
  const ffprobe = findBinary('ffprobe', project);
  const r = run(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
  const j = JSON.parse(r.stdout);
  const v = j.streams.find(s => s.codec_type === 'video');
  const a = j.streams.find(s => s.codec_type === 'audio');
  const rate = v?.avg_frame_rate ?? v?.r_frame_rate ?? '0/1';
  const [n, d] = rate.split('/').map(Number);
  return {
    duration: parseFloat(j.format.duration ?? v?.duration ?? a?.duration ?? '0'),
    width: v?.width ?? 0,
    height: v?.height ?? 0,
    fps: d ? n / d : 0,
    frames: v?.nb_frames ? parseInt(v.nb_frames, 10) : null,
    videoDuration: v?.duration ? parseFloat(v.duration) : null,
    audioDuration: a?.duration ? parseFloat(a.duration) : null,
    hasVideo: !!v,
    hasAudio: !!a,
    videoCodec: v?.codec_name ?? null,
    audioCodec: a?.codec_name ?? null,
    pixFmt: v?.pix_fmt ?? null,
    sampleRate: a?.sample_rate ? parseInt(a.sample_rate, 10) : null,
  };
}

export function findBrowser() {
  const env = process.env.WB_BROWSER || process.env.PUPPETEER_EXECUTABLE_PATH;
  if (env && fs.existsSync(env)) return env;
  const home = process.env.HOME || process.env.USERPROFILE || '';
  const candidates =
    process.platform === 'win32'
      ? [
          `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
          `${process.env['PROGRAMFILES(X86)']}\\Google\\Chrome\\Application\\chrome.exe`,
          `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
          `${process.env['PROGRAMFILES(X86)']}\\Microsoft\\Edge\\Application\\msedge.exe`,
          `${process.env.PROGRAMFILES}\\Microsoft\\Edge\\Application\\msedge.exe`,
        ]
      : process.platform === 'darwin'
        ? [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Chromium.app/Contents/MacOS/Chromium',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            `${home}/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`,
          ]
        : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium', '/usr/bin/microsoft-edge'];
  for (const c of candidates) if (c && fs.existsSync(c)) return c;
  // a Chrome downloaded by `npx @puppeteer/browsers install chrome@stable`
  const cache = path.join(home, '.cache', 'puppeteer', 'chrome');
  if (fs.existsSync(cache)) {
    const stack = [cache];
    while (stack.length) {
      const dir = stack.pop();
      for (const e of fs.readdirSync(dir, {withFileTypes: true})) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) stack.push(p);
        else if (/^(chrome|chrome\.exe|Google Chrome for Testing)$/.test(e.name)) return p;
      }
    }
  }
  fail('No Chrome, Chromium or Edge found. Install one, set WB_BROWSER to its executable, or run: npx @puppeteer/browsers install chrome@stable');
}

/**
 * Start the project's Vite dev server and open the render harness in a headless browser.
 * Returns {page, url, close()}. Motion Canvas renders in the browser; this is what makes it scriptable.
 */
export async function openHarness(project, {quiet = true, viewport} = {}) {
  process.env.VITE_CJS_IGNORE_WARNING = 'true'; // Motion Canvas' plugins are CommonJS
  const vite = await importFrom(project, 'vite');
  const puppeteer = (await importFrom(project, 'puppeteer-core')).default;
  const cwd = process.cwd();
  process.chdir(project); // Motion Canvas' plugins resolve the project and output paths from cwd
  const server = await vite.createServer({root: project, logLevel: quiet ? 'error' : 'info', server: {port: 9300 + Math.floor(Math.random() * 400), strictPort: false, open: false}, clearScreen: false});
  await server.listen();
  const port = server.httpServer.address().port;
  const browser = await puppeteer.launch({
    executablePath: findBrowser(),
    headless: true,
    args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--force-color-profile=srgb', '--hide-scrollbars', '--mute-audio', '--no-first-run'],
    defaultViewport: viewport ?? {width: 1280, height: 720},
    protocolTimeout: 0,
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message)));
  page.on('console', m => {
    if (m.type() === 'error' && !/404|favicon/.test(m.text())) errors.push(m.text());
  });
  return {
    page,
    errors,
    base: `http://localhost:${port}`,
    async close() {
      await browser.close().catch(() => {});
      await server.close().catch(() => {});
      process.chdir(cwd);
    },
  };
}

/** Load the harness in a mode and wait for it to finish; returns its state object. */
export async function runHarness(h, query, {onProgress, timeoutMs = 0} = {}) {
  const qs = new URLSearchParams(Object.fromEntries(Object.entries(query).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])));
  await h.page.goto(`${h.base}/render.html?${qs}`, {waitUntil: 'domcontentloaded', timeout: 120000});
  const t0 = Date.now();
  let last = -1;
  for (;;) {
    await new Promise(r => setTimeout(r, 250));
    const s = await h.page.evaluate(() => {
      const w = window.__wb;
      return w ? {state: w.state, frame: w.frame, total: w.total, error: w.error, logs: w.logs} : null;
    });
    if (s) {
      if (onProgress && s.frame !== last) onProgress(s);
      last = s.frame;
      if (s.state === 'done' || s.state === 'error') {
        const full = await h.page.evaluate(() => window.__wb);
        if (s.state === 'error') fail(`the scene failed in the browser:\n${full.error}\n${(full.logs ?? []).map(l => `  [${l.level}] ${l.message}`).join('\n')}`);
        return full;
      }
    } else if (Date.now() - t0 > 60000) {
      fail(`the render harness did not start. Browser errors:\n${h.errors.join('\n') || '(none)'}`);
    }
    if (timeoutMs && Date.now() - t0 > timeoutMs) fail('timed out waiting for the browser');
  }
}

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export const tc = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
