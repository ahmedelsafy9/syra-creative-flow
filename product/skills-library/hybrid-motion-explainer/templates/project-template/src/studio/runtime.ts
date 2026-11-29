/**
 * The studio runtime: the Motion Canvas adapter for engine-independent scene descriptions, in
 * WHITEBOARD mode: every element reaches the board through the stock hand and its pen.
 *
 *   src/design/<scene>.design.json   what is on the board: layers (sketches, pictures, text, coloured
 *                                    areas, light, shadow), their place and look. Written by the art director.
 *   src/motion/<scene>.motion.json   when the hand draws each one, and what happens after: emphasis,
 *                                    movement, erasing, camera, screen effects, transition. Times are
 *                                    narration seconds or spoken words.
 *
 * How each layer type is put on the board by the hand:
 *   sketch      centre-line SVG (own drawings and adapted stock line art): drawn stroke by stroke
 *   image       a picture (stock or original; SVG or raster): with `trace`, the pen first outlines its
 *               shapes, then paints the picture in under the pen; without, it is painted in directly
 *   kinetic     words written by the hand one by one, each on its spoken word (`sync`) or in sequence
 *   handwrite   a line written by the hand; equation: a formula written by the hand
 *   rect, ellipse, path, shadow, glow, cone: coloured areas, light and shadow, painted in under the pen
 * A layer present from an earlier scene (`carried: true`) is simply there; nothing else appears by itself.
 *
 * A scene file is one line:  yield* studioScene(view, 'scene_id')
 * Schemas: <SKILL>/templates/scene-design.json and motion-blueprint.json. Grammar: references/motion-grammar.md.
 */
import {Circle, Gradient, Img, Node, Path, Rect, View2D, blur, brightness} from '@motion-canvas/2d';
import {BBox, Direction, ThreadGenerator, all, fadeTransition, slideTransition, zoomInTransition, zoomOutTransition} from '@motion-canvas/core';
import {Item, Whiteboard, parseColor, resolveColor, words} from '../wb';
import {ease, hash01} from './ease';

export type TimeRef = number | {word: number; lead?: number; offset?: number; end?: boolean} | {rel: number};
type Vec = [number, number];
interface GradientSpec {
  type: 'linear' | 'radial';
  from?: Vec;
  to?: Vec;
  fromRadius?: number;
  toRadius?: number;
  stops: [number, string][];
}
type Paint = string | GradientSpec;
export interface LayerSpec {
  id: string;
  type: 'rect' | 'ellipse' | 'path' | 'image' | 'kinetic' | 'sketch' | 'handwrite' | 'equation' | 'glow' | 'cone' | 'shadow';
  role?: string;
  carried?: boolean;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rotation?: number;
  scale?: number;
  opacity?: number;
  fill?: Paint;
  stroke?: string;
  lineWidth?: number;
  radius?: number;
  d?: string;
  points?: Vec[];
  src?: string;
  trace?: boolean;
  keepLines?: boolean;
  svg?: string;
  only?: string[];
  ink?: string;
  weight?: number;
  text?: string;
  font?: string;
  fontWeight?: number;
  size?: number;
  color?: string;
  align?: 'left' | 'center' | 'right';
  dir?: 'rtl' | 'ltr';
  maxWidth?: number;
  lineHeight?: number;
  emphasis?: Record<string, {color?: string; scale?: number}>;
  /** kinetic: start a new line at these word indexes (put the line break where the voice leaves time for the hand to travel) */
  breaks?: number[];
  blur?: number;
  brightness?: number;
  blend?: GlobalCompositeOperation;
  shadow?: {color: string; blur: number; offset?: Vec};
  flicker?: number;
  [k: string]: unknown;
}
export interface SceneDesign {
  scene_id: string;
  theme?: string;
  hand?: string | false;
  keyframe?: number;
  layers: LayerSpec[];
  [k: string]: unknown;
}
export interface MotionEvent {
  time: TimeRef;
  target: string | string[];
  action: string;
  duration?: number;
  easing?: string;
  style?: string;
  to?: Record<string, number> | number;
  amount?: number;
  freq?: number;
  stagger?: number;
  sync?: [number, number];
  word?: number | string;
  color?: string;
  [k: string]: unknown;
}
export interface MotionBlueprint {
  scene_id: string;
  transition_in?: {type: string; duration?: number; area?: [number, number, number, number]};
  events: MotionEvent[];
  camera?: {time: TimeRef; duration?: number; x?: number; y?: number; zoom?: number; easing?: string}[];
  effects?: {type: string; time?: TimeRef; duration?: number; [k: string]: unknown}[];
}

/** The actions that put a layer on the board with the pen. */
export const PEN_ACTIONS = ['draw', 'write', 'paint', 'type'];

const designs = import.meta.glob('/src/design/*.design.json', {eager: true, import: 'default'}) as Record<string, SceneDesign>;
const motions = import.meta.glob('/src/motion/*.motion.json', {eager: true, import: 'default'}) as Record<string, MotionBlueprint>;
const assetUrls = import.meta.glob('/assets/**/*.{png,jpg,jpeg,webp,svg}', {eager: true, query: '?url', import: 'default'}) as Record<string, string>;
const assetSvgs = import.meta.glob('/assets/**/*.svg', {eager: true, query: '?raw', import: 'default'}) as Record<string, string>;
const sketchTexts = import.meta.glob('/src/sketches/**/*.svg', {eager: true, query: '?raw', import: 'default'}) as Record<string, string>;
const byScene = <T extends {scene_id: string}>(m: Record<string, T>, id: string) => Object.values(m).find(v => v.scene_id === id) ?? null;

// ------------------------------------------------------------------ tracks: numeric properties over time

interface Seg {t0: number; t1: number; from?: number; to: number; ease?: string}
interface Osc {t0: number; t1: number; amp: number; freq: number; kind: 'shake' | 'float'; seed: number}
class Track {
  public segs: Seg[] = [];
  public osc: Osc[] = [];
  public constructor(public base: number) {}
  public seal() {
    this.segs.sort((a, b) => a.t0 - b.t0);
    let v = this.base;
    for (const s of this.segs) {
      if (s.from == null) s.from = v;
      v = s.to;
    }
  }
  public value(t: number) {
    let v = this.base;
    for (const s of this.segs) {
      if (t < s.t0) break;
      v = t >= s.t1 ? s.to : s.from! + (s.to - s.from!) * ease(s.ease, (t - s.t0) / Math.max(1e-6, s.t1 - s.t0));
    }
    for (const o of this.osc) {
      if (t < o.t0 || t > o.t1) continue;
      const u = (t - o.t0) / Math.max(1e-6, o.t1 - o.t0);
      if (o.kind === 'shake') {
        const env = Math.sin(Math.PI * Math.min(1, u * 4)) * (1 - u);
        v += o.amp * env * (Math.sin((t - o.t0) * o.freq * 6.283 + o.seed) * 0.7 + Math.sin((t - o.t0) * o.freq * 3.9 + o.seed * 2) * 0.3);
      } else {
        const env = Math.min(1, u * 6, (1 - u) * 6);
        v += o.amp * env * Math.sin((t - o.t0) * o.freq * 6.283 + o.seed);
      }
    }
    return v;
  }
}
const PROPS: Record<string, number> = {x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, blur: 0, brightness: 1};

// ------------------------------------------------------------------ the studio scene

export class Studio {
  public readonly wb: Whiteboard;
  public readonly design: SceneDesign;
  public readonly motion: MotionBlueprint;
  /** every layer's board item(s): a kinetic layer has one per word */
  public readonly items = new Map<string, Item[]>();
  /** layers whose node can move after it is drawn (pictures and painted areas) */
  private readonly movable = new Set<string>();
  private readonly tracks = new Map<string, Record<string, Track>>();
  private readonly camKeys: {t0: number; t1: number; x?: number; y?: number; zoom?: number; ease?: string}[] = [];
  private readonly camShake = new Track(0);
  private readonly wordBoxes = new Map<string, {cx: number; cy: number; w: number; h: number; text: string}[]>();

  public constructor(private readonly view: View2D, public readonly id: string) {
    const d = byScene(designs, id), m = byScene(motions, id);
    if (!d) throw new Error(`studio: no src/design/*.design.json with scene_id "${id}"`);
    this.design = d;
    this.motion = m ?? {scene_id: id, events: []};
    this.wb = new Whiteboard(view, {scene: id, theme: d.theme, hand: d.hand === undefined ? undefined : d.hand});
    this.wb.world.position(() => {
      const c = this.cam(this.clock);
      return [-c.x * c.zoom, -c.y * c.zoom];
    });
    this.wb.world.scale(() => this.cam(this.clock).zoom);
  }

  public get clock() {
    return this.wb.clock();
  }
  /** narration seconds or a spoken word -> this scene's clock */
  public at(ref: TimeRef | undefined, fallback = 0): number {
    if (ref == null) return fallback;
    const origin = this.wb.origin ?? 0;
    if (typeof ref === 'number') return ref - origin;
    if ('rel' in ref) return ref.rel;
    const w = words[ref.word];
    if (!w) {
      this.warn(`time refers to word ${ref.word}, which audio/words.json does not have`);
      return fallback;
    }
    return (ref.end ? w.end : w.start) - (ref.lead ?? 0) + (ref.offset ?? 0) - origin;
  }
  private warn(m: string) {
    this.wb.warnings.push(`studio ${this.id}: ${m}`);
  }
  private cam(t: number) {
    const c = {x: 960, y: 540, zoom: 1};
    for (const k of this.camKeys) {
      if (t <= k.t0) break;
      const u = ease(k.ease ?? 'inOutCubic', (t - k.t0) / Math.max(1e-6, k.t1 - k.t0));
      if (k.x != null) c.x = c.x + (k.x - c.x) * u;
      if (k.y != null) c.y = c.y + (k.y - c.y) * u;
      if (k.zoom != null) c.zoom = Math.exp(Math.log(c.zoom) + (Math.log(k.zoom) - Math.log(c.zoom)) * u);
    }
    const s = this.camShake.value(t);
    c.x += s;
    c.y += s * 0.6;
    return c;
  }
  public color(c: string) {
    return resolveColor(c, this.wb.theme.palette) ?? c;
  }
  private paint(p: Paint | undefined): any {
    if (p == null) return null;
    if (typeof p === 'string') return this.color(p);
    return new Gradient({type: p.type, from: p.from ?? [0, 0], to: p.to ?? [0, 0], fromRadius: p.fromRadius ?? 0, toRadius: p.toRadius ?? 0, stops: p.stops.map(([offset, color]) => ({offset, color: this.color(color)}))});
  }
  private track(id: string, prop: string) {
    const t = this.tracks.get(id)!;
    return (t[prop] ??= new Track(PROPS[prop] ?? 0));
  }
  private val(id: string, prop: string) {
    const t = this.tracks.get(id)?.[prop];
    return t ? t.value(this.clock) : PROPS[prop] ?? 0;
  }

  // ---------------------------------------------------------------- building the board
  private build() {
    const events = this.motion.events.slice().sort((a, b) => this.at(a.time) - this.at(b.time));
    const targets = (e: MotionEvent) => (Array.isArray(e.target) ? e.target : [e.target]);
    // layers are put on the board in the order the pen reaches them (declaration order = drawing order)
    const penAt = (s: LayerSpec) => {
      const e = events.find(x => PEN_ACTIONS.includes(x.action) && targets(x).includes(s.id));
      return e ? this.at(e.time) : s.carried ? -1 : Infinity;
    };
    const layers = this.design.layers.map((s, i) => ({s, i, t: penAt(s)}));
    for (const l of layers) {
      if (l.t === Infinity) this.warn(`layer ${l.s.id} is never drawn by the pen and is not carried from an earlier scene: it will not appear`);
      if ((l.s as any).depth != null && (l.s as any).depth !== 1) this.warn(`layer ${l.s.id}: depth ${(l.s as any).depth}; on a whiteboard everything is on the board (depth 1)`);
    }
    // the pen works in time order (one pen); the stacking follows the design (back to front): pieces are
    // created in the order the pen reaches them, then each is given its design position as its z-index
    const byTime = layers.filter(l => l.t !== Infinity).sort((a, b) => a.t - b.t || a.i - b.i);
    for (const l of byTime) {
      this.tracks.set(l.s.id, {});
      const evs = events.filter(e => targets(e).includes(l.s.id));
      const pen = evs.find(e => PEN_ACTIONS.includes(e.action));
      this.layer(l.s, pen ?? null, events);
      for (const it of this.items.get(l.s.id) ?? []) {
        it.node.zIndex(l.i);
        for (const x of it.extras) x.node.zIndex(l.i + 0.5);
      }
    }
    for (const e of events) for (const id of targets(e)) this.event(id, e);
    for (const k of this.motion.camera ?? []) {
      const t0 = this.at(k.time);
      this.camKeys.push({t0, t1: t0 + (k.duration ?? 1.2), x: k.x, y: k.y, zoom: k.zoom, ease: k.easing});
    }
    this.camKeys.sort((a, b) => a.t0 - b.t0);
    for (const fx of this.motion.effects ?? []) this.effect(fx);
    for (const t of this.tracks.values()) for (const tr of Object.values(t)) tr.seal();
    this.camShake.seal();
  }

  /** one layer onto the board, through the pen */
  private layer(s: LayerSpec, pen: MotionEvent | null, events: MotionEvent[]) {
    const id = s.id;
    const carried = !pen;
    const at = pen ? this.at(pen.time) : 0;
    const dur = pen?.duration;
    const w = s.width ?? 0, h = s.height ?? 0;
    const cx = (s.x ?? 0) + w / 2, cy = (s.y ?? 0) + h / 2;
    const timing = carried ? {at: 0, duration: 0.01, parallel: true} : {at, duration: dur};
    const set = (items: Item[]) => this.items.set(id, items);

    if (s.type === 'sketch') {
      const raw = sketchTexts['/src/sketches/' + (s.svg ?? '').replace(/^src\/sketches\//, '')];
      if (!raw) return this.warn(`layer ${id}: sketch "${s.svg}" not found in src/sketches`);
      set([this.wb.sketch(raw, {x: s.x ?? 0, y: s.y ?? 0, width: s.width ?? 400, only: s.only, ink: s.ink, weight: s.weight, ...(carried ? {drawn: true} : {at, duration: dur})})]);
      return;
    }
    if (s.type === 'handwrite' || s.type === 'equation') {
      const arabic = /[؀-ۿ]/.test(s.text ?? '');
      const it =
        s.type === 'equation'
          ? this.wb.equation(s.text ?? '', {x: s.x ?? 0, y: s.y ?? 0, size: s.size ?? 64, color: s.color, align: s.align ?? 'center', ...timing})
          : this.wb.write(s.text ?? '', {x: s.x ?? 0, y: s.y ?? 0, size: s.size ?? 64, color: s.color, align: s.align ?? 'center', dir: arabic ? 'rtl' : s.dir, family: s.font, weight: s.fontWeight, maxWidth: s.maxWidth, ...timing});
      set([it]);
      return;
    }
    if (s.type === 'kinetic') return this.kinetic(s, pen, carried);
    if (s.type === 'image') {
      const key = '/' + (s.src ?? '').replace(/^\/+/, '');
      const url = assetUrls[key];
      if (!url) return this.warn(`layer ${id}: asset "${s.src}" not found under assets/`);
      if (carried) {
        const holder = this.holder(s, cx, cy);
        holder.add(new Img({src: url, width: w, height: h}));
        this.movable.add(id);
        set([this.wb.adopt(holder, {id, box: {x: s.x ?? 0, y: s.y ?? 0, w, h}})]);
        return;
      }
      const it = this.wb.image(url, {x: s.x ?? 0, y: s.y ?? 0, width: w, height: h, at, duration: dur, trace: s.trace && key.endsWith('.svg') ? assetSvgs[key] : undefined, traceDuration: (pen?.traceDuration as number) ?? undefined, keepLines: s.keepLines, id});
      // motion after drawing acts on the picture's holder (centred on the picture)
      const pic = it.node.children()[0] as Node;
      if (pic) {
        this.movable.add(id);
        pic.position(() => [cx + this.val(id, 'x'), cy + this.val(id, 'y')]);
        pic.scale(() => (s.scale ?? 1) * this.val(id, 'scale'));
        pic.rotation(() => (s.rotation ?? 0) + this.val(id, 'rotation'));
        pic.opacity(() => (s.opacity ?? 1) * this.val(id, 'opacity'));
        pic.filters(() => this.filters(s, id));
      }
      set([it]);
      return;
    }
    // coloured areas, light and shadow: built as a node, then painted in under the pen
    const holder = this.holder(s, cx, cy);
    const shadow = s.shadow ? {shadowColor: this.color(s.shadow.color), shadowBlur: s.shadow.blur, shadowOffset: s.shadow.offset ?? [0, 0]} : {};
    switch (s.type) {
      case 'rect':
        holder.add(new Rect({width: w, height: h, fill: this.paint(s.fill), stroke: s.stroke ? this.color(s.stroke) : undefined, lineWidth: s.lineWidth ?? 0, radius: s.radius ?? 0, ...shadow}));
        break;
      case 'ellipse':
        holder.add(new Circle({width: w, height: h, fill: this.paint(s.fill), stroke: s.stroke ? this.color(s.stroke) : undefined, lineWidth: s.lineWidth ?? 0, ...shadow}));
        break;
      case 'path':
      case 'shadow':
        holder.add(new Path({data: s.d ?? '', x: -cx, y: -cy, fill: this.paint(s.fill ?? (s.type === 'shadow' ? '#000000' : undefined)), stroke: s.stroke ? this.color(s.stroke) : undefined, lineWidth: s.lineWidth ?? 0, ...shadow}));
        break;
      case 'glow': {
        const c = this.color(s.color ?? 'var(--accent-0)');
        const r = Math.max(w, h) / 2;
        holder.add(new Circle({size: r * 2, fill: new Gradient({type: 'radial', from: [0, 0], to: [0, 0], fromRadius: 0, toRadius: r, stops: [{offset: 0, color: c}, {offset: 0.4, color: withA(c, 0.45)}, {offset: 1, color: withA(c, 0)}]})}));
        if (!s.blend) holder.compositeOperation('screen');
        break;
      }
      case 'cone': {
        const [a, b, c2] = s.points ?? [[cx, cy], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]];
        const mid: Vec = [(b[0] + c2[0]) / 2, (b[1] + c2[1]) / 2];
        const col = this.color(s.color ?? 'var(--accent-0)');
        holder.add(new Path({data: `M${a[0] - cx} ${a[1] - cy} L${b[0] - cx} ${b[1] - cy} L${c2[0] - cx} ${c2[1] - cy} Z`, fill: new Gradient({type: 'linear', from: [a[0] - cx, a[1] - cy], to: [mid[0] - cx, mid[1] - cy], stops: [{offset: 0, color: withA(col, 0.75)}, {offset: 1, color: withA(col, 0)}]})}));
        if (!s.blend) holder.compositeOperation('screen');
        break;
      }
      default:
        this.warn(`layer ${id}: type "${s.type}" cannot be drawn by the pen on a whiteboard`);
        return;
    }
    const item = this.wb.adopt(holder, {id, box: {x: s.x ?? 0, y: s.y ?? 0, w, h}});
    this.movable.add(id);
    const items = [item];
    if (!carried) items.push(this.wb.penReveal(holder, {x: s.x ?? 0, y: s.y ?? 0, w, h}, {at, duration: dur, origin: [cx, cy], label: `${id}: painted in by the pen`}));
    set(items);
    void events;
  }

  private filters(s: LayerSpec, id: string) {
    const f = [];
    const b = (s.blur ?? 0) + this.val(id, 'blur');
    if (b > 0.05) f.push(blur(b));
    const br = (s.brightness ?? 1) * this.val(id, 'brightness');
    if (Math.abs(br - 1) > 0.005) f.push(brightness(br));
    return f;
  }
  private holder(s: LayerSpec, cx: number, cy: number) {
    const id = s.id;
    return new Node({
      position: () => [cx + this.val(id, 'x'), cy + this.val(id, 'y')],
      scale: () => (s.scale ?? 1) * this.val(id, 'scale'),
      rotation: () => (s.rotation ?? 0) + this.val(id, 'rotation'),
      opacity: () => (s.opacity ?? 1) * this.val(id, 'opacity') * (s.flicker ? 1 - s.flicker * (0.5 + 0.5 * Math.sin(this.clock * 9.1) * Math.sin(this.clock * 3.7)) : 1),
      filters: () => this.filters(s, id),
      compositeOperation: s.blend ?? 'source-over',
    });
  }

  /** words written by the hand, laid out right to left (Arabic) or left to right, each on its spoken word */
  private kinetic(s: LayerSpec, pen: MotionEvent | null, carried: boolean) {
    const size = s.size ?? 96, weight = s.fontWeight ?? 700, family = s.font ?? 'Cairo';
    const rtl = (s.dir ?? 'rtl') === 'rtl';
    const ctx = document.createElement('canvas').getContext('2d')!;
    const ws = (s.text ?? '').split(/\s+/).filter(Boolean);
    const style = (wd: string) => s.emphasis?.[wd.replace(/[؟?!.,،]/g, '')] ?? s.emphasis?.[wd] ?? {};
    const measure = (wd: string) => {
      ctx.font = `${weight} ${size * (style(wd).scale ?? 1)}px "${family}"`;
      return ctx.measureText(wd).width;
    };
    ctx.font = `${weight} ${size}px "${family}"`;
    const gap = Math.max(size * 0.3, ctx.measureText(' ').width * 1.2);
    const maxW = s.maxWidth ?? s.width ?? 1600;
    const lines: string[][] = [[]];
    let lw = 0;
    for (const [wi, wd] of ws.entries()) {
      const ww = measure(wd);
      if (lines[lines.length - 1].length && (lw + gap + ww > maxW || s.breaks?.includes(wi))) {
        lines.push([]);
        lw = 0;
      }
      lines[lines.length - 1].push(wd);
      lw += (lines[lines.length - 1].length > 1 ? gap : 0) + ww;
    }
    const w = s.width ?? 0, h = s.height ?? 0;
    const cx = (s.x ?? 0) + w / 2, cy = (s.y ?? 0) + h / 2;
    const lh = size * (s.lineHeight ?? 1.35);
    const top = cy - ((lines.length - 1) * lh) / 2;
    const boxes: {cx: number; cy: number; w: number; h: number; text: string}[] = [];
    lines.forEach((line, li) => {
      const widths = line.map(measure);
      const total = widths.reduce((a, b) => a + b, 0) + gap * (line.length - 1);
      const align = s.align ?? 'center';
      let edge = align === 'center' ? (rtl ? cx + total / 2 : cx - total / 2) : align === 'right' ? (rtl ? cx + w / 2 : cx + w / 2 - total) : rtl ? cx - w / 2 + total : cx - w / 2;
      line.forEach((wd, k) => {
        const ww = widths[k];
        const x = rtl ? edge - ww / 2 : edge + ww / 2;
        edge = rtl ? edge - ww - gap : edge + ww + gap;
        boxes.push({cx: x, cy: top + li * lh, w: ww, h: size * (style(wd).scale ?? 1), text: wd});
      });
    });
    this.wordBoxes.set(s.id, boxes);
    const t0 = pen ? this.at(pen.time) : 0;
    const items: Item[] = [];
    boxes.forEach((b, i) => {
      let at = t0 + i * (pen?.stagger ?? 0.32);
      let next = t0 + (i + 1) * (pen?.stagger ?? 0.32);
      if (pen?.sync) {
        const wd = words[pen.sync[0] + i], wn = words[pen.sync[0] + i + 1];
        if (wd) at = wd.start - (this.wb.origin ?? 0) - 0.04;
        next = wn ? wn.start - (this.wb.origin ?? 0) - 0.04 : at + 0.6;
      }
      const d = pen?.duration ?? Math.max(0.2, Math.min(0.55, next - at - 0.04));
      const st = style(b.text);
      items.push(
        this.wb.write(b.text, {
          x: b.cx,
          y: b.cy + b.h * 0.36,
          size: size * (st.scale ?? 1),
          family,
          weight,
          color: this.color(st.color ?? s.color ?? 'var(--text)'),
          align: 'center',
          dir: rtl ? 'rtl' : 'ltr',
          ...(carried ? {at: 0, duration: 0.01, parallel: true} : {at, duration: d}),
        }),
      );
    });
    this.items.set(s.id, items);
  }

  // ---------------------------------------------------------------- what happens after the pen
  private event(id: string, e: MotionEvent) {
    if (PEN_ACTIONS.includes(e.action)) return; // handled when the layer was built
    const items = this.items.get(id);
    if (!items) return this.warn(`event "${e.action}" targets "${id}", which is not drawn in this scene`);
    const t0 = this.at(e.time);
    const D = e.duration;
    if (e.action === 'erase') {
      this.wb.erase(items, {at: t0, duration: D ?? 0.8});
      return;
    }
    if (e.action === 'emphasize') {
      // emphasis on a whiteboard is drawn: a ring or an underline by the pen around the word
      const boxes = this.wordBoxes.get(id) ?? [];
      const idx = boxes.map((b, i) => (e.word == null || e.word === i || (typeof e.word === 'string' && b.text.replace(/[؟?!.,،]/g, '') === e.word) ? i : -1)).filter(i => i >= 0);
      for (const i of idx) {
        const b = boxes[i];
        const box = {x: b.cx - b.w / 2 - 14, y: b.cy - b.h * 0.62, w: b.w + 28, h: b.h * 1.25};
        const o = {at: t0, duration: D ?? 0.45, color: e.color ?? 'var(--accent-1)', lineWidth: (e.lineWidth as number) ?? 6};
        if (e.style === 'underline') this.wb.underline(box, {...o, rtl: true});
        else this.wb.ring(box, o);
      }
      return;
    }
    if (e.action === 'exit' || (e.action === 'fade' && !this.movable.has(id))) {
      this.wb.fade(items, {at: t0, duration: D ?? 0.5, to: typeof e.to === 'number' ? e.to : 0});
      return;
    }
    if (!this.movable.has(id)) return this.warn(`"${e.action}" on ${id}: drawn line art and handwriting stay where the pen put them (use a picture or painted layer to move it)`);
    const seg = (prop: string, to: number, dur: number, easing?: string, start = t0) => this.track(id, prop).segs.push({t0: start, t1: start + dur, to, ease: easing});
    switch (e.action) {
      case 'move': {
        const to = (e.to ?? {}) as Record<string, number>;
        for (const k of Object.keys(to)) seg(k, to[k], D ?? 1.0, e.easing ?? 'inOutCubic');
        break;
      }
      case 'scale':
      case 'rotate':
      case 'fade':
      case 'blur':
      case 'brightness': {
        const prop = {scale: 'scale', rotate: 'rotation', fade: 'opacity', blur: 'blur', brightness: 'brightness'}[e.action]!;
        seg(prop, typeof e.to === 'number' ? e.to : 1, D ?? 1.0, e.easing ?? 'inOutCubic');
        break;
      }
      case 'pulse': {
        const k = e.amount ?? 1.12, d = D ?? 0.6;
        seg('scale', k, d * 0.35, 'outCubic');
        seg('scale', 1, d * 0.65, 'outBack', t0 + d * 0.35);
        break;
      }
      case 'shake':
        this.track(id, 'x').osc.push({t0, t1: t0 + (D ?? 0.6), amp: e.amount ?? 10, freq: e.freq ?? 14, kind: 'shake', seed: id.length});
        this.track(id, 'rotation').osc.push({t0, t1: t0 + (D ?? 0.6), amp: (e.amount ?? 10) * 0.15, freq: (e.freq ?? 14) * 0.7, kind: 'shake', seed: id.length + 3});
        break;
      case 'float':
        this.track(id, (e.axis as string) ?? 'y').osc.push({t0, t1: t0 + (D ?? 30), amp: e.amount ?? 10, freq: e.freq ?? 0.3, kind: 'float', seed: id.length * 1.7});
        break;
      default:
        this.warn(`action "${e.action}" on ${id} is not part of the whiteboard grammar (elements arrive only by the pen: draw, write, paint, type)`);
    }
  }

  // ---------------------------------------------------------------- screen effects (not elements)
  private effect(fx: {type: string; time?: TimeRef; duration?: number; [k: string]: any}) {
    const W = 1920, H = 1080;
    const screen = (n: Node) => this.view.add(n);
    const keyed = (keys: [TimeRef, number][] | undefined, fallback: number) => {
      const tr = new Track(fallback);
      if (keys?.length) {
        const ks = keys.map(([t, v]) => [this.at(t), v] as [number, number]).sort((a, b) => a[0] - b[0]);
        tr.base = ks[0][1];
        for (let i = 1; i < ks.length; i++) tr.segs.push({t0: ks[i - 1][0], t1: ks[i][0], from: ks[i - 1][1], to: ks[i][1], ease: 'inOutSine'});
      }
      tr.seal();
      return tr;
    };
    if (fx.type === 'grain') {
      const url = assetUrls['/' + String(fx.src ?? 'assets/_studio/grain.png')];
      if (!url) return this.warn('grain texture missing: run scripts/make-textures.py <project>');
      screen(new Img({src: url, width: 2400, height: 2400, opacity: fx.opacity ?? 0.05, compositeOperation: fx.blend ?? 'overlay', position: () => {
        const f = Math.floor(this.clock * 30);
        return [hash01(f, 3) * 480 - 240, hash01(f, 5) * 480 - 240];
      }}));
    } else if (fx.type === 'paper') {
      const url = assetUrls['/' + String(fx.src ?? 'assets/_studio/paper.png')];
      if (!url) return this.warn('paper texture missing: run scripts/make-textures.py <project>');
      // under the board: the paper's fibre shows through, the ink and the hand stay clean
      this.view.insert(new Img({src: url, width: W * 1.4, height: H * 1.4, opacity: fx.opacity ?? 0.5, compositeOperation: fx.blend ?? 'multiply'}), 0);
    } else if (fx.type === 'vignette') {
      const tr = keyed(fx.keys, fx.strength ?? 0.4);
      const c = this.color(fx.color ?? '#05090C');
      screen(new Rect({width: W, height: H, opacity: () => tr.value(this.clock), fill: new Gradient({type: 'radial', from: [0, 0], to: [0, 0], fromRadius: H * 0.35, toRadius: W * 0.62, stops: [{offset: 0, color: withA(c, 0)}, {offset: 0.6, color: withA(c, 0.35)}, {offset: 1, color: c}]})}));
    } else if (fx.type === 'tint') {
      const tr = keyed(fx.keys, 0);
      screen(new Rect({width: W, height: H, fill: this.color(fx.color ?? '#000'), opacity: () => tr.value(this.clock), compositeOperation: fx.blend ?? 'source-over'}));
    } else if (fx.type === 'flash') {
      const t0 = this.at(fx.time), d = fx.duration ?? 0.35, peak = fx.peak ?? 0.7;
      screen(new Rect({width: W, height: H, fill: this.color(fx.color ?? '#FFFFFF'), compositeOperation: 'screen', opacity: () => {
        const u = (this.clock - t0) / d;
        return u < 0 || u > 1 ? 0 : peak * (u < 0.15 ? u / 0.15 : Math.pow(1 - (u - 0.15) / 0.85, 2)) * (u > 0.3 && u < 0.4 ? 0.4 : 1);
      }}));
    } else if (fx.type === 'shake') {
      const t0 = this.at(fx.time);
      this.camShake.osc.push({t0, t1: t0 + (fx.duration ?? 0.5), amp: fx.amount ?? 10, freq: fx.freq ?? 16, kind: 'shake', seed: 1});
    } else this.warn(`unknown effect ${fx.type}`);
  }

  // ---------------------------------------------------------------- running
  public *run(hook?: (s: Studio) => void): ThreadGenerator {
    const fonts = new Set<string>();
    for (const l of this.design.layers) if (l.type === 'kinetic' || l.type === 'handwrite') fonts.add(`${l.fontWeight ?? 700} 64px "${l.font ?? 'Cairo'}"`);
    yield Promise.all([...fonts].map(f => document.fonts.load(f, 'ابجد abc').catch(() => null)));
    this.build();
    hook?.(this);
    const tin = this.motion.transition_in;
    const d = tin?.duration ?? 0.6;
    let tr: ThreadGenerator | null = null;
    if (tin?.type === 'fade') tr = fadeTransition(d);
    else if (tin?.type === 'slide-left') tr = slideTransition(Direction.Left, d);
    else if (tin?.type === 'slide-right') tr = slideTransition(Direction.Right, d);
    else if (tin?.type === 'slide-up') tr = slideTransition(Direction.Top, d);
    else if (tin?.type === 'zoom-in' || tin?.type === 'zoom-out') {
      const [x, y, w, h] = tin.area ?? [760, 440, 400, 200];
      const area = new BBox(x - 960, y - 540, w, h);
      tr = tin.type === 'zoom-in' ? zoomInTransition(area, d) : zoomOutTransition(area, d);
    }
    if (tr) yield* all(tr, this.wb.play());
    else yield* this.wb.play();
  }
}

function withA(color: string, a: number) {
  const [r, g, b, a0] = parseColor(color);
  return `rgba(${r},${g},${b},${+(a * a0).toFixed(3)})`;
}

/** The whole scene file: `export default makeScene2D(function* (view) { yield* studioScene(view, 'id'); });` */
export function* studioScene(view: View2D, id: string, hook?: (s: Studio) => void): ThreadGenerator {
  yield* new Studio(view, id).run(hook);
}
