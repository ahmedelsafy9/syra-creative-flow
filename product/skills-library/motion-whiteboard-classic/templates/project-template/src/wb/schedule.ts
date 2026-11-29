/**
 * One pen, shared out in time. Pure functions: given the pieces to draw and when each is wanted,
 * work out when every stroke starts and ends, and where the pen tip is at any moment.
 *
 * Everything on the board is then a function of the clock alone, so a frame can be rendered at any
 * time, in any order, and always looks the same.
 */
import {Pt, clamp01, dist, easeIn, easeOut, easeStroke, smooth} from './geometry';

export interface Tip {
  x: number;
  y: number;
  /** 0 = pen on the board, 1 = fully lifted */
  lift: number;
}

/** One continuous movement of the pen on the board. */
export interface Seg {
  length: number;
  start: Pt;
  end: Pt;
  /** tip position at eased progress u (0..1) */
  tip(u: number): Tip;
  /** speed multiplier for this stroke */
  speed: number;
  /** seconds to wait before it */
  pause: number;
  /** set by schedule(): seconds on the scene clock */
  t0: number;
  t1: number;
  a?: number;
  b?: number;
}

export interface Op {
  id: string;
  label: string;
  kind: 'draw' | 'write' | 'reveal' | 'wash';
  /** wanted start on the scene clock, null to follow the piece before it, or a function evaluated when its turn comes */
  at: number | null | (() => number);
  /** wanted total duration, or null for the natural hand speed */
  duration: number | null;
  /** px per second */
  speed: number;
  /** false: no pen involved, it plays in parallel with whatever the pen is doing */
  hand: boolean;
  /** hide the hand while the pen draws this (the ink still appears stroke by stroke) */
  hideHand?: boolean;
  segs: Seg[];
  // set by schedule()
  start: number;
  end: number;
  natural: number;
  k: number;
  delay: number;
  rushed: number;
}

export interface PenConfig {
  width: number;
  height: number;
  /** speed of the lifted pen between strokes, px/s */
  flySpeed: number;
  /** the fastest a stroke may be drawn when a later cue squeezes it, px/s */
  maxSpeed: number;
  minStroke: number;
  /** a gap longer than this sends the hand off the board */
  idleOut: number;
  enter: number;
  exit: number;
  /** how far above the tip the hand graphic reaches (px), so "off the board" really is */
  handAbove: number;
}

export const defaultPen = (width: number, height: number): PenConfig => ({
  width,
  height,
  flySpeed: 2600,
  maxSpeed: 4200,
  minStroke: 0.07,
  idleOut: 1.5,
  enter: 0.55,
  exit: 0.5,
  handAbove: 320,
});

const liftTime = (d: number, cfg: PenConfig) => (d < 3 ? 0.02 : Math.max(0.06, Math.min(0.34, d / cfg.flySpeed + 0.05)));
const travelTime = (d: number, cfg: PenConfig) => Math.max(0.12, Math.min(0.5, d / cfg.flySpeed + 0.08));

function lay(op: Op, cfg: PenConfig) {
  let rel = 0;
  op.segs.forEach((seg, i) => {
    const gap = (i > 0 ? liftTime(dist(op.segs[i - 1].end, seg.start), cfg) : 0) + seg.pause;
    const d = Math.max(cfg.minStroke, seg.length / (op.speed * seg.speed));
    seg.a = rel + gap;
    seg.b = seg.a + d;
    rel = seg.b;
  });
  op.natural = rel || 0.3;
}

function stamp(op: Op) {
  for (const seg of op.segs) {
    seg.t0 = op.start + seg.a! * op.k;
    seg.t1 = op.start + seg.b! * op.k;
  }
  op.end = op.start + op.natural * op.k;
}

/** The fastest this piece could be drawn without looking flung. */
function minimum(op: Op, cfg: PenConfig) {
  const ink = op.segs.reduce((n, s) => n + s.length, 0);
  const drawn = op.segs.reduce((n, s) => n + (s.b! - s.a!), 0) || 1;
  const now = ink / (drawn * op.k);
  return op.natural * op.k * Math.max(0.3, Math.min(1, now / cfg.maxSpeed));
}

export function schedule(ops: Op[], cfg: PenConfig): Op[] {
  let prev: Op | null = null;
  let last = 0;
  for (const op of ops) {
    lay(op, cfg);
    op.k = op.duration != null ? op.duration / op.natural : 1;
    op.delay = 0;
    op.rushed = 1;
    const at = typeof op.at === 'function' ? op.at() : op.at;
    if (!op.hand) {
      op.start = at ?? last;
      stamp(op);
      last = Math.max(last, op.end);
      continue;
    }
    const first = op.segs[0];
    const travel = prev && first ? travelTime(dist(prev.segs[prev.segs.length - 1].end, first.start), cfg) : 0;
    if (at == null) {
      op.start = prev ? prev.end + travel : cfg.enter;
    } else {
      op.start = at;
      if (prev && op.start < prev.end + travel) {
        // the new cue wins: the piece before it finishes faster. If that would look flung, this one waits.
        const quick = travel * 0.6;
        const room = op.start - quick - prev.start;
        const need = minimum(prev, cfg);
        const before = prev.natural * prev.k;
        if (room >= need) {
          prev.k *= room / before;
        } else {
          prev.k *= need / before;
          op.delay = prev.start + need + quick - op.start;
          op.start += op.delay;
        }
        prev.rushed = before / (prev.natural * prev.k);
        stamp(prev);
      }
    }
    stamp(op);
    last = Math.max(last, op.end);
    prev = op;
  }
  return ops;
}

export interface PenState extends Tip {
  visible: boolean;
  drawing: boolean;
  op: string | null;
}

/** Build the pen's position as a function of time for a scheduled list of pieces. */
export function penTimeline(ops: Op[], cfg: PenConfig) {
  const pen = ops.filter(o => o.hand && o.segs.length).sort((a, b) => a.start - b.start);
  const home = (p: Pt): Pt => [Math.min(cfg.width + 120, p[0] + 420), cfg.height + cfg.handAbove + 80];
  const hidden: PenState = {x: cfg.width + 400, y: cfg.height + 800, lift: 1, visible: false, drawing: false, op: null};
  const move = (a: Pt, b: Pt, u: number, lift: number): PenState => ({x: a[0] + (b[0] - a[0]) * u, y: a[1] + (b[1] - a[1]) * u, lift, visible: true, drawing: false, op: null});

  const inOp = (op: Op, t: number): PenState => {
    for (let i = 0; i < op.segs.length; i++) {
      const s = op.segs[i];
      if (t < s.t0) {
        // lifted, on the way to this stroke
        const p = i > 0 ? op.segs[i - 1] : null;
        if (!p) return {x: s.start[0], y: s.start[1], lift: 0.25, visible: !op.hideHand, drawing: false, op: op.id};
        const u = smooth((t - p.t1) / (s.t0 - p.t1 || 1));
        const far = Math.min(1, dist(p.end, s.start) / 90);
        return {...move(p.end, s.start, u, Math.sin(Math.PI * u) * far), visible: !op.hideHand, op: op.id};
      }
      if (t <= s.t1 || i === op.segs.length - 1) {
        const tip = s.tip(easeStroke((t - s.t0) / (s.t1 - s.t0 || 1)));
        return {...tip, visible: !op.hideHand, drawing: true, op: op.id};
      }
    }
    return hidden;
  };

  return (t: number): PenState => {
    if (!pen.length) return hidden;
    let prev: Op | null = null, next: Op | null = null;
    for (const op of pen) {
      if (t >= op.start && t < op.end) return inOp(op, t);
      if (op.end <= t) prev = op;
      else if (!next) next = op;
    }
    const A: Pt | null = prev ? prev.segs[prev.segs.length - 1].end : null;
    const B: Pt | null = next ? next.segs[0].start : null;
    const showPrev = prev && !prev.hideHand, showNext = next && !next.hideHand;
    if (prev && next && A && B) {
      const gap = next.start - prev.end;
      if (gap <= cfg.idleOut && showPrev && showNext) {
        // a short gap: hover a moment, then cross just in time
        const cross = Math.min(gap, travelTime(dist(A, B), cfg) * 1.35);
        const u = (t - (next.start - cross)) / (cross || 1);
        if (u <= 0) return move(A, A, 0, Math.min(0.45, (t - prev.end) * 3));
        return move(A, B, smooth(u), 0.45 + 0.4 * Math.sin(Math.PI * clamp01(u)) * Math.min(1, dist(A, B) / 120));
      }
      const out = t - prev.end, into = next.start - t;
      if (showPrev && out < cfg.exit && out <= gap / 2) return move(A, home(A), easeIn(out / cfg.exit), Math.min(1, out * 4));
      if (showNext && into < cfg.enter && into < gap / 2) return move(home(B), B, easeOut(1 - into / cfg.enter), Math.min(1, into * 3 + 0.25));
      return hidden;
    }
    if (!prev && next && B) {
      const into = next.start - t;
      if (showNext && into < cfg.enter) return move(home(B), B, easeOut(1 - into / cfg.enter), Math.min(1, into * 3 + 0.25));
      return hidden;
    }
    if (prev && A && showPrev) {
      const out = t - prev.end - 0.12;
      if (out <= 0) return move(A, A, 0, 0.2);
      if (out < cfg.exit) return move(A, home(A), easeIn(out / cfg.exit), Math.min(1, 0.2 + out * 4));
    }
    return hidden;
  };
}

/** Progress (0..1, eased) of a scheduled stroke at time t. */
export const segProgress = (seg: Seg, t: number) => (t <= seg.t0 ? 0 : t >= seg.t1 ? 1 : easeStroke((t - seg.t0) / (seg.t1 - seg.t0)));
