/**
 * Pure geometry helpers. No DOM, no Motion Canvas: everything here runs in Node too.
 * Coordinates are board pixels with the origin at the top-left corner.
 */
export type Pt = [number, number];

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (x: number) => {
  x = clamp01(x);
  return x * x * (3 - 2 * x);
};
/** A hand never moves at one speed, but it never stops mid-stroke either: mostly ease, partly linear. */
export const easeStroke = (x: number) => {
  x = clamp01(x);
  return 0.3 * x + 0.7 * (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
};
export const easeInOut = (x: number) => {
  x = clamp01(x);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
export const easeOut = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
export const easeIn = (x: number) => Math.pow(clamp01(x), 3);

/** Deterministic PRNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function lattice(ix: number, iy: number, seed: number) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (((h ^ (h >>> 16)) >>> 0) / 4294967296) * 2 - 1;
}

/** Smooth 2D value noise in [-1, 1]. A function of position only, so strokes that touch stay touching. */
export function noise2(x: number, y: number, seed = 1) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = smooth(x - ix), fy = smooth(y - iy);
  const a = lattice(ix, iy, seed), b = lattice(ix + 1, iy, seed);
  const c = lattice(ix, iy + 1, seed), d = lattice(ix + 1, iy + 1, seed);
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
}

export const dist = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Cumulative arc length of a polyline: cum[i] is the distance from point 0 to point i. */
export function cumulative(points: Pt[]) {
  const cum = new Array<number>(points.length);
  cum[0] = 0;
  for (let i = 1; i < points.length; i++) cum[i] = cum[i - 1] + dist(points[i - 1], points[i]);
  return cum;
}

/** Point at a distance along a polyline (binary search on the cumulative table). */
export function pointAt(points: Pt[], cum: number[], d: number): Pt {
  const n = points.length;
  if (n === 0) return [0, 0];
  if (d <= 0 || n === 1) return points[0];
  const total = cum[n - 1];
  if (d >= total) return points[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  const seg = cum[hi] - cum[lo] || 1;
  const t = (d - cum[lo]) / seg;
  return [lerp(points[lo][0], points[hi][0], t), lerp(points[lo][1], points[hi][1], t)];
}

/** Subdivide long segments so no piece is longer than `step`. Original vertices are kept exactly. */
export function subdivide(points: Pt[], step: number): Pt[] {
  if (points.length < 2) return points.slice();
  const out: Pt[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const n = Math.max(1, Math.ceil(dist(a, b) / step));
    for (let k = 1; k <= n; k++) out.push([lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)]);
  }
  return out;
}

/** Drop points closer than `min` to the previous kept point (keeps first and last). */
export function simplify(points: Pt[], min: number): Pt[] {
  if (points.length < 3) return points.slice();
  const out: Pt[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    if (dist(out[out.length - 1], points[i]) >= min) out.push(points[i]);
  }
  out.push(points[points.length - 1]);
  return out;
}

/** Chaikin corner cutting that leaves sharp corners (turn > `keepDeg`) and the end points alone. */
export function roundCorners(points: Pt[], iterations = 2, keepDeg = 55): Pt[] {
  let pts = points;
  for (let it = 0; it < iterations; it++) {
    if (pts.length < 3) return pts;
    const out: Pt[] = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1], b = pts[i], c = pts[i + 1];
      const v1x = b[0] - a[0], v1y = b[1] - a[1], v2x = c[0] - b[0], v2y = c[1] - b[1];
      const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
      if (l1 < 1e-6 || l2 < 1e-6) continue;
      const cos = (v1x * v2x + v1y * v2y) / (l1 * l2);
      const turn = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
      if (turn > keepDeg || turn < 2) {
        out.push(b);
      } else {
        out.push([lerp(a[0], b[0], 0.75), lerp(a[1], b[1], 0.75)], [lerp(b[0], c[0], 0.25), lerp(b[1], c[1], 0.25)]);
      }
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function boundsOf(lists: Pt[][], pad = 0): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const pts of lists)
    for (const p of pts) {
      if (p[0] < x0) x0 = p[0];
      if (p[0] > x1) x1 = p[0];
      if (p[1] < y0) y0 = p[1];
      if (p[1] > y1) y1 = p[1];
    }
  if (x0 === Infinity) return {x: 0, y: 0, w: 0, h: 0};
  return {x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad};
}

export function unionBox(a: Box | null, b: Box): Box {
  if (!a) return {...b};
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return {x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y};
}

/**
 * The hand-drawn wobble: every point is pushed by a smooth noise field. Because the push depends on
 * the position only, two strokes that meet at a point still meet after the wobble.
 */
export function wobble(points: Pt[], amount: number, scale: number, seed: number): Pt[] {
  if (amount <= 0) return points;
  return points.map(([x, y]) => {
    const dx = noise2(x / scale, y / scale, seed) + 0.35 * noise2(x / (scale / 3.7), y / (scale / 3.7), seed + 7);
    const dy = noise2(x / scale + 31.7, y / scale + 11.3, seed + 3) + 0.35 * noise2(x / (scale / 3.7) + 5.1, y / (scale / 3.7) + 9.4, seed + 11);
    return [x + dx * amount, y + dy * amount] as Pt;
  });
}

/** Hatching: parallel pen lines that fill a closed polygon (even-odd), drawn as one zigzag pass. */
export function hatch(polygons: Pt[][], angleDeg: number, gap: number): Pt[][] {
  const a = (angleDeg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const rot = (p: Pt): Pt => [p[0] * cos + p[1] * sin, -p[0] * sin + p[1] * cos];
  const unrot = (p: Pt): Pt => [p[0] * cos - p[1] * sin, p[0] * sin + p[1] * cos];
  const polys = polygons.map(poly => poly.map(rot));
  const b = boundsOf(polys);
  const out: Pt[][] = [];
  let flip = false;
  for (let y = b.y + gap / 2; y < b.y + b.h; y += gap) {
    const xs: number[] = [];
    for (const poly of polys) {
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length];
        if (p[1] <= y === q[1] <= y) continue;
        xs.push(p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0]));
      }
    }
    xs.sort((m, n) => m - n);
    const row: Pt[][] = [];
    for (let i = 0; i + 1 < xs.length; i += 2) {
      if (xs[i + 1] - xs[i] < gap * 0.4) continue;
      row.push([unrot([xs[i], y]), unrot([xs[i + 1], y])]);
    }
    if (flip) row.reverse();
    for (const seg of row) out.push(flip ? [seg[1], seg[0]] : seg);
    flip = !flip;
  }
  return out;
}
