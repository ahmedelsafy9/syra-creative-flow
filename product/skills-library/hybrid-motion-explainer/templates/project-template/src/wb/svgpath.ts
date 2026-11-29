/**
 * SVG path data and basic shapes -> polylines. Pure maths (no DOM geometry API), so the result is
 * identical in every browser and in Node.
 */
import type {Pt} from './geometry';

export type Mat = [number, number, number, number, number, number]; // a b c d e f
export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];

export function mul(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}
export const apply = (m: Mat, p: Pt): Pt => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
/** Average scale of a matrix (for stroke widths). */
export const matScale = (m: Mat) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

export function parseTransform(s: string | null | undefined): Mat {
  let m: Mat = IDENTITY;
  if (!s) return m;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  let t: RegExpExecArray | null;
  while ((t = re.exec(s))) {
    const v = t[2].split(/[\s,]+/).filter(Boolean).map(Number);
    let n: Mat = IDENTITY;
    switch (t[1]) {
      case 'matrix':
        n = [v[0], v[1], v[2], v[3], v[4], v[5]];
        break;
      case 'translate':
        n = [1, 0, 0, 1, v[0] || 0, v[1] || 0];
        break;
      case 'scale':
        n = [v[0], 0, 0, v[1] ?? v[0], 0, 0];
        break;
      case 'rotate': {
        const a = (v[0] * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
        const cx = v[1] || 0, cy = v[2] || 0;
        n = mul(mul([1, 0, 0, 1, cx, cy], [c, sn, -sn, c, 0, 0]), [1, 0, 0, 1, -cx, -cy]);
        break;
      }
      case 'skewX':
        n = [1, 0, Math.tan((v[0] * Math.PI) / 180), 1, 0, 0];
        break;
      case 'skewY':
        n = [1, Math.tan((v[0] * Math.PI) / 180), 0, 1, 0, 0];
        break;
    }
    m = mul(m, n);
  }
  return m;
}

const ARGS: Record<string, number> = {m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0};

function tokenize(d: string): {cmd: string; args: number[]}[] {
  const out: {cmd: string; args: number[]}[] = [];
  const re = /([MmLlHhVvCcSsQqTtAaZz])|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
  let cur: {cmd: string; args: number[]} | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(d))) {
    if (m[1]) {
      cur = {cmd: m[1], args: []};
      out.push(cur);
    } else if (cur) cur.args.push(parseFloat(m[2]));
  }
  return out;
}

function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, seg: number, out: Pt[]) {
  const est = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) + Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) + Math.hypot(p3[0] - p2[0], p3[1] - p2[1]);
  const n = Math.max(2, Math.min(400, Math.ceil(est / seg)));
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
}

function arc(p0: Pt, rx: number, ry: number, rotDeg: number, large: number, sweep: number, p1: Pt, seg: number, out: Pt[]) {
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (rx === 0 || ry === 0 || (p0[0] === p1[0] && p0[1] === p1[1])) {
    out.push(p1);
    return;
  }
  const phi = (rotDeg * Math.PI) / 180, c = Math.cos(phi), s = Math.sin(phi);
  const dx = (p0[0] - p1[0]) / 2, dy = (p0[1] - p1[1]) / 2;
  const x1 = c * dx + s * dy, y1 = -s * dx + c * dy;
  const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lam > 1) {
    rx *= Math.sqrt(lam);
    ry *= Math.sqrt(lam);
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  let k = Math.sqrt(Math.max(0, num / den));
  if (!!large === !!sweep) k = -k;
  const cxp = (k * rx * y1) / ry, cyp = (-k * ry * x1) / rx;
  const cx = c * cxp - s * cyp + (p0[0] + p1[0]) / 2, cy = s * cxp + c * cyp + (p0[1] + p1[1]) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const th1 = ang(1, 0, (x1 - cxp) / rx, (y1 - cyp) / ry);
  let dth = ang((x1 - cxp) / rx, (y1 - cyp) / ry, (-x1 - cxp) / rx, (-y1 - cyp) / ry);
  if (!sweep && dth > 0) dth -= 2 * Math.PI;
  if (sweep && dth < 0) dth += 2 * Math.PI;
  const n = Math.max(2, Math.min(400, Math.ceil((Math.abs(dth) * Math.max(rx, ry)) / seg)));
  for (let i = 1; i <= n; i++) {
    const th = th1 + (dth * i) / n;
    const x = rx * Math.cos(th), y = ry * Math.sin(th);
    out.push([c * x - s * y + cx, s * x + c * y + cy]);
  }
  out[out.length - 1] = p1;
}

/**
 * Flatten path data into one polyline per subpath. `seg` is the longest chord allowed on curves, in
 * path units. Every command end point is kept exactly, so corners stay sharp.
 */
export function flattenPath(d: string, seg = 2): {points: Pt[]; closed: boolean}[] {
  const subs: {points: Pt[]; closed: boolean}[] = [];
  let cur: Pt = [0, 0], start: Pt = [0, 0];
  let pts: Pt[] | null = null;
  let lastC: Pt | null = null, lastQ: Pt | null = null;
  const begin = (p: Pt) => {
    pts = [p];
    subs.push({points: pts, closed: false});
    start = p;
  };
  for (const {cmd, args} of tokenize(d)) {
    const lower = cmd.toLowerCase(), rel = cmd === lower && lower !== 'z';
    const per = ARGS[lower];
    if (lower === 'z') {
      if (pts && subs.length) {
        const sub = subs[subs.length - 1];
        if (Math.hypot(cur[0] - start[0], cur[1] - start[1]) > 1e-6) sub.points.push(start);
        sub.closed = true;
      }
      cur = start;
      pts = null;
      lastC = lastQ = null;
      continue;
    }
    for (let i = 0; i + per <= args.length || (per === 0 && i === 0); i += per) {
      const a = args.slice(i, i + per);
      const ox = rel ? cur[0] : 0, oy = rel ? cur[1] : 0;
      let kind = lower;
      if (lower === 'm' && i > 0) kind = 'l';
      if (kind === 'm') {
        cur = [a[0] + ox, a[1] + oy];
        begin(cur);
        lastC = lastQ = null;
        continue;
      }
      if (!pts) begin(cur);
      const p = pts!;
      if (kind === 'l') {
        cur = [a[0] + ox, a[1] + oy];
        p.push(cur);
        lastC = lastQ = null;
      } else if (kind === 'h') {
        cur = [a[0] + ox, cur[1]];
        p.push(cur);
        lastC = lastQ = null;
      } else if (kind === 'v') {
        cur = [cur[0], a[0] + oy];
        p.push(cur);
        lastC = lastQ = null;
      } else if (kind === 'c' || kind === 's') {
        let c1: Pt, c2: Pt, e: Pt;
        if (kind === 'c') {
          c1 = [a[0] + ox, a[1] + oy];
          c2 = [a[2] + ox, a[3] + oy];
          e = [a[4] + ox, a[5] + oy];
        } else {
          c1 = lastC ? [2 * cur[0] - lastC[0], 2 * cur[1] - lastC[1]] : cur;
          c2 = [a[0] + ox, a[1] + oy];
          e = [a[2] + ox, a[3] + oy];
        }
        cubic(cur, c1, c2, e, seg, p);
        lastC = c2;
        lastQ = null;
        cur = e;
      } else if (kind === 'q' || kind === 't') {
        let c: Pt, e: Pt;
        if (kind === 'q') {
          c = [a[0] + ox, a[1] + oy];
          e = [a[2] + ox, a[3] + oy];
        } else {
          c = lastQ ? [2 * cur[0] - lastQ[0], 2 * cur[1] - lastQ[1]] : cur;
          e = [a[0] + ox, a[1] + oy];
        }
        const c1: Pt = [cur[0] + (2 / 3) * (c[0] - cur[0]), cur[1] + (2 / 3) * (c[1] - cur[1])];
        const c2: Pt = [e[0] + (2 / 3) * (c[0] - e[0]), e[1] + (2 / 3) * (c[1] - e[1])];
        cubic(cur, c1, c2, e, seg, p);
        lastQ = c;
        lastC = null;
        cur = e;
      } else if (kind === 'a') {
        const e: Pt = [a[5] + ox, a[6] + oy];
        arc(cur, a[0], a[1], a[2], a[3], a[4], e, seg, p);
        cur = e;
        lastC = lastQ = null;
      }
      if (per === 0) break;
    }
  }
  return subs.filter(s => s.points.length >= 2);
}

const num = (v: string | null | undefined, d = 0) => {
  const n = parseFloat(v ?? '');
  return Number.isFinite(n) ? n : d;
};

/** Path data for a basic shape element, or null if the tag is not drawable. */
export function shapeToPath(tag: string, get: (name: string) => string | null): string | null {
  switch (tag) {
    case 'path':
      return get('d');
    case 'line':
      return `M${num(get('x1'))} ${num(get('y1'))} L${num(get('x2'))} ${num(get('y2'))}`;
    case 'polyline':
    case 'polygon': {
      const v = (get('points') ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
      if (v.length < 4) return null;
      let d = `M${v[0]} ${v[1]}`;
      for (let i = 2; i + 1 < v.length; i += 2) d += ` L${v[i]} ${v[i + 1]}`;
      return tag === 'polygon' ? d + ' Z' : d;
    }
    case 'rect': {
      const x = num(get('x')), y = num(get('y')), w = num(get('width')), h = num(get('height'));
      if (w <= 0 || h <= 0) return null;
      let rx = get('rx') != null ? num(get('rx')) : get('ry') != null ? num(get('ry')) : 0;
      let ry = get('ry') != null ? num(get('ry')) : rx;
      rx = Math.min(rx, w / 2);
      ry = Math.min(ry, h / 2);
      if (rx <= 0 || ry <= 0) return `M${x} ${y} L${x + w} ${y} L${x + w} ${y + h} L${x} ${y + h} Z`;
      // start mid-top-left like a hand would, clockwise
      return `M${x + rx} ${y} L${x + w - rx} ${y} A${rx} ${ry} 0 0 1 ${x + w} ${y + ry} L${x + w} ${y + h - ry} A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h} L${x + rx} ${y + h} A${rx} ${ry} 0 0 1 ${x} ${y + h - ry} L${x} ${y + ry} A${rx} ${ry} 0 0 1 ${x + rx} ${y} Z`;
    }
    case 'circle':
    case 'ellipse': {
      const cx = num(get('cx')), cy = num(get('cy'));
      const rx = tag === 'circle' ? num(get('r')) : num(get('rx')), ry = tag === 'circle' ? num(get('r')) : num(get('ry'));
      if (rx <= 0 || ry <= 0) return null;
      // a hand starts a circle near the top and goes round
      return `M${cx} ${cy - ry} A${rx} ${ry} 0 1 1 ${cx} ${cy + ry} A${rx} ${ry} 0 1 1 ${cx} ${cy - ry} Z`;
    }
  }
  return null;
}

export function polylineToPath(points: Pt[], closed = false) {
  let d = '';
  for (let i = 0; i < points.length; i++) d += `${i ? 'L' : 'M'}${points[i][0].toFixed(2)} ${points[i][1].toFixed(2)}`;
  return closed ? d + 'Z' : d;
}
