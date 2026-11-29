/**
 * Easing curves of the motion grammar. Names are what motion blueprints use ("easing": "outBack").
 * anticipate = a small pull back before the move; outBack = overshoot and settle; outElastic is kept
 * gentle on purpose (explainers should not wobble).
 */
export type EaseName =
  | 'linear' | 'inQuad' | 'outQuad' | 'inOutQuad' | 'inCubic' | 'outCubic' | 'inOutCubic'
  | 'outQuart' | 'inOutQuart' | 'outExpo' | 'inOutSine' | 'outSine' | 'inBack' | 'outBack' | 'inOutBack'
  | 'anticipate' | 'outElastic' | 'step';

const c1 = 1.70158, c2 = c1 * 1.525, c3 = c1 + 1;
export const EASE: Record<EaseName, (u: number) => number> = {
  linear: u => u,
  inQuad: u => u * u,
  outQuad: u => 1 - (1 - u) * (1 - u),
  inOutQuad: u => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2),
  inCubic: u => u * u * u,
  outCubic: u => 1 - Math.pow(1 - u, 3),
  inOutCubic: u => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2),
  outQuart: u => 1 - Math.pow(1 - u, 4),
  inOutQuart: u => (u < 0.5 ? 8 * u ** 4 : 1 - Math.pow(-2 * u + 2, 4) / 2),
  outExpo: u => (u >= 1 ? 1 : 1 - Math.pow(2, -10 * u)),
  inOutSine: u => -(Math.cos(Math.PI * u) - 1) / 2,
  outSine: u => Math.sin((u * Math.PI) / 2),
  inBack: u => c3 * u * u * u - c1 * u * u,
  outBack: u => 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2),
  inOutBack: u => (u < 0.5 ? (Math.pow(2 * u, 2) * ((c2 + 1) * 2 * u - c2)) / 2 : (Math.pow(2 * u - 2, 2) * ((c2 + 1) * (u * 2 - 2) + c2) + 2) / 2),
  // a short dip below the start (anticipation), then a decisive move
  anticipate: u => (u < 0.25 ? -0.12 * Math.sin((u / 0.25) * Math.PI) : EASE.outCubic((u - 0.25) / 0.75)),
  outElastic: u => (u <= 0 ? 0 : u >= 1 ? 1 : Math.pow(2, -10 * u) * Math.sin(((u * 10 - 0.75) * (2 * Math.PI)) / 4.5) * 0.6 + 1),
  step: u => (u < 1 ? 0 : 1),
};

export function ease(name: string | undefined, u: number, fallback: EaseName = 'outCubic') {
  const f = EASE[(name as EaseName) ?? fallback] ?? EASE[fallback];
  return f(Math.max(0, Math.min(1, u)));
}

/** Deterministic pseudo-random in [0,1) from integers: the same frame always renders the same. */
export function hash01(a: number, b = 0, c = 0) {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}
