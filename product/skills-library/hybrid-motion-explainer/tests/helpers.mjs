// Shared test helpers. Engine modules are TypeScript: they are bundled with the esbuild that every
// project already has (it comes with Vite), so the tests need a project: WB_TEST_PROJECT=<dir>.
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';
import zlib from 'node:zlib';

export const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const WB = path.join(SKILL, 'templates', 'project-template', 'src', 'wb');
export const PROJECT = process.env.WB_TEST_PROJECT ? path.resolve(process.env.WB_TEST_PROJECT) : null;

/** Bundle one engine module (and what it imports) and import it. */
export async function loadTs(file) {
  if (!PROJECT) throw new Error('set WB_TEST_PROJECT to a project folder (it provides esbuild)');
  const require = createRequire(path.join(PROJECT, 'package.json'));
  const esbuild = require('esbuild');
  const r = await esbuild.build({entryPoints: [file], bundle: true, format: 'esm', platform: 'neutral', write: false, logLevel: 'silent', external: ['@motion-canvas/*']});
  const out = path.join(PROJECT, 'output', '.test-' + path.basename(file, '.ts') + '.mjs');
  fs.mkdirSync(path.dirname(out), {recursive: true});
  fs.writeFileSync(out, r.outputFiles[0].text);
  return import(pathToFileURL(out).href + '?t=' + Date.now());
}

/** Minimal PNG reader: 8-bit RGBA or RGB, not interlaced (enough for the hand pictures). */
export function readPng(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let off = 8, width = 0, height = 0, depth = 0, type = 0, interlace = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), kind = buf.toString('ascii', off + 4, off + 8), data = buf.subarray(off + 8, off + 8 + len);
    if (kind === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      depth = data[8];
      type = data[9];
      interlace = data[12];
    }
    if (kind === 'IDAT') idat.push(data);
    if (kind === 'IEND') break;
    off += 12 + len;
  }
  if (depth !== 8 || interlace || (type !== 6 && type !== 2)) throw new Error(`unsupported PNG (depth ${depth}, type ${type}, interlace ${interlace})`);
  const bpp = type === 6 ? 4 : 3, stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const px = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[y * stride + x - bpp] : 0, b = y ? px[(y - 1) * stride + x] : 0, c = x >= bpp && y ? px[(y - 1) * stride + x - bpp] : 0;
      let v = src[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[y * stride + x] = v & 255;
    }
  }
  return {width, height, bpp, alpha: (x, y) => (bpp === 4 ? px[(y * width + x) * 4 + 3] : 255), rgb: (x, y) => [0, 1, 2].map(c => px[(y * width + x) * bpp + c])};
}
