#!/usr/bin/env node
// Turn a picture of a hand holding a pen into a hand the whiteboard can draw with.
//
//   node prepare-hand.mjs <image> <project>/assets/hands/<name> [options]
//
//   --tip X,Y        pen tip in the SOURCE image's pixels (default: the leftmost opaque pixel)
//   --pose lift      add this image as the "lift" pose of an existing hand (default pose: draw)
//   --remove-bg      remove a white / light-grey / fake-checkerboard background (auto when the image has no transparency)
//   --fade 200       fade the cut-off arm toward the image edges it touches, in px (0 = off)
//   --max 1100       longest side of the stored image
//   --scale 0.8      size on a 1920×1080 board relative to the stored image
//   --rotation 6     resting rotation in degrees (clockwise)
//   --swing 0.5 --lean 3 --no-shadow --credit "who made the picture / licence"
//
// The picture should show the pen tip pointing left or down-left with the arm leaving to the right
// or lower-right (the classic whiteboard hand). It writes <name>/draw.png (or lift.png), hand.json
// and preview.png: OPEN preview.png — the red cross must sit exactly on the pen tip.
// Check the licence of any picture you did not make yourself; this script does not.
import fs from 'node:fs';
import path from 'node:path';
import {fail, findBinary, parseArgs, probe, readJson, run} from './lib.mjs';

const a = parseArgs(process.argv.slice(2), {removeBg: 'bool', noShadow: 'bool'});
if (a._.length < 2) fail('usage: node prepare-hand.mjs <image> <project>/assets/hands/<name> [--tip X,Y] [--pose draw|lift] [--remove-bg] [--fade 200]');
const src = path.resolve(a._[0]);
const outDir = path.resolve(a._[1]);
if (!fs.existsSync(src)) fail(`not found: ${src}`);
fs.mkdirSync(outDir, {recursive: true});
const ffmpeg = findBinary('ffmpeg');
const pose = a.pose === 'lift' ? 'lift' : 'draw';

const meta = probe(src);
if (!meta.width) fail(`${src} is not an image FFmpeg can read`);
const max = parseInt(a.max ?? '1100', 10);
const k = Math.min(1, max / Math.max(meta.width, meta.height));
const W = Math.round(meta.width * k), H = Math.round(meta.height * k);
const raw = run(ffmpeg, ['-v', 'error', '-i', src, '-frames:v', '1', '-vf', `scale=${W}:${H}:flags=lanczos`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], {encoding: null}).stdout;
if (raw.length !== W * H * 4) fail(`unexpected image data (${raw.length} bytes for ${W}x${H})`);
const px = Buffer.from(raw);
const A = (x, y) => px[(y * W + x) * 4 + 3];

// 1. background: a "transparent" preview from a stock site is often a baked-in checkerboard
let opaque = 0;
for (let i = 3; i < px.length; i += 4) if (px[i] > 250) opaque++;
const noAlpha = opaque > W * H * 0.995;
if (a.removeBg || noAlpha) {
  const light = i => {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    return Math.min(r, g, b) > 186 && Math.max(r, g, b) - Math.min(r, g, b) < 20;
  };
  const seen = new Uint8Array(W * H);
  const stack = [];
  const push = (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const p = y * W + x;
    if (seen[p] || !light(p * 4)) return;
    seen[p] = 1;
    stack.push(p);
  };
  for (let x = 0; x < W; x++) push(x, 0), push(x, H - 1);
  for (let y = 0; y < H; y++) push(0, y), push(W - 1, y);
  while (stack.length) {
    const p = stack.pop(), x = p % W, y = (p / W) | 0;
    push(x + 1, y), push(x - 1, y), push(x, y + 1), push(x, y - 1);
  }
  let removed = 0;
  for (let p = 0; p < W * H; p++) if (seen[p]) (px[p * 4 + 3] = 0), removed++;
  // soften the cut edge by one pixel
  const copy = Buffer.from(px);
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const p = y * W + x;
      if (seen[p]) continue;
      let n = 0;
      if (seen[p - 1]) n++;
      if (seen[p + 1]) n++;
      if (seen[p - W]) n++;
      if (seen[p + W]) n++;
      if (n) px[p * 4 + 3] = Math.round(copy[p * 4 + 3] * (1 - n * 0.22));
    }
  console.log(`[hand] background removed (${Math.round((removed / (W * H)) * 100)}% of the image)${noAlpha && !a.removeBg ? ' — the image had no transparency' : ''}`);
}

// 2. the pen tip
let tip;
if (a.tip) {
  const [tx, ty] = String(a.tip).split(',').map(Number);
  tip = [Math.round(tx * k), Math.round(ty * k)];
} else {
  outer: for (let x = 0; x < W; x++) {
    const ys = [];
    for (let y = 0; y < H; y++) if (A(x, y) > 128) ys.push(y);
    if (ys.length) {
      tip = [x, ys[ys.length >> 1]];
      break outer;
    }
  }
  if (!tip) fail('the image is fully transparent');
}

// 3. fade a cut-off arm into the edges it touches (never the tip's own edge)
const fade = parseInt(a.fade ?? '200', 10);
if (fade > 0) {
  const touches = {right: 0, bottom: 0, top: 0};
  for (let y = 0; y < H; y++) if (A(W - 1, y) > 60) touches.right++;
  for (let x = 0; x < W; x++) {
    if (A(x, H - 1) > 60) touches.bottom++;
    if (A(x, 0) > 60) touches.top++;
  }
  const edges = Object.entries(touches).filter(([, n]) => n > 8).map(([e]) => e);
  if (edges.length) {
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        let f = 1;
        if (edges.includes('right')) f = Math.min(f, (W - 1 - x) / fade);
        if (edges.includes('bottom')) f = Math.min(f, (H - 1 - y) / fade);
        if (edges.includes('top')) f = Math.min(f, y / fade);
        if (f < 1) {
          const s = Math.max(0, f);
          px[(y * W + x) * 4 + 3] = Math.round(px[(y * W + x) * 4 + 3] * s * s * (3 - 2 * s));
        }
      }
    console.log(`[hand] faded the arm into the ${edges.join(' and ')} edge${edges.length > 1 ? 's' : ''}`);
  }
}

const file = `${pose}.png`;
run(ffmpeg, ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-i', '-', '-frames:v', '1', '-update', '1', path.join(outDir, file)], {input: px, encoding: null});

// 4. manifest
const manifestPath = path.join(outDir, 'hand.json');
const existing = readJson(manifestPath, null);
const scale = parseFloat(a.scale ?? existing?.scale ?? '0.8');
const manifest = existing ?? {name: path.basename(outDir), poses: {}, scale, rotation: 0, swing: 0.5, lean: 3, shadow: {color: 'rgba(0,0,0,0.24)', blur: 26, offset: [16, 22]}};
manifest.poses[pose] = {src: file, size: [W, H], tip};
if (a.scale) manifest.scale = scale;
if (a.rotation != null) manifest.rotation = parseFloat(a.rotation);
if (a.swing != null) manifest.swing = parseFloat(a.swing);
if (a.lean != null) manifest.lean = parseFloat(a.lean);
if (a.noShadow) manifest.shadow = false;
if (a.credit) manifest.credit = String(a.credit);
if (!manifest.poses.draw) fail('a hand needs a "draw" pose first (run without --pose lift)');
// how far the picture reaches above the tip once on the board: used to slide the hand fully out of frame
const d = manifest.poses.draw;
manifest.above = Math.round(Math.hypot(d.tip[1], Math.max(d.tip[0], d.size[0] - d.tip[0]) * 0.35) * manifest.scale + 40);
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

// 5. a preview to LOOK at: light paper, red cross on the tip
const prev = path.join(outDir, 'preview.png');
run(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0xFBFAF6:s=${W + 160}x${H + 160}`, '-i', path.join(outDir, file), '-filter_complex',
  `[0][1]overlay=80:80,drawbox=x=${tip[0] + 80 - 30}:y=${tip[1] + 80}:w=60:h=1:color=red:t=fill,drawbox=x=${tip[0] + 80}:y=${tip[1] + 80 - 30}:w=1:h=60:color=red:t=fill`, '-frames:v', '1', '-update', '1', prev]);
console.log(`[hand] ${manifest.name}/${file}: ${W}x${H}, tip (${tip[0]},${tip[1]}), scale ${manifest.scale}`);
console.log(`[hand] LOOK at ${prev}: the red cross must sit on the pen tip. If not, re-run with --tip X,Y (source pixels).`);
