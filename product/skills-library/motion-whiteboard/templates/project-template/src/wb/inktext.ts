/**
 * Reveal-mode writing: the text is set by the browser in a real font (so Arabic is shaped, joined and
 * ordered correctly, and any display font works), then uncovered in writing direction while the pen
 * tip rides the actual ink: it is found by scanning the rendered pixels, column by column.
 *
 * This is a reveal, not a stroke-by-stroke trace. Letters are never split, which is what keeps joined
 * scripts correct. For true centre-line handwriting of Latin text use strokefont.ts.
 */
import {Node} from '@motion-canvas/2d';
import {BBox} from '@motion-canvas/core';
import {Box, clamp01} from './geometry';

export interface InkTextOptions {
  text: string;
  /** CSS font family, already loaded (see Whiteboard.prepare) */
  family: string;
  weight?: number | string;
  size: number;
  color: string;
  x: number;
  /** y of the first baseline */
  y: number;
  align?: 'left' | 'center' | 'right';
  dir?: 'ltr' | 'rtl' | 'auto';
  maxWidth?: number;
  lineHeight?: number;
}

interface RevealLine {
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
  w: number;
  h: number;
  /** ink extent per board-px column, in reveal order; null where the column is empty */
  cols: ({top: number; bot: number} | null)[];
  cum: number[];
  weight: number;
  a: number;
  b: number;
  mid: number;
}

const RTL = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/;
export const hasRtl = (s: string) => RTL.test(s);
const RES = 2;

export function fontSpec(o: {family: string; weight?: number | string; size: number}) {
  return `${o.weight ?? 400} ${o.size}px "${o.family}"`;
}

export class InkText extends Node {
  public readonly lines: RevealLine[] = [];
  public readonly box: Box;
  public readonly dir: 'ltr' | 'rtl';
  /** total reveal travel in px, used for timing */
  public readonly length: number;
  private readonly size: number;

  public constructor(
    o: InkTextOptions,
    private readonly progress: () => number,
  ) {
    super({});
    this.size = o.size;
    this.dir = o.dir && o.dir !== 'auto' ? o.dir : hasRtl(o.text) ? 'rtl' : 'ltr';
    const align = o.align ?? (this.dir === 'rtl' ? 'right' : 'left');
    const probe = document.createElement('canvas').getContext('2d')!;
    probe.font = fontSpec(o);
    probe.direction = this.dir;

    // wrap by words; never inside a word, so joined letters stay joined
    const rows: string[] = [];
    for (const para of o.text.split('\n')) {
      if (!o.maxWidth) {
        rows.push(para);
        continue;
      }
      let row = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = row ? row + ' ' + word : word;
        if (row && probe.measureText(next).width > o.maxWidth) {
          rows.push(row);
          row = word;
        } else row = next;
      }
      rows.push(row);
    }

    const lh = (o.lineHeight ?? (this.dir === 'rtl' ? 1.5 : 1.25)) * o.size;
    const pad = Math.ceil(o.size * 0.35);
    let total = 0;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    rows.forEach((row, i) => {
      if (!row.trim()) return;
      const m = probe.measureText(row);
      const ascent = Math.ceil(m.fontBoundingBoxAscent ?? o.size), descent = Math.ceil(m.fontBoundingBoxDescent ?? o.size * 0.3);
      const w = Math.ceil(m.width) + 2 * pad, h = ascent + descent + 2 * pad;
      const canvas = document.createElement('canvas');
      canvas.width = w * RES;
      canvas.height = h * RES;
      const c = canvas.getContext('2d', {willReadFrequently: true})!;
      c.scale(RES, RES);
      c.font = fontSpec(o);
      c.direction = this.dir;
      c.textAlign = 'left';
      c.textBaseline = 'alphabetic';
      c.fillStyle = o.color;
      c.fillText(row, pad, pad + ascent);

      const left = align === 'center' ? o.x - m.width / 2 : align === 'right' ? o.x - m.width : o.x;
      const line: RevealLine = {canvas, x: left - pad, y: o.y + i * lh - ascent - pad, w, h, cols: [], cum: [], weight: 0, a: 0, b: 0, mid: h * 0.55};

      // scan the ink
      const data = c.getImageData(0, 0, canvas.width, canvas.height).data;
      const raw: ({top: number; bot: number} | null)[] = [];
      let inkTop = Infinity, inkBot = -Infinity, inkLeft = Infinity, inkRight = -Infinity;
      for (let col = 0; col < w; col++) {
        let top = -1, bot = -1;
        for (let yy = 0; yy < canvas.height; yy++) {
          let hit = false;
          for (let s = 0; s < RES; s++) if (data[(yy * canvas.width + col * RES + s) * 4 + 3] > 40) hit = true;
          if (hit) {
            if (top < 0) top = yy;
            bot = yy;
          }
        }
        if (top < 0) raw.push(null);
        else {
          raw.push({top: top / RES, bot: bot / RES});
          inkTop = Math.min(inkTop, top / RES);
          inkBot = Math.max(inkBot, bot / RES);
          inkLeft = Math.min(inkLeft, col);
          inkRight = Math.max(inkRight, col);
        }
      }
      if (inkTop === Infinity) return;
      line.mid = (inkTop + inkBot) / 2;
      line.cols = this.dir === 'rtl' ? raw.reverse() : raw;
      let acc = 0;
      for (const col of line.cols) {
        acc += col ? 1 : 0.3;
        line.cum.push(acc);
      }
      line.weight = acc;
      total += acc;
      this.lines.push(line);
      x0 = Math.min(x0, line.x + inkLeft);
      x1 = Math.max(x1, line.x + inkRight);
      y0 = Math.min(y0, line.y + inkTop);
      y1 = Math.max(y1, line.y + inkBot);
    });
    let acc = 0;
    for (const line of this.lines) {
      line.a = acc / (total || 1);
      acc += line.weight;
      line.b = acc / (total || 1);
    }
    this.length = total;
    this.box = x0 === Infinity ? {x: o.x, y: o.y - o.size, w: 0, h: o.size} : {x: x0, y: y0, w: x1 - x0, h: y1 - y0};
  }

  /** Column index (in reveal order) reached at line progress q. */
  private columnAt(line: RevealLine, q: number) {
    const target = q * line.weight;
    let lo = 0, hi = line.cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (line.cum[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  private lineAt(p: number) {
    for (const line of this.lines) if (p <= line.b) return line;
    return this.lines[this.lines.length - 1];
  }

  /** Where the pen tip is at progress p (0..1): on the ink at the reveal edge, zig-zagging over the letters. */
  public tipAt(p: number): {x: number; y: number; lift: number} {
    const line = this.lineAt(clamp01(p));
    if (!line) return {x: this.box.x, y: this.box.y, lift: 0};
    const q = clamp01((p - line.a) / (line.b - line.a || 1));
    const j = Math.min(line.cols.length - 1, this.columnAt(line, q));
    // envelope of the ink around the edge, so the tip does not jitter on single columns
    let top = Infinity, bot = -Infinity;
    const r = Math.max(2, Math.round(this.size * 0.06));
    for (let k = j - r; k <= j + r; k++) {
      const c = line.cols[k];
      if (c) {
        top = Math.min(top, c.top);
        bot = Math.max(bot, c.bot);
      }
    }
    const x = this.dir === 'rtl' ? line.x + line.w - 1 - j : line.x + j;
    if (top === Infinity) return {x, y: line.y + line.mid, lift: 0.6};
    const phase = (j / (this.size * 0.2)) * Math.PI;
    const mid = (top + bot) / 2, amp = ((bot - top) / 2) * 0.82;
    return {x, y: line.y + mid + amp * Math.sin(phase), lift: 0};
  }

  public startPoint() {
    return this.tipAt(0);
  }
  public endPoint() {
    return this.tipAt(1);
  }

  protected override getCacheBBox(): BBox {
    const pad = this.size * 0.4;
    return new BBox(this.box.x - pad, this.box.y - pad, this.box.w + 2 * pad, this.box.h + 2 * pad);
  }

  protected override draw(context: CanvasRenderingContext2D) {
    const p = clamp01(this.progress());
    if (p <= 0) return;
    const feather = Math.max(4, this.size * 0.07);
    const base = context.globalAlpha;
    for (const line of this.lines) {
      const q = clamp01((p - line.a) / (line.b - line.a || 1));
      if (q <= 0) continue;
      if (q >= 1) {
        context.drawImage(line.canvas, line.x, line.y, line.w, line.h);
        continue;
      }
      const j = this.columnAt(line, q) + 1;
      const strips: [number, number, number][] = [[0, j, 1]];
      for (let k = 0; k < 3; k++) strips.push([j + (k * feather) / 3, j + ((k + 1) * feather) / 3, 0.7 - k * 0.25]);
      for (const [a, b, alpha] of strips) {
        const from = Math.max(0, Math.min(line.w, a)), to = Math.max(0, Math.min(line.w, b));
        if (to <= from) continue;
        const sx = this.dir === 'rtl' ? line.w - to : from, sw = to - from;
        context.globalAlpha = base * alpha;
        context.drawImage(line.canvas, sx * RES, 0, sw * RES, line.h * RES, line.x + sx, line.y, sw, line.h);
      }
      context.globalAlpha = base;
    }
  }
}
