/**
 * Small hand-drawn marks as SVG path data in board coordinates: arrows, underlines, frames, rings,
 * ticks and crosses. Feed the result to Whiteboard.draw(), or use the shortcuts on Whiteboard.
 */
import type {Box, Pt} from './geometry';

const f = (n: number) => n.toFixed(1);

/** A curved arrow. `bend` pushes the middle sideways (px, positive = to the left of travel). */
export function arrowPath(from: Pt, to: Pt, bend = 0, head = 26): string {
  const mx = (from[0] + to[0]) / 2, my = (from[1] + to[1]) / 2;
  const dx = to[0] - from[0], dy = to[1] - from[1], len = Math.hypot(dx, dy) || 1;
  const cx = mx + (dy / len) * bend, cy = my - (dx / len) * bend;
  // direction at the tip follows the curve's end tangent
  const tx = to[0] - cx, ty = to[1] - cy, tl = Math.hypot(tx, ty) || 1;
  const ux = tx / tl, uy = ty / tl;
  const wing = (a: number): Pt => {
    const c = Math.cos(a), s = Math.sin(a);
    return [to[0] - (ux * c - uy * s) * head, to[1] - (uy * c + ux * s) * head];
  };
  const l = wing(0.5), r = wing(-0.5);
  return `M${f(from[0])} ${f(from[1])} Q${f(cx)} ${f(cy)} ${f(to[0])} ${f(to[1])} M${f(l[0])} ${f(l[1])} L${f(to[0])} ${f(to[1])} L${f(r[0])} ${f(r[1])}`;
}

/** An underline that bows a little, optionally doubled. `rtl` draws it right to left. */
export function underlinePath(b: Box, gap = 10, double = false, rtl = false): string {
  const y = b.y + b.h + gap, x0 = b.x - 6, x1 = b.x + b.w + 8;
  const one = (yy: number, a: number, c: number) => `M${f(a)} ${f(yy + 2)} Q${f((a + c) / 2)} ${f(yy - 5)} ${f(c)} ${f(yy)}`;
  const first = rtl ? one(y, x1, x0) : one(y, x0, x1);
  if (!double) return first;
  const inset = b.w * 0.08;
  return first + ' ' + (rtl ? one(y + 12, x0 + inset, x1 - inset) : one(y + 12, x1 - inset, x0 + inset));
}

/** A rounded frame drawn in one go, slightly overshooting its start like a real hand. */
export function framePath(b: Box, pad = 18, r = 16): string {
  const x = b.x - pad, y = b.y - pad, w = b.w + 2 * pad, h = b.h + 2 * pad;
  return `M${f(x + r)} ${f(y + 2)} L${f(x + w - r)} ${f(y - 1)} Q${f(x + w + 1)} ${f(y)} ${f(x + w)} ${f(y + r)} L${f(x + w + 2)} ${f(y + h - r)} Q${f(x + w)} ${f(y + h + 1)} ${f(x + w - r)} ${f(y + h)} L${f(x + r)} ${f(y + h + 2)} Q${f(x - 1)} ${f(y + h)} ${f(x)} ${f(y + h - r)} L${f(x - 1)} ${f(y + r)} Q${f(x)} ${f(y)} ${f(x + r + 14)} ${f(y + 3)}`;
}

/** A loose ring around something, one and a bit turns. `round` keeps it a circle even around a narrow thing (a numeral). */
export function ringPath(b: Box, pad = 22, round = false): string {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  let rx = b.w / 2 + pad, ry = b.h / 2 + pad;
  if (round) rx = ry = Math.max(rx, ry);
  return `M${f(cx - rx * 0.2)} ${f(cy - ry)} C${f(cx + rx * 0.9)} ${f(cy - ry * 1.15)} ${f(cx + rx * 1.2)} ${f(cy + ry * 0.7)} ${f(cx + rx * 0.1)} ${f(cy + ry)} C${f(cx - rx * 1.1)} ${f(cy + ry * 1.2)} ${f(cx - rx * 1.25)} ${f(cy - ry * 0.75)} ${f(cx - rx * 0.1)} ${f(cy - ry * 1.02)} C${f(cx + rx * 0.3)} ${f(cy - ry * 1.12)} ${f(cx + rx * 0.7)} ${f(cy - ry * 0.9)} ${f(cx + rx * 0.9)} ${f(cy - ry * 0.55)}`;
}

export function tickPath(x: number, y: number, size = 60): string {
  return `M${f(x)} ${f(y + size * 0.5)} L${f(x + size * 0.35)} ${f(y + size * 0.9)} L${f(x + size)} ${f(y)}`;
}

export function crossPath(x: number, y: number, size = 56): string {
  return `M${f(x)} ${f(y)} L${f(x + size)} ${f(y + size)} M${f(x + size)} ${f(y)} L${f(x)} ${f(y + size)}`;
}
