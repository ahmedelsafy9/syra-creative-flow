/**
 * Real handwriting: text set in a single-line ("stroke") font, so the pen traces every letter along
 * its centre line. Works for Latin text, digits, punctuation and simple equations (x^2, a_1, Greek).
 * It does NOT cover Arabic or other joined scripts: use the reveal mode for those (inktext.ts).
 */
import {Box, Pt, boundsOf, rng, roundCorners} from './geometry';

export interface StrokeFont {
  name: string;
  em: number;
  ascent: number;
  descent: number;
  glyphs: Record<string, {a: number; s: number[][]}>;
}

const fontModules = import.meta.glob('./fonts/*.json', {eager: true, import: 'default'}) as Record<string, StrokeFont>;
export const strokeFonts: Record<string, StrokeFont> = {};
for (const font of Object.values(fontModules)) strokeFonts[font.name] = font;

// Greek letters live in the Hershey "greek" face on their Latin keys.
const GREEK: Record<string, string> = {
  α: 'a', β: 'b', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'h', θ: 'q', ι: 'i', κ: 'k', λ: 'l', μ: 'm', ν: 'n', ξ: 'x', ο: 'o', π: 'p', ρ: 'r', σ: 's', τ: 't', υ: 'u', φ: 'f', χ: 'c', ψ: 'y', ω: 'w',
  Α: 'A', Β: 'B', Γ: 'G', Δ: 'D', Ε: 'E', Ζ: 'Z', Η: 'H', Θ: 'Q', Ι: 'I', Κ: 'K', Λ: 'L', Μ: 'M', Ν: 'N', Ξ: 'X', Ο: 'O', Π: 'P', Ρ: 'R', Σ: 'S', Τ: 'T', Υ: 'U', Φ: 'F', Χ: 'C', Ψ: 'Y', Ω: 'W',
};
const ALIASES: Record<string, string> = {'−': '-', '–': '-', '—': '-', '’': "'", '‘': "'", '“': '"', '”': '"', '…': '...', '•': '·', ' ': ' '};

export interface StrokeTextOptions {
  font?: string;
  /** cap height on the board is roughly 0.7 × size, like a CSS font-size */
  size: number;
  x: number;
  /** y of the first baseline */
  y: number;
  align?: 'left' | 'center' | 'right';
  /** wrap at this width (board px) */
  maxWidth?: number;
  lineHeight?: number;
  /** extra space between letters, in em */
  tracking?: number;
  /** 0 = mechanical, 1 = natural: tiny per-letter drift in baseline, size and slant */
  jitter?: number;
  /** shear for an italic lean, e.g. 0.12 */
  slant?: number;
  seed?: number;
}

export interface StrokeTextLayout {
  strokes: Pt[][];
  /** index of the first stroke of each word, so a word can start on its own cue */
  wordStarts: number[];
  box: Box;
  missing: string[];
  lines: number;
}

interface Run {
  ch: string;
  scale: number;
  dy: number;
}

/** `x^2`, `x^{10}`, `a_i`, `a_{ij}`; a backslash escapes: `\^`. */
function parseRuns(text: string): Run[] {
  const runs: Run[] = [];
  let i = 0;
  const push = (s: string, scale: number, dy: number) => {
    for (const ch of s) runs.push({ch, scale, dy});
  };
  while (i < text.length) {
    const c = text[i];
    if (c === '\\' && i + 1 < text.length) {
      push(text[i + 1], 1, 0);
      i += 2;
    } else if ((c === '^' || c === '_') && i + 1 < text.length) {
      let body: string;
      if (text[i + 1] === '{') {
        const end = text.indexOf('}', i + 2);
        body = text.slice(i + 2, end < 0 ? text.length : end);
        i = end < 0 ? text.length : end + 1;
      } else {
        body = text[i + 1];
        i += 2;
      }
      push(body, 0.62, c === '^' ? -0.42 : 0.2);
    } else {
      push(ALIASES[c] ?? c, 1, 0);
      i++;
    }
  }
  return runs;
}

/** Can this text be written with the stroke font? (Arabic, CJK, emoji… cannot.) */
export function strokeFontCovers(text: string, fontName = 'hand') {
  const font = strokeFonts[fontName] ?? strokeFonts.hand;
  const greek = strokeFonts.greek;
  for (const {ch} of parseRuns(text.replace(/\n/g, ' '))) {
    if (ch === ' ') continue;
    if (!font.glyphs[ch] && !(GREEK[ch] && greek?.glyphs[GREEK[ch]])) return false;
  }
  return true;
}

export function layoutStrokeText(text: string, o: StrokeTextOptions): StrokeTextLayout {
  const font = strokeFonts[o.font ?? 'hand'];
  if (!font) throw new Error(`whiteboard: no stroke font "${o.font}". Available: ${Object.keys(strokeFonts).join(', ')}`);
  const greek = strokeFonts.greek;
  const k = o.size / font.em;
  const jitter = o.jitter ?? 0.6;
  const rand = rng(o.seed ?? 7);
  const tracking = (o.tracking ?? 0) * o.size;
  const missing: string[] = [];

  type Glyph = {strokes: Pt[][]; adv: number; space: boolean};
  const glyphFor = (r: Run): Glyph => {
    if (r.ch === ' ') return {strokes: [], adv: (font.glyphs[' ']?.a ?? font.em * 0.3) * k, space: true};
    let g = font.glyphs[r.ch], gk = k * r.scale;
    if (!g && GREEK[r.ch] && greek?.glyphs[GREEK[r.ch]]) {
      g = greek.glyphs[GREEK[r.ch]];
      gk = (o.size / greek.em) * r.scale * 0.92;
    }
    if (!g) {
      if (!missing.includes(r.ch)) missing.push(r.ch);
      return {strokes: [], adv: font.em * 0.4 * k, space: false};
    }
    const rot = (rand() - 0.5) * 0.05 * jitter, lift = (rand() - 0.5) * 0.045 * o.size * jitter, grow = 1 + (rand() - 0.5) * 0.07 * jitter;
    const cos = Math.cos(rot), sin = Math.sin(rot), sl = o.slant ?? 0;
    const strokes = g.s.map(flat => {
      const pts: Pt[] = [];
      for (let i = 0; i + 1 < flat.length; i += 2) {
        let x = flat[i] * gk * grow, y = flat[i + 1] * gk * grow;
        x -= y * sl;
        pts.push([x * cos - y * sin, x * sin + y * cos + lift + r.dy * o.size]);
      }
      return roundCorners(pts, 2);
    });
    return {strokes, adv: g.a * gk * grow, space: false};
  };

  // words -> lines
  const lines: {glyphs: {g: Glyph; x: number}[]; width: number; wordStarts: number[]}[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/( +)/).filter(w => w.length);
    let line = {glyphs: [] as {g: Glyph; x: number}[], width: 0, wordStarts: [] as number[]};
    lines.push(line);
    for (const word of words) {
      const glyphs = parseRuns(word).map(glyphFor);
      const w = glyphs.reduce((n, g) => n + g.adv + tracking, 0);
      const isSpace = /^ +$/.test(word);
      if (o.maxWidth && !isSpace && line.width + w > o.maxWidth && line.glyphs.some(e => !e.g.space)) {
        while (line.glyphs.length && line.glyphs[line.glyphs.length - 1].g.space) line.width -= line.glyphs.pop()!.g.adv + tracking;
        line = {glyphs: [], width: 0, wordStarts: []};
        lines.push(line);
      }
      if (isSpace && !line.glyphs.length) continue;
      if (!isSpace) line.wordStarts.push(line.glyphs.length);
      for (const g of glyphs) {
        line.glyphs.push({g, x: line.width});
        line.width += g.adv + tracking;
      }
    }
  }

  const lh = (o.lineHeight ?? 1.25) * o.size;
  const strokes: Pt[][] = [];
  const wordStarts: number[] = [];
  lines.forEach((line, li) => {
    const x0 = o.align === 'center' ? o.x - line.width / 2 : o.align === 'right' ? o.x - line.width : o.x;
    const y0 = o.y + li * lh;
    line.glyphs.forEach((e, gi) => {
      if (line.wordStarts.includes(gi)) wordStarts.push(strokes.length);
      for (const s of e.g.strokes) strokes.push(s.map(p => [p[0] + x0 + e.x, p[1] + y0] as Pt));
    });
  });
  const box = strokes.length ? boundsOf(strokes) : {x: o.x, y: o.y - o.size * 0.7, w: 0, h: o.size};
  return {strokes, wordStarts, box, missing, lines: lines.length};
}
