/**
 * Sketch files: an SVG drawing written as centre-line strokes, turned into pen strokes on the board.
 *
 * The format (see references/hand-drawn-animation.md):
 *   <svg viewBox="0 0 600 400" fill="none" stroke="var(--text)" stroke-width="6">
 *     <g data-part="desk"> <path d="..."/> <rect .../> </g>
 *     <path data-wash fill="var(--accent-1)" fill-opacity="0.3" stroke="none" d="..."/>
 *   </svg>
 * Shapes are drawn in file order. Attributes understood on a shape or any ancestor group:
 *   data-part="name"   a piece that can start on its own cue
 *   data-wash          colour with no pen: it soaks in, no outline is traced
 *   data-hatch="45 12" fill by pen hatching (angle in degrees, gap in sketch units) instead of flat colour
 *   data-hatch="45 12 cross"  cross-hatching: a second pass at right angles (or give the second angle: "45 12 -20")
 *   data-scribble="30 14 18"  scribble / marker colouring: one back-and-forth pen line fills the shape
 *                      (angle, gap, line width in sketch units; width defaults to 1.3 × gap, so the strokes overlap)
 *   data-guide         a light pencil construction line: drawn first, quickly, then it fades once the drawing is done
 *   data-speed="1.6"   draw this faster (>1) or slower (<1) than the board speed
 *   data-pause="0.3"   wait this many seconds before the shape
 *   data-nohand        draw with the hand out of the way (far background texture, for example)
 */
import {Box, Pt, boundsOf, cumulative, hatch, simplify, subdivide, wobble} from './geometry';
import {IDENTITY, Mat, apply, flattenPath, matScale, mul, parseTransform, shapeToPath} from './svgpath';

export type Palette = Record<string, string>;

export interface SketchShape {
  part: string;
  subpaths: {points: Pt[]; closed: boolean}[];
  stroke: string | null;
  width: number;
  cap: CanvasLineCap;
  join: CanvasLineJoin;
  dash: number[] | null;
  fill: string | null;
  wash: boolean;
  hatch: {angle: number; gap: number; cross: number | null} | null;
  scribble: {angle: number; gap: number; width: number} | null;
  guide: boolean;
  speed: number;
  pause: number;
  noHand: boolean;
}

export interface Sketch {
  viewBox: Box;
  parts: string[];
  shapes: SketchShape[];
}

/** One pen stroke on the board, ready to be revealed along its length. */
export interface Ink {
  points: Pt[];
  cum: number[];
  length: number;
  color: string;
  width: number;
  cap: CanvasLineCap;
  join: CanvasLineJoin;
  dash: number[] | null;
}

export interface PlacedShape {
  part: string;
  inks: Ink[];
  /** closed outlines to fill once the outline is drawn (or to soak in, for a wash) */
  fill: {polygons: Pt[][]; color: string} | null;
  wash: boolean;
  speed: number;
  pause: number;
  noHand: boolean;
  /** pencil construction lines: they fade out once the whole drawing is finished */
  guide?: boolean;
}

const DRAWABLE = new Set(['path', 'line', 'polyline', 'polygon', 'rect', 'circle', 'ellipse']);
const SKIPPED = new Set(['defs', 'style', 'script', 'metadata', 'title', 'desc', 'clipPath', 'mask', 'pattern', 'symbol', 'text', 'image', 'use', 'filter', 'linearGradient', 'radialGradient']);

let scratch: CanvasRenderingContext2D | null = null;
/** Any CSS colour -> [r, g, b, a] using the browser's own parser. */
export function parseColor(color: string): [number, number, number, number] {
  if (!scratch) scratch = document.createElement('canvas').getContext('2d', {willReadFrequently: true})!;
  scratch.clearRect(0, 0, 1, 1);
  scratch.fillStyle = '#000';
  scratch.fillStyle = color;
  const v = scratch.fillStyle as string;
  if (v.startsWith('#')) return [parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16), 1];
  const m = v.match(/[\d.]+/g)!.map(Number);
  return [m[0], m[1], m[2], m[3] ?? 1];
}
export function withAlpha(color: string, alpha: number) {
  const [r, g, b, a] = parseColor(color);
  return `rgba(${r},${g},${b},${+(a * alpha).toFixed(4)})`;
}

/** `var(--accent-1, #333)` -> palette colour or the fallback; `currentColor` -> ink. */
export function resolveColor(value: string | null | undefined, palette: Palette): string | null {
  if (value == null) return null;
  let v = value.trim();
  if (!v || v === 'none' || v === 'transparent') return null;
  const m = v.match(/^var\(\s*--([\w-]+)\s*(?:,\s*(.+))?\)$/);
  if (m) {
    const hit = palette[m[1]];
    if (hit) return hit;
    return m[2] ? resolveColor(m[2], palette) : palette.text ?? '#141414';
  }
  if (v.toLowerCase() === 'currentcolor') return palette.text ?? '#141414';
  return v;
}

interface Ctx {
  m: Mat;
  part: string;
  style: Record<string, string>;
  opacity: number;
  wash: boolean;
  hatch: string | null;
  scribble: string | null;
  guide: boolean;
  speed: number;
  noHand: boolean;
  pause: number;
}

const INHERITED = ['stroke', 'stroke-width', 'fill', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'fill-opacity', 'stroke-opacity'];

function ownStyle(el: Element): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of [...INHERITED, 'opacity']) {
    const v = el.getAttribute(k);
    if (v != null) out[k] = v;
  }
  const css = el.getAttribute('style');
  if (css) {
    for (const decl of css.split(';')) {
      const i = decl.indexOf(':');
      if (i > 0) out[decl.slice(0, i).trim()] = decl.slice(i + 1).trim();
    }
  }
  return out;
}

const cache = new Map<string, Sketch>();

/** Parse a sketch SVG (text) into shapes in viewBox units. Colours stay symbolic until placement. */
export function parseSketch(svgText: string): Sketch {
  const hit = cache.get(svgText);
  if (hit) return hit;
  // `data-wash` with no value is fine in HTML but not in XML: give bare data attributes an empty value
  const xml = svgText.replace(/(\sdata-[\w-]+)(?=[\s/>])/g, '$1=""');
  const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.nodeName !== 'svg' || doc.querySelector('parsererror')) {
    throw new Error('whiteboard: this sketch is not valid SVG: ' + (doc.querySelector('parsererror')?.textContent ?? '').slice(0, 200));
  }
  const vb = (root.getAttribute('viewBox') ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
  const viewBox: Box = vb.length === 4 ? {x: vb[0], y: vb[1], w: vb[2], h: vb[3]} : {x: 0, y: 0, w: parseFloat(root.getAttribute('width') ?? '100'), h: parseFloat(root.getAttribute('height') ?? '100')};
  const shapes: SketchShape[] = [];
  const parts: string[] = [];

  const walk = (el: Element, ctx: Ctx) => {
    const tag = el.localName;
    if (SKIPPED.has(tag)) return;
    const own = ownStyle(el);
    const style = {...ctx.style};
    for (const k of INHERITED) if (own[k] != null) style[k] = own[k];
    const next: Ctx = {
      m: el === root ? ctx.m : mul(ctx.m, parseTransform(el.getAttribute('transform'))),
      part: el.getAttribute('data-part') ?? ctx.part,
      style,
      opacity: ctx.opacity * (own.opacity != null ? parseFloat(own.opacity) : 1),
      wash: ctx.wash || el.hasAttribute('data-wash'),
      hatch: el.getAttribute('data-hatch') ?? ctx.hatch,
      scribble: el.getAttribute('data-scribble') ?? ctx.scribble,
      guide: ctx.guide || el.hasAttribute('data-guide'),
      speed: ctx.speed * (el.hasAttribute('data-speed') ? parseFloat(el.getAttribute('data-speed')!) || 1 : 1),
      noHand: ctx.noHand || el.hasAttribute('data-nohand'),
      pause: (el.hasAttribute('data-pause') ? parseFloat(el.getAttribute('data-pause')!) || 0 : 0) + (DRAWABLE.has(tag) ? 0 : ctx.pause),
    };
    if (DRAWABLE.has(tag)) {
      const d = shapeToPath(tag, n => el.getAttribute(n));
      if (!d) return;
      const scale = matScale(next.m) || 1;
      const subs = flattenPath(d, Math.max(0.4, 1.5 / scale)).map(s => ({points: s.points.map(p => apply(next.m, p)), closed: s.closed}));
      if (!subs.length) return;
      const strokeDeclared = style.stroke != null, fillDeclared = style.fill != null;
      const fillOpacity = (style['fill-opacity'] != null ? parseFloat(style['fill-opacity']) : 1) * next.opacity;
      const strokeOpacity = (style['stroke-opacity'] != null ? parseFloat(style['stroke-opacity']) : 1) * next.opacity;
      const hatchV = next.hatch ? next.hatch.split(/[\s,]+/) : null;
      const scribV = next.scribble != null ? next.scribble.split(/[\s,]+/).filter(Boolean).map(Number) : null;
      if (!parts.includes(next.part)) parts.push(next.part);
      shapes.push({
        part: next.part,
        subpaths: subs,
        // `@a` carries the opacity until the colour is resolved against a palette
        stroke: strokeDeclared ? `${style.stroke}@${strokeOpacity}` : fillDeclared ? null : `var(--text)@${strokeOpacity}`,
        width: (style['stroke-width'] != null ? parseFloat(style['stroke-width']) : NaN) * scale,
        cap: (style['stroke-linecap'] as CanvasLineCap) ?? 'round',
        join: (style['stroke-linejoin'] as CanvasLineJoin) ?? 'round',
        dash: style['stroke-dasharray'] && style['stroke-dasharray'] !== 'none' ? style['stroke-dasharray'].split(/[\s,]+/).map(v => parseFloat(v) * scale) : null,
        fill: fillDeclared ? `${style.fill}@${fillOpacity}` : null,
        wash: next.wash,
        hatch: hatchV
          ? {
              angle: Number(hatchV[0]) || 45,
              gap: (Number(hatchV[1]) || 10) * scale,
              cross: hatchV[2] == null ? null : hatchV[2] === 'cross' ? (Number(hatchV[0]) || 45) + 90 : Number(hatchV[2]),
            }
          : null,
        scribble: scribV ? {angle: scribV[0] || 30, gap: (scribV[1] || 12) * scale, width: (scribV[2] || (scribV[1] || 12) * 1.3) * scale} : null,
        guide: next.guide,
        speed: next.speed,
        pause: ctx.pause + next.pause,
        noHand: next.noHand,
      });
      ctx.pause = 0; // a group's pause applies to its first shape only
      return;
    }
    for (const child of Array.from(el.children)) walk(child, next);
    ctx.pause = 0;
  };
  walk(root, {m: IDENTITY, part: 'main', style: {}, opacity: 1, wash: false, hatch: null, scribble: null, guide: false, speed: 1, noHand: false, pause: 0});
  const sketch = {viewBox, parts, shapes};
  cache.set(svgText, sketch);
  return sketch;
}

function color(tagged: string | null, palette: Palette): string | null {
  if (!tagged) return null;
  const i = tagged.lastIndexOf('@');
  const c = resolveColor(tagged.slice(0, i), palette);
  if (!c) return null;
  const a = parseFloat(tagged.slice(i + 1));
  return a >= 0.999 ? c : withAlpha(c, a);
}

export interface Placement {
  /** top-left corner on the board */
  x: number;
  y: number;
  /** width on the board; the height follows the viewBox */
  width: number;
  palette: Palette;
  /** stroke width used when the sketch does not set one (board px) */
  lineWidth: number;
  /** multiplies every stroke width of the sketch */
  weight?: number;
  /** override the ink colour of strokes that use var(--text) / no stroke attribute */
  ink?: string;
  wobble: number;
  wobbleScale: number;
  seed: number;
  /** sample spacing in board px */
  step?: number;
}

export function makeInk(points: Pt[], style: Omit<Ink, 'points' | 'cum' | 'length'>): Ink {
  const cum = cumulative(points);
  return {points, cum, length: cum[cum.length - 1] ?? 0, ...style};
}

/** Prepare a polyline for the board: even spacing, wobble, no duplicate points. */
export function finish(points: Pt[], p: {wobble: number; wobbleScale: number; seed: number; step?: number}): Pt[] {
  const step = p.step ?? 5;
  let pts = subdivide(points, step * 2.2);
  pts = wobble(pts, p.wobble, p.wobbleScale, p.seed);
  return simplify(pts, 0.6);
}

/** Put a parsed sketch on the board: scale, resolve colours, add the hand wobble, build hatching. */
export function placeSketch(sketch: Sketch, p: Placement): PlacedShape[] {
  const s = p.width / sketch.viewBox.w;
  const palette = p.ink ? {...p.palette, text: resolveColor(p.ink, p.palette) ?? p.ink} : p.palette;
  const map = (pt: Pt): Pt => [p.x + (pt[0] - sketch.viewBox.x) * s, p.y + (pt[1] - sketch.viewBox.y) * s];
  const out: PlacedShape[] = [];
  for (const shape of sketch.shapes) {
    const width = (Number.isFinite(shape.width) ? shape.width * s : p.lineWidth) * (p.weight ?? 1);
    const subs = shape.subpaths.map(sub => ({closed: sub.closed, points: finish(sub.points.map(map), p)}));
    const stroke = color(shape.stroke, palette);
    const fill = color(shape.fill, palette);
    const style = {color: stroke ?? '#000', width, cap: shape.cap, join: shape.join, dash: shape.dash ? shape.dash.map(v => v * s) : null};
    const inks: Ink[] = [];
    if (stroke && !shape.wash) for (const sub of subs) inks.push(makeInk(sub.points, style));
    const base = {part: shape.part, wash: shape.wash, speed: shape.speed, pause: shape.pause, noHand: shape.noHand};
    const polygons = subs.map(sub => sub.points);
    const round = {cap: 'round' as CanvasLineCap, join: 'round' as CanvasLineJoin, dash: null};
    if (shape.guide) {
      // construction lines: thin pencil, drawn quickly, gone once the drawing is finished
      const pencil = withAlpha(resolveColor('var(--muted)', palette) ?? '#999', 0.75);
      const g = subs.map(sub => makeInk(sub.points, {...round, color: pencil, width: Math.max(1.2, width * 0.4)}));
      if (g.length) out.push({...base, inks: g, fill: null, speed: shape.speed * 2, guide: true});
    } else if (fill && shape.scribble && !shape.wash) {
      // scribble / marker colouring: the outline (if any), then one back-and-forth line that fills the shape
      if (inks.length) out.push({...base, inks, fill: null});
      const lines = hatch(polygons, shape.scribble.angle, Math.max(3, shape.scribble.gap * s));
      const runs = joinZigzag(lines, shape.scribble.gap * s * 2.6);
      const w = Math.max(2, shape.scribble.width * s);
      const marks = runs.map(run => makeInk(finish(run, {...p, wobble: p.wobble * 1.4, step: 4}), {...round, color: fill, width: w}));
      if (marks.length) out.push({...base, inks: marks, fill: null, speed: shape.speed * 2.5, pause: inks.length ? 0 : shape.pause});
    } else if (fill && shape.hatch && !shape.wash) {
      // hatching is quick shading: the outline first, then the lines at three times the speed
      if (inks.length) out.push({...base, inks, fill: null});
      const passes = [shape.hatch.angle, ...(shape.hatch.cross != null ? [shape.hatch.cross] : [])];
      passes.forEach((angle, i) => {
        const lines = hatch(polygons, angle, Math.max(3, shape.hatch!.gap * s));
        const shade = lines.map(line => makeInk(finish(line, {...p, wobble: p.wobble * 0.6}), {...round, color: fill, width: Math.max(1.5, width * (i ? 0.45 : 0.55))}));
        if (shade.length) out.push({...base, inks: shade, fill: null, speed: shape.speed * 3, pause: inks.length || i ? 0 : shape.pause});
      });
    } else {
      out.push({...base, inks, fill: fill ? {polygons, color: fill} : null});
    }
  }
  return out;
}

/** Join hatch lines (already in back-and-forth order) into continuous zigzags while the ends are close. */
export function joinZigzag(lines: Pt[][], reach: number): Pt[][] {
  const runs: Pt[][] = [];
  let cur: Pt[] | null = null;
  for (const line of lines) {
    const last = cur?.[cur.length - 1];
    if (cur && last && Math.hypot(line[0][0] - last[0], line[0][1] - last[1]) <= reach) cur.push(...line);
    else {
      cur = [...line];
      runs.push(cur);
    }
  }
  return runs;
}

export function sketchBounds(placed: PlacedShape[]): Box {
  const lists: Pt[][] = [];
  for (const sh of placed) {
    for (const ink of sh.inks) lists.push(ink.points);
    if (sh.fill) lists.push(...sh.fill.polygons);
  }
  return boundsOf(lists);
}
