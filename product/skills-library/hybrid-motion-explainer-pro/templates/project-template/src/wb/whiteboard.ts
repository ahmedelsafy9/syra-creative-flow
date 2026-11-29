/**
 * Whiteboard: the board a scene draws on.
 *
 *   const wb = new Whiteboard(view, {scene: 's2'});
 *   const desk = wb.sketch(deskSvg, {x: 300, y: 380, width: 900, cues: {desk: 'desk', lamp: 'lamp'}});
 *   wb.write('Deep work', {x: 960, y: 220, size: 96, align: 'center', at: 'title'});
 *   yield* wb.play();
 *
 * Declare what goes on the board and when; play() then runs one clock for the scene. Every stroke,
 * the hand, the camera and every fade are functions of that clock, so any frame can be rendered alone.
 * Coordinates are board pixels, origin top-left (1920×1080 by default).
 */
import {Grid, Img, Line, Node, Path, View2D} from '@motion-canvas/2d';
import {ThreadGenerator, createSignal, usePlayback, useScene} from '@motion-canvas/core';
import {Box, Pt, boundsOf, clamp01, cumulative, easeInOut, hashString, lerp, pointAt, smooth, unionBox} from './geometry';
import {Hand} from './hand';
import {InkText, fontSpec, hasRtl} from './inktext';
import {Op, PenConfig, PenState, Seg, defaultPen, penTimeline, schedule, segProgress} from './schedule';
import {arrowPath, framePath, ringPath, underlinePath} from './shapes';
import {Ink, finish, makeInk, parseColor, parseSketch, placeSketch, resolveColor, sketchBounds, withAlpha} from './sketch';
import {StoryScene, beatTime, findScene, storyboard} from './storyboard';
import {layoutStrokeText, strokeFontCovers} from './strokefont';
import {flattenPath, polylineToPath} from './svgpath';
import {Theme, resolveTheme} from './theme';

/** When something starts: seconds on the scene clock, a beat id from the storyboard, a function, or nothing (follow on). */
export type Cue = number | string | (() => number) | null | undefined;

export interface BoardOptions {
  /** scene id in src/storyboard.json: gives the scene its start, its length and its beats */
  scene?: string;
  theme?: string | Partial<Theme>;
  /** hand folder name in assets/hands, or false for no hand in this scene */
  hand?: string | false;
  handScale?: number;
  /** calibration overlay on the hand: its picture bounds, the pen-tip anchor and the tip's recent path */
  handDebug?: boolean;
  /** length of the scene in seconds when there is no storyboard entry */
  duration?: number;
  seed?: number;
}

interface Common {
  id?: string;
  at?: Cue;
  /** total seconds for the piece; default is the calm hand speed for its length */
  duration?: number;
  /** speed factor, 2 = twice as fast */
  speed?: number;
  /** false: the ink appears stroke by stroke but the hand stays out of the way */
  hand?: boolean;
  /** true: no pen at all. It plays alongside whatever the pen is doing (guides, background texture, things already on the board) */
  parallel?: boolean;
  /** 'under' puts it below everything else (highlighter, washes behind lines) */
  layer?: 'main' | 'under';
}

export interface SketchOptions extends Common {
  x: number;
  y: number;
  width: number;
  /** start single parts on their own cue: {partName: cue} */
  cues?: Record<string, Cue>;
  /** replace the ink colour (strokes that use var(--text)) */
  ink?: string;
  /** multiply every stroke width */
  weight?: number;
  wobble?: number;
  /** true: the drawing is simply there from the start of the scene (carried over from an earlier scene) */
  drawn?: boolean;
  /** place only these data-part groups (split one drawing into pieces with different options, e.g. one part parallel) */
  only?: string[];
}

export interface WriteOptions extends Common {
  x: number;
  /** baseline of the first line */
  y: number;
  size: number;
  /** 'stroke' = real single-line handwriting (Latin, digits, simple maths). 'reveal' = any font / any script. Default: auto. */
  mode?: 'auto' | 'stroke' | 'reveal';
  /** stroke mode: hand | print | script | tech */
  font?: string;
  /** reveal mode: CSS font family (loaded in src/fonts.ts) */
  family?: string;
  weight?: number | string;
  color?: string;
  align?: 'left' | 'center' | 'right';
  dir?: 'ltr' | 'rtl' | 'auto';
  maxWidth?: number;
  lineHeight?: number;
  /** stroke mode: pen width */
  lineWidth?: number;
  /** stroke mode: start single words on their own cue: {wordIndex: cue} */
  cues?: Record<number, Cue>;
  slant?: number;
}

export interface DrawOptions extends Common {
  color?: string;
  lineWidth?: number;
  dash?: number[];
  /** fill colour for closed paths, fades in when the outline is done */
  fill?: string;
  cap?: CanvasLineCap;
  wobble?: number;
}

export class Item {
  public box: Box = {x: 0, y: 0, w: 0, h: 0};
  public readonly ops: Op[] = [];
  public readonly inks: Ink[] = [];
  public readonly keys: {at: number; dur: number; to: number}[] = [];
  public text?: string;
  /** pieces made together with this one (a picture's tracing lines and its paint pass) */
  public extras: Item[] = [];
  public constructor(
    public readonly id: string,
    public readonly kind: 'sketch' | 'text' | 'path' | 'mark',
    public readonly node: Node,
  ) {}
  /** when its first stroke starts / its last stroke ends (valid once the scene plays, or inside a lazy cue) */
  public get start() {
    return this.ops.length ? Math.min(...this.ops.map(o => o.start)) : 0;
  }
  public get end() {
    return this.ops.length ? Math.max(...this.ops.map(o => o.end)) : 0;
  }
  public alpha(t: number) {
    let a = 1;
    for (const k of this.keys) {
      if (t <= k.at) break;
      a = t >= k.at + k.dur ? k.to : lerp(a, k.to, smooth((t - k.at) / k.dur));
    }
    return a;
  }
}

interface CamKey {
  at: number;
  dur: number;
  x?: number;
  y?: number;
  zoom?: number;
}

export class Whiteboard {
  public readonly width: number;
  public readonly height: number;
  public readonly theme: Theme;
  public readonly clock = createSignal(0);
  public readonly world: Node;
  public readonly items: Item[] = [];
  public readonly ops: Op[] = [];
  public readonly warnings: string[] = [];
  public duration: number | null;
  public origin: number | null;

  private readonly scene: StoryScene | null;
  private readonly under = new Node({});
  private readonly main = new Node({});
  private readonly top = new Node({});
  private readonly decl: (() => void)[] = [];
  private readonly fonts: {spec: string; text: string}[] = [];
  private readonly cam: CamKey[] = [];
  private readonly timers: {t: Cue; make: () => ThreadGenerator; done: boolean}[] = [];
  private pen: (t: number) => PenState = () => ({x: 0, y: 0, lift: 1, visible: false, drawing: false, op: null});
  private penCfg: PenConfig;
  private built = false;
  private count = 0;
  private readonly seed: number;
  private readonly handName: string | false;
  private readonly handScale: number;
  private readonly handDebug: boolean;

  public constructor(
    private readonly view: View2D,
    o: BoardOptions = {},
  ) {
    const size = useScene().getSize();
    this.width = size.x;
    this.height = size.y;
    this.scene = o.scene ? findScene(o.scene) : null;
    this.theme = resolveTheme(o.theme ?? storyboard?.style);
    this.origin = this.scene ? this.scene.start : null;
    this.duration = this.scene ? this.scene.end - this.scene.start : o.duration ?? null;
    this.seed = o.seed ?? hashString(o.scene ?? useScene().name);
    this.handName = o.hand === undefined ? (storyboard?.hand === undefined ? this.theme.hand : storyboard.hand) : o.hand;
    this.handScale = o.handScale ?? 1;
    this.handDebug = !!o.handDebug;
    this.penCfg = defaultPen(this.width, this.height);

    view.fill(this.theme.bg);
    this.world = new Node({
      position: () => {
        const c = this.camera(this.clock());
        return [-c.x * c.zoom, -c.y * c.zoom];
      },
      scale: () => this.camera(this.clock()).zoom,
    });
    if (this.theme.paper === 'grid') {
      this.world.add(new Grid({x: this.width / 2, y: this.height / 2, width: this.width * 3, height: this.height * 3, spacing: 60, stroke: this.theme.paperLine, lineWidth: 1.5}));
    } else if (this.theme.paper === 'ruled') {
      for (let y = 90; y < this.height * 2; y += 72) {
        this.world.add(new Line({points: [[-this.width, y - this.height / 2], [this.width * 2, y - this.height / 2]], stroke: this.theme.paperLine, lineWidth: 2}));
      }
    }
    this.world.add([this.under, this.main, this.top]);
    view.add(this.world);
  }

  // ------------------------------------------------------------------ timing helpers

  /** Seconds on this scene's clock for a storyboard beat. */
  public cue(id: string): number {
    if (!this.scene) throw new Error(`whiteboard: cue("${id}") needs the scene option (a scene id from src/storyboard.json)`);
    return beatTime(this.scene, id) - this.scene.start;
  }
  /** A cue that fires `gap` seconds after another piece has finished. */
  public after(item: Item, gap = 0.1): () => number {
    return () => item.end + gap;
  }
  /** A cue that fires `offset` seconds after another piece has started. */
  public with(item: Item, offset = 0): () => number {
    return () => item.start + offset;
  }
  private resolve(c: Cue): number | null | (() => number) {
    if (c == null) return null;
    if (typeof c === 'string') return this.cue(c);
    return c;
  }
  private value(c: Cue): number {
    const r = this.resolve(c);
    return typeof r === 'function' ? r() : r ?? 0;
  }

  // ------------------------------------------------------------------ building blocks

  private item(kind: Item['kind'], o: Common): Item {
    const id = o.id ?? `${kind}${++this.count}`;
    const item: Item = new Item(id, kind, new Node({opacity: () => item.alpha(this.clock())}));
    (o.layer === 'under' ? this.under : this.main).add(item.node);
    this.items.push(item);
    return item;
  }

  private op(item: Item, p: {kind: Op['kind']; label: string; at: Cue; speed: number; hand: boolean; hideHand?: boolean; duration?: number | null}): Op {
    const op: Op = {id: `${item.id}#${item.ops.length}`, label: p.label, kind: p.kind, at: this.resolve(p.at), duration: p.duration ?? null, speed: p.speed, hand: p.hand, hideHand: p.hideHand, segs: [], start: 0, end: 0, natural: 0, k: 1, delay: 0, rushed: 1};
    item.ops.push(op);
    this.ops.push(op);
    return op;
  }

  private inkSeg(ink: Ink, speed = 1, pause = 0): Seg {
    if (ink.length < 0.5) {
      // a dot: give the pen something to press
      ink.points = [ink.points[0], [ink.points[0][0] + 0.6, ink.points[0][1] + 0.2]];
      ink.cum = cumulative(ink.points);
      ink.length = 0.63;
    }
    return {
      length: ink.length,
      start: ink.points[0],
      end: ink.points[ink.points.length - 1],
      tip: u => {
        const p = pointAt(ink.points, ink.cum, u * ink.length);
        return {x: p[0], y: p[1], lift: 0};
      },
      speed,
      pause,
      t0: 0,
      t1: 0,
    };
  }

  private line(item: Item, ink: Ink, seg: Seg, fadeAfter?: () => number) {
    if (!fadeAfter) item.inks.push(ink);
    item.node.add(
      new Line({
        points: ink.points,
        stroke: ink.color,
        lineWidth: ink.width,
        lineCap: ink.cap,
        lineJoin: ink.join,
        lineDash: ink.dash ?? [],
        end: () => segProgress(seg, this.clock()),
        opacity: () => (this.clock() > seg.t0 ? (fadeAfter ? 1 - smooth((this.clock() - fadeAfter()) / 0.6) : 1) : 0),
      }),
    );
  }

  private fillNode(item: Item, polygons: Pt[][], color: string, alpha: (t: number) => number) {
    const [r, g, b, a] = parseColor(color);
    item.node.add(
      new Path({
        data: polygons.map(p => polylineToPath(p, true)).join(' '),
        fill: () => `rgba(${r},${g},${b},${(a * clamp01(alpha(this.clock()))).toFixed(3)})`,
        opacity: () => (alpha(this.clock()) > 0 ? 1 : 0),
      }),
    );
  }

  private place() {
    return {palette: this.theme.palette, lineWidth: this.theme.lineWidth, wobble: this.theme.wobble, wobbleScale: this.theme.wobbleScale, seed: this.seed};
  }

  // ------------------------------------------------------------------ what goes on the board

  /** A drawing from a sketch SVG (text of the file), drawn stroke by stroke in file order. */
  public sketch(svg: string, o: SketchOptions): Item {
    const item = this.item('sketch', o);
    this.decl.push(() => {
      const all = placeSketch(parseSketch(svg), {...this.place(), x: o.x, y: o.y, width: o.width, ink: o.ink, weight: o.weight, wobble: o.wobble ?? this.theme.wobble});
      const placed = o.only ? all.filter(sh => o.only!.includes(sh.part)) : all;
      if (o.only && !placed.length) throw new Error(`whiteboard: sketch has no part ${o.only.join(', ')}`);
      item.box = sketchBounds(placed);
      const speed = this.theme.drawSpeed * (o.speed ?? 1);
      const seen = new Set<string>();
      let op: Op | null = null, part: string | null = null, noHand = false;
      const penOps: Op[] = [];
      const washes: {part: string; anchor: {seg: Seg | null; start: boolean}}[] = [];
      const partEnd = new Map<string, Seg>();
      let lastSeg: Seg | null = null, firstSeg: Seg | null = null;
      const inked = new Set(placed.filter(sh => sh.inks.length && !sh.wash).map(sh => sh.part));
      let started = false;
      placed.forEach(shape => {
        const isWash = shape.wash || !shape.inks.length;
        // a part's cue belongs to its first pen stroke; a part made only of washes gets the cue itself
        const first = !seen.has(shape.part) && (!isWash || !inked.has(shape.part));
        const cue: Cue = o.drawn ? 0 : first ? o.cues?.[shape.part] ?? (!started ? o.at : null) : null;
        if (isWash) {
          if (!shape.fill) return;
          if (first) seen.add(shape.part);
          if (cue != null && !inked.has(shape.part)) {
            // a wash with its own cue soaks in on that cue
            started = true;
            const wash = this.op(item, {kind: 'wash', label: `${item.id}:${shape.part} wash`, at: cue, speed, hand: false, duration: o.drawn ? 0.001 : 0.7});
            const seg: Seg = {length: 0, start: [0, 0], end: [0, 0], tip: () => ({x: 0, y: 0, lift: 1}), speed: 1, pause: 0, t0: 0, t1: 0};
            wash.segs.push(seg);
            this.fillNode(item, shape.fill.polygons, shape.fill.color, t => smooth((t - seg.t0) / (seg.t1 - seg.t0 || 1)));
          } else {
            // otherwise it soaks in as the lines of its own part are finished (wherever it sits in the file)
            const anchor: {seg: Seg | null; start: boolean} = {seg: lastSeg, start: false};
            washes.push({part: shape.part, anchor});
            this.fillNode(item, shape.fill.polygons, shape.fill.color, t => (anchor.seg ? smooth((t - (anchor.start ? anchor.seg.t0 : anchor.seg.t1 - 0.15)) / 0.7) : 1));
          }
          return;
        }
        started = true;
        if (!op || shape.part !== part || shape.noHand !== noHand || cue != null) {
          op = this.op(item, {kind: 'draw', label: `${item.id}:${shape.part}`, at: cue, speed, hand: !(o.parallel || o.drawn), hideHand: shape.noHand || o.hand === false, duration: o.drawn ? 0.001 : null});
          penOps.push(op);
          part = shape.part;
          noHand = shape.noHand;
        }
        seen.add(shape.part);
        const segs = shape.inks.map((ink, i) => this.inkSeg(ink, shape.speed, i === 0 ? shape.pause : 0));
        if (shape.fill) {
          const last = segs[segs.length - 1];
          this.fillNode(item, shape.fill.polygons, shape.fill.color, t => smooth((segProgress(last, t) - 0.55) / 0.45));
        }
        shape.inks.forEach((ink, i) => {
          op!.segs.push(segs[i]);
          this.line(item, ink, segs[i], shape.guide ? () => item.end + 0.15 : undefined);
        });
        lastSeg = segs[segs.length - 1];
        firstSeg ??= segs[0];
        partEnd.set(shape.part, lastSeg);
      });
      for (const w of washes) {
        const own = partEnd.get(w.part);
        if (own) w.anchor.seg = own;
        else if (!w.anchor.seg && firstSeg) {
          w.anchor.seg = firstSeg;
          w.anchor.start = true;
        }
      }
      if (o.duration != null && !o.drawn) {
        const total = penOps.reduce((n, p) => n + p.segs.reduce((m, s) => m + s.length, 0), 0) || 1;
        for (const p of penOps) p.duration = Math.max(0.1, (o.duration * p.segs.reduce((m, s) => m + s.length, 0)) / total);
      }
    });
    return item;
  }

  /** Strokes from SVG path data given in board coordinates (one stroke per subpath). */
  public draw(d: string | string[], o: DrawOptions = {}): Item {
    const item = this.item('path', o);
    this.decl.push(() => {
      const color = resolveColor(o.color ?? 'var(--text)', this.theme.palette)!;
      const op = this.op(item, {kind: 'draw', label: item.id, at: o.at, speed: this.theme.drawSpeed * (o.speed ?? 1), hand: !o.parallel, hideHand: o.hand === false, duration: o.duration});
      const polys: Pt[][] = [];
      for (const data of Array.isArray(d) ? d : [d]) {
        for (const sub of flattenPath(data, 1.5)) {
          const pts = finish(sub.points, {...this.place(), wobble: o.wobble ?? this.theme.wobble});
          polys.push(pts);
          const ink = makeInk(pts, {color, width: o.lineWidth ?? this.theme.lineWidth, cap: o.cap ?? 'round', join: 'round', dash: o.dash ?? null});
          const seg = this.inkSeg(ink);
          op.segs.push(seg);
          this.line(item, ink, seg);
        }
      }
      if (o.fill && op.segs.length) {
        const last = op.segs[op.segs.length - 1];
        const fill = new Node({});
        item.node.insert(fill, 0);
        const holder = new Item(item.id + '-fill', 'mark', fill);
        this.fillNode(holder, polys, resolveColor(o.fill, this.theme.palette)!, t => smooth((segProgress(last, t) - 0.55) / 0.45));
      }
      item.box = boundsOf(polys);
    });
    return item;
  }

  /** Words written by the pen. Latin text is traced letter by letter; Arabic and display fonts are revealed along the ink. */
  public write(text: string, o: WriteOptions): Item {
    const item = this.item('text', o);
    item.text = text;
    const strokeFont = o.font ?? this.theme.strokeFont;
    let mode = o.mode ?? 'auto';
    if (mode === 'auto') mode = !o.family && strokeFontCovers(text, strokeFont) ? 'stroke' : 'reveal';
    if (mode === 'stroke' && !strokeFontCovers(text, strokeFont)) {
      throw new Error(`whiteboard: "${text.slice(0, 40)}" has letters the single-line font "${strokeFont}" cannot write (Arabic and other joined scripts need mode: 'reveal').`);
    }
    const color = resolveColor(o.color ?? 'var(--text)', this.theme.palette)!;
    const speed = this.theme.writeSpeed * (o.speed ?? 1);
    if (mode === 'stroke') {
      this.decl.push(() => {
        const layout = layoutStrokeText(text, {font: strokeFont, size: o.size, x: o.x, y: o.y, align: o.align, maxWidth: o.maxWidth, lineHeight: o.lineHeight, slant: o.slant, seed: this.seed + this.items.indexOf(item)});
        const width = o.lineWidth ?? Math.max(2.4, Math.min(this.theme.lineWidth * 1.15, o.size * 0.072));
        let op: Op | null = null;
        let word = -1;
        layout.strokes.forEach((pts, i) => {
          const wi = layout.wordStarts.indexOf(i);
          if (wi >= 0) word = wi;
          const cue = wi >= 0 ? o.cues?.[word] : undefined;
          if (!op || cue != null) op = this.op(item, {kind: 'write', label: `${item.id} "${text.slice(0, 24)}"`, at: i === 0 ? cue ?? o.at : cue, speed, hand: !o.parallel, hideHand: o.hand === false});
          const ink = makeInk(finish(pts, {...this.place(), wobble: this.theme.wobble * 0.45, step: 3}), {color, width, cap: 'round', join: 'round', dash: null});
          const seg = this.inkSeg(ink);
          op.segs.push(seg);
          this.line(item, ink, seg);
        });
        if (o.duration != null && item.ops.length === 1) item.ops[0].duration = o.duration;
        item.box = layout.box;
      });
    } else {
      const rtl = o.dir === 'rtl' || (o.dir !== 'ltr' && hasRtl(text));
      const family = o.family ?? (rtl ? this.theme.arabicFont : this.theme.displayFont);
      const weight = o.weight ?? (rtl ? 600 : 700);
      this.fonts.push({spec: fontSpec({family, weight, size: o.size}), text});
      this.decl.push(() => {
        let seg: Seg | null = null;
        const node = new InkText({text, family, weight, size: o.size, color, x: o.x, y: o.y, align: o.align, dir: o.dir, maxWidth: o.maxWidth, lineHeight: o.lineHeight}, () => (seg ? segProgress(seg, this.clock()) : 0));
        const a = node.startPoint(), b = node.endPoint();
        seg = {length: node.length, start: [a.x, a.y], end: [b.x, b.y], tip: u => node.tipAt(u), speed: 1, pause: 0, t0: 0, t1: 0};
        const op = this.op(item, {kind: 'reveal', label: `${item.id} "${text.slice(0, 24)}"`, at: o.at, speed: speed * 0.85, hand: !o.parallel, hideHand: o.hand === false, duration: o.duration});
        op.segs.push(seg);
        item.node.add(node);
        item.box = node.box;
      });
    }
    return item;
  }

  private target(t: Item | Box): Box {
    return t instanceof Item ? t.box : t;
  }

  /** A highlighter swipe behind something (drawn under the lines). */
  /**
   * A formula written by the pen in a stroke font, left to right:
   *   wb.equation('6CO_2 + 6H_2O -> C_6H_{12}O_6 + 6O_2', {x: 960, y: 600, size: 70, align: 'center'})
   * `_x` / `_{xy}` subscript, `^x` / `^{xy}` superscript, `->` a drawn arrow. Everything else is written as is.
   */
  public equation(src: string, o: WriteOptions): Item {
    const item = this.item('text', o);
    item.text = src;
    const font = o.font ?? this.theme.strokeFont;
    const runs: {t: string; k: 'b' | 'sub' | 'sup' | 'arrow'}[] = [];
    for (let i = 0; i < src.length; ) {
      if (src.startsWith('->', i)) {
        runs.push({t: '', k: 'arrow'});
        i += 2;
        continue;
      }
      const c = src[i];
      if ((c === '_' || c === '^') && i + 1 < src.length) {
        let t: string;
        if (src[i + 1] === '{') {
          const j = src.indexOf('}', i + 2);
          t = src.slice(i + 2, j < 0 ? undefined : j);
          i = j < 0 ? src.length : j + 1;
        } else {
          t = src[i + 1];
          i += 2;
        }
        runs.push({t, k: c === '_' ? 'sub' : 'sup'});
        continue;
      }
      const last = runs[runs.length - 1];
      if (last && last.k === 'b') last.t += c;
      else runs.push({t: c, k: 'b'});
      i++;
    }
    for (const r of runs) if (r.t.trim() && !strokeFontCovers(r.t.replace(/\s/g, ''), font)) throw new Error(`whiteboard: equation "${src}": the stroke font "${font}" cannot write "${r.t}"`);
    const color = resolveColor(o.color ?? 'var(--text)', this.theme.palette)!;
    const speed = this.theme.writeSpeed * (o.speed ?? 1);
    this.decl.push(() => {
      const size = o.size, small = size * 0.62, space = size * 0.3;
      const measure = (t: string, sz: number) => (t.trim() ? layoutStrokeText(t.trim(), {font, size: sz, x: 0, y: 0}).box.w : 0);
      const pads = (t: string) => [(t.length - t.trimStart().length) * space, (t.length - t.trimEnd().length) * space];
      const adv = runs.map(r => {
        if (r.k === 'arrow') return size * 1.5;
        const [l, rr] = pads(r.t);
        return l + measure(r.t, r.k === 'b' ? size : small) + rr + (r.k === 'b' ? size * 0.07 : size * 0.13);
      });
      const total = adv.reduce((m, v) => m + v, 0);
      let x = o.align === 'center' ? o.x - total / 2 : o.align === 'right' ? o.x - total : o.x;
      const op = this.op(item, {kind: 'write', label: `${item.id} "${src.slice(0, 24)}"`, at: o.at, speed, hand: !o.parallel, hideHand: o.hand === false, duration: o.duration});
      const width = o.lineWidth ?? Math.max(2.4, Math.min(this.theme.lineWidth * 1.15, size * 0.072));
      let box: Box | null = null;
      runs.forEach((r, i) => {
        let strokes: Pt[][] = [];
        if (r.k === 'arrow') {
          const y = o.y - size * 0.3, x0 = x + size * 0.25, x1 = x + adv[i] - size * 0.25;
          strokes = [[[x0, y], [x1, y]], [[x1 - size * 0.22, y - size * 0.16], [x1, y], [x1 - size * 0.22, y + size * 0.16]]];
          box = unionBox(box, {x: x0, y: y - size * 0.16, w: x1 - x0, h: size * 0.32});
        } else if (r.t.trim()) {
          const sz = r.k === 'b' ? size : small;
          const dy = r.k === 'sub' ? size * 0.2 : r.k === 'sup' ? -size * 0.42 : 0;
          const L = layoutStrokeText(r.t.trim(), {font, size: sz, x: x + pads(r.t)[0], y: o.y + dy, seed: this.seed + i, slant: o.slant});
          strokes = L.strokes;
          box = unionBox(box, L.box);
        }
        for (const pts of strokes) {
          const ink = makeInk(finish(pts, {...this.place(), wobble: this.theme.wobble * 0.45, step: 3}), {color, width: r.k === 'b' || r.k === 'arrow' ? width : width * 0.8, cap: 'round', join: 'round', dash: null});
          const seg = this.inkSeg(ink);
          op.segs.push(seg);
          this.line(item, ink, seg);
        }
        x += adv[i];
      });
      item.box = box ?? {x: o.x, y: o.y, w: 0, h: 0};
    });
    return item;
  }

  public highlight(target: Item | Box, o: DrawOptions & {rtl?: boolean} = {}): Item {
    const item = this.item('mark', {...o, layer: 'under'});
    this.decl.push(() => {
      const b = this.target(target);
      const y = b.y + b.h * 0.55, x0 = b.x - b.h * 0.1, x1 = b.x + b.w + b.h * 0.1;
      const pts = finish(o.rtl ? [[x1, y - 3], [x0, y + 3]] : [[x0, y + 3], [x1, y - 3]], this.place());
      const color = withAlpha(resolveColor(o.color ?? 'var(--accent-2)', this.theme.palette)!, 0.42);
      const ink = makeInk(pts, {color, width: o.lineWidth ?? b.h * 1.05, cap: 'butt', join: 'round', dash: null});
      const op = this.op(item, {kind: 'draw', label: `${item.id} highlight`, at: o.at, speed: this.theme.drawSpeed * 1.4 * (o.speed ?? 1), hand: !o.parallel, hideHand: o.hand === false, duration: o.duration});
      const seg = this.inkSeg(ink);
      op.segs.push(seg);
      this.line(item, ink, seg);
      item.box = boundsOf([pts], b.h / 2);
    });
    return item;
  }
  public underline(target: Item | Box, o: DrawOptions & {double?: boolean; rtl?: boolean; gap?: number} = {}): Item {
    return this.lazyPath(() => underlinePath(this.target(target), o.gap ?? 12, o.double, o.rtl), o);
  }
  /** Cross something out with one line through its middle. */
  public strike(target: Item | Box, o: DrawOptions = {}): Item {
    return this.lazyPath(() => {
      const b = this.target(target), y = b.y + b.h * 0.52;
      return `M${b.x - 22} ${y + 8} C${b.x + b.w * 0.3} ${y - 12} ${b.x + b.w * 0.7} ${y + 12} ${b.x + b.w + 24} ${y - 8}`;
    }, o);
  }
  public frame(target: Item | Box, o: DrawOptions & {pad?: number; radius?: number} = {}): Item {
    return this.lazyPath(() => framePath(this.target(target), o.pad, o.radius), o);
  }
  public ring(target: Item | Box, o: DrawOptions & {pad?: number; round?: boolean} = {}): Item {
    return this.lazyPath(() => ringPath(this.target(target), o.pad, o.round), o);
  }
  public arrow(from: Pt, to: Pt, o: DrawOptions & {bend?: number; head?: number} = {}): Item {
    return this.draw(arrowPath(from, to, o.bend, o.head), o);
  }
  private lazyPath(make: () => string, o: DrawOptions): Item {
    // the path depends on another piece's box, which exists only once that piece is built
    const item = this.item('mark', o);
    this.decl.push(() => {
      const color = resolveColor(o.color ?? 'var(--accent-0)', this.theme.palette)!;
      const op = this.op(item, {kind: 'draw', label: item.id, at: o.at, speed: this.theme.drawSpeed * (o.speed ?? 1), hand: !o.parallel, hideHand: o.hand === false, duration: o.duration});
      const polys: Pt[][] = [];
      for (const sub of flattenPath(make(), 1.5)) {
        const pts = finish(sub.points, {...this.place(), wobble: o.wobble ?? this.theme.wobble});
        polys.push(pts);
        const ink = makeInk(pts, {color, width: o.lineWidth ?? this.theme.lineWidth, cap: 'round', join: 'round', dash: o.dash ?? null});
        const seg = this.inkSeg(ink);
        op.segs.push(seg);
        this.line(item, ink, seg);
      }
      item.box = boundsOf(polys);
    });
    return item;
  }

  /**
   * Erase a piece: the hand scrubs back and forth across it and the ink fades under the strokes.
   * Declare it in time order like any pen piece; draw the replacement after it (erase and redraw).
   * The eraser is the same pen hand (one picture); this is a scrub, not a real eraser.
   */
  public erase(target: Item | Item[], o: {at: Cue; duration?: number; rows?: number}): Item {
    const item = this.item('mark', {at: o.at});
    const targets = Array.isArray(target) ? target : [target];
    this.decl.push(() => {
      const b = targets.reduce<Box | null>((u, t) => unionBox(u, t.box), null) ?? {x: 0, y: 0, w: 0, h: 0};
      const rows = o.rows ?? Math.max(2, Math.min(6, Math.round(b.h / 80)));
      const pts: Pt[] = [];
      for (let r = 0; r <= rows; r++) {
        const y = b.y + (b.h * r) / rows;
        const left: Pt = [b.x - 10, y + 12], right: Pt = [b.x + b.w + 10, y - 12];
        pts.push(...(r % 2 ? [right, left] : [left, right]));
      }
      const ink = makeInk(pts, {color: 'transparent', width: 1, cap: 'round', join: 'round', dash: null});
      const op = this.op(item, {kind: 'draw', label: `${item.id}: erase ${targets.map(t => t.id).join(', ')}`, at: o.at, speed: this.theme.drawSpeed * 2, hand: true, duration: o.duration ?? 0.9});
      const seg = this.inkSeg(ink);
      op.segs.push(seg);
      this.scrubs.add(op); // a wipe is faster than drawing: no hand-speed check
      this.late.push(() => {
        for (const t of targets) {
          t.keys.push({at: seg.t0, dur: Math.max(0.2, seg.t1 - seg.t0), to: 0});
          t.keys.sort((x, y) => x.at - y.at);
        }
      });
    });
    return item;
  }

  /**
   * Put any node on the board under the pen: the stock hand sweeps back and forth across `box` and the
   * node appears exactly where the pen has passed, as if the hand painted it in. Used for pictures (raster
   * or SVG), coloured areas, light and shadow, so that nothing arrives on the board without the hand.
   * `origin` maps board coordinates to the node's own (its centre, when the node is positioned there).
   * The sweep is planned so the hand never moves faster than a hand: the band widens to fit `duration`.
   */
  public penReveal(target: Node, box: Box, o: {at?: Cue; duration?: number; band?: number; origin?: Pt; label?: string; id?: string} = {}): Item {
    const item = this.item('mark', {at: o.at, id: o.id});
    this.decl.push(() => {
      const W = Math.max(1, box.w), H = Math.max(1, box.h);
      const cap = this.penCfg.maxSpeed * 0.8;
      let band = o.band ?? Math.min(160, Math.max(40, H / 6));
      if (o.duration) band = Math.max(band, Math.min(H, (W * H) / (cap * o.duration * 0.85)));
      const rows = Math.max(1, Math.round(H / band));
      band = H / rows;
      const pts: Pt[] = [];
      for (let r = 0; r < rows; r++) {
        const y = box.y + band * (r + 0.5);
        const a: Pt = [box.x - band * 0.15, y + band * 0.1], b: Pt = [box.x + W + band * 0.15, y - band * 0.1];
        pts.push(...(r % 2 ? [b, a] : [a, b]));
      }
      const ink = makeInk(finish(pts, {...this.place(), wobble: this.theme.wobble * 2.5, step: 14}), {color: 'transparent', width: 1, cap: 'round', join: 'round', dash: null});
      const op = this.op(item, {kind: 'draw', label: o.label ?? `${item.id}: painted in by the pen`, at: o.at, speed: this.theme.drawSpeed * 2.2, hand: true, duration: o.duration ?? null});
      const seg = this.inkSeg(ink);
      op.segs.push(seg);
      const org = o.origin ?? [0, 0];
      target.cache(true);
      target.add(
        new Line({
          points: ink.points.map(p => [p[0] - org[0], p[1] - org[1]] as Pt),
          stroke: '#ffffff',
          lineWidth: band * 1.5,
          lineCap: 'round',
          lineJoin: 'round',
          compositeOperation: 'destination-in',
          end: () => segProgress(seg, this.clock()),
        }),
      );
      item.box = {x: box.x, y: box.y, w: W, h: H};
    });
    return item;
  }

  /** Hold a node on the board as a piece of its own (so it keeps its place in the drawing order). */
  public adopt(node: Node, o: {id?: string; box?: Box} = {}): Item {
    const item = this.item('mark', {id: o.id});
    item.node.add(node);
    if (o.box) item.box = o.box;
    return item;
  }

  /**
   * A picture drawn by the hand. For an SVG, the pen first traces the outline of every shape in ink
   * (`trace`: the SVG text), then paints the picture in under the pen and the tracing lines fade into it.
   * A raster image (PNG, WebP, JPG) is painted in under the pen directly.
   */
  public image(url: string, o: {x: number; y: number; width: number; height: number; at?: Cue; duration?: number; trace?: string; traceDuration?: number; keepLines?: boolean; band?: number; id?: string}): Item {
    const box: Box = {x: o.x, y: o.y, w: o.width, h: o.height};
    // the holder sits on the picture's centre, so moving or scaling it later turns the picture about its centre
    const c: Pt = [o.x + o.width / 2, o.y + o.height / 2];
    const holder = new Node({cache: true, position: c});
    holder.add(new Img({src: url, width: o.width, height: o.height}));
    const pic = this.adopt(holder, {id: o.id, box});
    let lines: Item | null = null;
    if (o.trace) lines = this.sketch(outlineOnly(o.trace), {x: o.x, y: o.y, width: o.width, at: o.at, duration: o.traceDuration, weight: 0.8});
    const paint = this.penReveal(holder, box, {at: lines ? null : o.at, duration: o.duration, band: o.band, origin: c, label: `${pic.id}: picture painted in by the pen`});
    // the picture item shares the reveal's timing (ops exist once the declarations have run)
    this.decl.push(() => pic.ops.push(...paint.ops));
    if (lines && !o.keepLines) this.fade(lines, {at: () => paint.end + 0.05, duration: 0.6, to: 0});
    // the tracing lines sit above the picture while it is painted in
    pic.extras = lines ? [lines, paint] : [paint];
    return pic;
  }

  /** Fade pieces out (or to any opacity). `targets` 'all' means everything declared so far. */
  public fade(targets: Item | Item[] | 'all', o: {at: Cue; duration?: number; to?: number}): void {
    this.decl.push(() => {
      const list = targets === 'all' ? this.items.slice() : Array.isArray(targets) ? targets : [targets];
      this.late.push(() => {
        const at = this.value(o.at);
        for (const it of list) {
          it.keys.push({at, dur: o.duration ?? 0.5, to: o.to ?? 0});
          it.keys.sort((a, b) => a.at - b.at);
        }
      });
    });
  }
  private readonly late: (() => void)[] = [];
  private readonly scrubs = new Set<Op>();

  /**
   * The lines of one piece flow into the lines of another: the old drawing transforms into the new one.
   * Declare both pieces first; morph takes over the timing of `to` (the pen does not draw it). Strokes
   * are paired in drawing order; extra strokes on either side split from / merge into their neighbours.
   */
  public morph(from: Item, to: Item, o: {at: Cue; duration?: number}): void {
    this.decl.push(() => {
      const dur = o.duration ?? 1.2;
      const holder = new Node({});
      this.main.add(holder);
      const n = Math.max(from.inks.length, to.inks.length);
      const N = 48;
      const sample = (ink: Ink) => Array.from({length: N}, (_, i) => pointAt(ink.points, ink.cum, (i / (N - 1)) * ink.length));
      let t0 = 0;
      const when = () => this.value(o.at);
      const u = () => easeInOut((this.clock() - t0) / dur);
      for (let i = 0; i < n; i++) {
        const a = from.inks[i % from.inks.length], b = to.inks[i % to.inks.length];
        if (!a || !b) continue;
        const A = sample(a), B = sample(b);
        const ca = parseColor(a.color), cb = parseColor(b.color);
        holder.add(
          new Line({
            points: () => {
              const k = u();
              return A.map((p, j) => [lerp(p[0], B[j][0], k), lerp(p[1], B[j][1], k)] as Pt);
            },
            stroke: () => {
              const k = u();
              return `rgba(${Math.round(lerp(ca[0], cb[0], k))},${Math.round(lerp(ca[1], cb[1], k))},${Math.round(lerp(ca[2], cb[2], k))},${lerp(ca[3], cb[3], k).toFixed(3)})`;
            },
            lineWidth: () => lerp(a.width, b.width, u()),
            lineCap: 'round',
            lineJoin: 'round',
            opacity: () => (this.clock() >= t0 && this.clock() < t0 + dur + 0.12 ? 1 : 0),
          }),
        );
      }
      // the target is not drawn by the pen: it is already complete (but invisible) and fades in as the morph lands
      for (const op of to.ops) {
        op.hand = false;
        op.at = 0;
        op.duration = 0.001;
      }
      to.keys.push({at: -1, dur: 0.001, to: 0});
      this.late.push(() => {
        t0 = when();
        from.keys.push({at: t0, dur: 0.3, to: 0});
        from.keys.sort((x, y) => x.at - y.at);
        to.keys.push({at: t0 + dur - 0.25, dur: 0.4, to: 1});
        to.keys.sort((x, y) => x.at - y.at);
      });
    });
  }

  /** Move the camera: centre the frame on a board point and/or zoom. Runs on the scene clock. */
  public look(o: {at: Cue; duration?: number; x?: number; y?: number; zoom?: number}): void {
    this.late.push(() => {
      this.cam.push({at: this.value(o.at), dur: o.duration ?? 1, x: o.x, y: o.y, zoom: o.zoom});
      this.cam.sort((a, b) => a.at - b.at);
    });
  }
  private camera(t: number) {
    const c = {x: this.width / 2, y: this.height / 2, zoom: 1};
    for (const k of this.cam) {
      if (t <= k.at) break;
      const u = t >= k.at + k.dur ? 1 : easeInOut((t - k.at) / k.dur);
      c.x = lerp(c.x, k.x ?? c.x, u);
      c.y = lerp(c.y, k.y ?? c.y, u);
      c.zoom = Math.exp(lerp(Math.log(c.zoom), Math.log(k.zoom ?? c.zoom), u));
    }
    return c;
  }

  /** Run any Motion Canvas animation when the scene clock reaches a cue. */
  public at(t: Cue, make: () => ThreadGenerator): void {
    this.timers.push({t, make, done: false});
  }

  // ------------------------------------------------------------------ running

  /** Load what the board needs (fonts), build the nodes and schedule the pen. Called by play(). */
  public async prepare(): Promise<void> {
    await Promise.all(
      this.fonts.map(async f => {
        try {
          await document.fonts.load(f.spec, f.text);
        } catch {
          /* reported below */
        }
        if (!document.fonts.check(f.spec, f.text)) this.warnings.push(`font not loaded, a fallback will be used: ${f.spec} (add its CSS import to src/fonts.ts)`);
      }),
    );
  }

  private build() {
    this.built = true;
    for (const d of this.decl) d();
    let hand: Hand | null = null;
    if (this.handName) {
      hand = new Hand({name: this.handName, width: this.width, height: this.height, scale: this.handScale, pen: t => this.pen(t), clock: this.clock, debug: this.handDebug});
      if (hand.trail) this.top.add(hand.trail);
      this.top.add(hand.node);
      this.penCfg.handAbove = hand.above;
    }
    schedule(this.ops, this.penCfg);
    for (const l of this.late) l();
    this.pen = penTimeline(this.ops, this.penCfg);
    this.report();
  }

  /** The end of the last stroke, in scene seconds. */
  public get inkEnd() {
    return this.ops.reduce((n, o) => Math.max(n, o.end), 0);
  }

  /**
   * Run the scene clock. With no argument it runs to the end of the scene (the storyboard length, or
   * the last stroke plus a short hold). Pass a time to stop there and do something else in between.
   */
  public *play(until?: Cue): ThreadGenerator {
    if (!this.built) {
      yield this.prepare();
      this.build();
    }
    const playback = usePlayback();
    if (this.origin == null) this.origin = playback.time;
    const end = until != null ? this.value(until) : this.duration ?? this.inkEnd + 1.1;
    const frame = playback.framesToSeconds(1);
    for (;;) {
      const t = playback.time - this.origin;
      this.clock(Math.min(t, end));
      for (const timer of this.timers) {
        if (!timer.done && t >= this.value(timer.t)) {
          timer.done = true;
          yield timer.make();
        }
      }
      if (t >= end - frame * 0.5) break;
      yield;
    }
  }

  // ------------------------------------------------------------------ what the pen really does (for scripts/validate)

  private report() {
    const frame: Box = {x: 0, y: 0, w: this.width, h: this.height};
    const sceneEnd = this.duration;
    const margin = 20;
    let lastAt = -Infinity;
    for (const op of this.ops) {
      const ink = op.segs.reduce((n, s) => n + s.length, 0);
      const drawn = op.segs.reduce((n, s) => n + (s.t1 - s.t0), 0);
      if (op.delay > 0.3) this.warnings.push(`${op.label}: starts ${op.delay.toFixed(2)}s late (the pen was still busy with the piece before it)`);
      if (op.rushed > 1.7) this.warnings.push(`${op.label}: rushed ×${op.rushed.toFixed(1)} because the next cue came early`);
      if (op.hand && !this.scrubs.has(op) && drawn > 0 && ink / drawn > this.penCfg.maxSpeed * 1.05) this.warnings.push(`${op.label}: pen speed ${Math.round(ink / drawn)} px/s is faster than a hand (give it more time or simplify)`);
      if (sceneEnd != null && op.end > sceneEnd + 0.02) this.warnings.push(`${op.label}: still drawing when the scene ends (${op.end.toFixed(2)}s > ${sceneEnd.toFixed(2)}s)`);
      if (op.hand && op.start < lastAt - 0.01) this.warnings.push(`${op.label}: declared after a later piece; declare pen pieces in time order`);
      if (op.hand) lastAt = op.start;
    }
    // a hand that is still on the board when the scene ends is frozen into the transition
    const lastPen = this.ops.filter(o => o.hand && !o.hideHand && o.segs.length).pop();
    if (sceneEnd != null && lastPen && lastPen.end <= sceneEnd && sceneEnd - lastPen.end < this.penCfg.exit + 0.12) {
      this.warnings.push(`${lastPen.label}: the hand has no time to leave before the scene ends (${(sceneEnd - lastPen.end).toFixed(2)}s left, it needs ${(this.penCfg.exit + 0.12).toFixed(2)}s)`);
    }
    const moves = this.cam.length > 0;
    for (const it of this.items) {
      if (!it.box.w && !it.box.h) continue;
      const out = it.box.x < frame.x + margin || it.box.y < frame.y + margin || it.box.x + it.box.w > frame.w - margin || it.box.y + it.box.h > frame.h - margin;
      if (out && !moves && it.kind !== 'mark') this.warnings.push(`${it.id}${it.text ? ` "${it.text.slice(0, 24)}"` : ''}: reaches outside the frame (box ${Math.round(it.box.x)},${Math.round(it.box.y)} ${Math.round(it.box.w)}×${Math.round(it.box.h)})`);
    }
    const texts = this.items.filter(i => i.kind === 'text');
    const alive = (a: Item, b: Item) => {
      // two pieces only collide if they are on the board at the same time
      const gone = (i: Item) => i.keys.find(k => k.to === 0)?.at ?? Infinity;
      return a.start < gone(b) && b.start < gone(a);
    };
    for (let i = 0; i < texts.length; i++) {
      for (let j = i + 1; j < texts.length; j++) {
        const a = texts[i].box, b = texts[j].box;
        const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (w > 4 && h > 4 && w * h > 0.12 * Math.min(a.w * a.h, b.w * b.h) && alive(texts[i], texts[j])) this.warnings.push(`text on text: "${texts[i].text?.slice(0, 20)}" overlaps "${texts[j].text?.slice(0, 20)}"`);
      }
    }
    for (const t of texts) {
      let hits = 0;
      const b = {x: t.box.x + 4, y: t.box.y + 4, w: t.box.w - 8, h: t.box.h - 8};
      for (const other of this.items) {
        if (other === t || other.kind === 'text' || other.kind === 'mark' || !alive(t, other)) continue;
        for (const ink of other.inks) for (const p of ink.points) if (p[0] > b.x && p[0] < b.x + b.w && p[1] > b.y && p[1] < b.y + b.h) hits++;
      }
      if (hits > 14) this.warnings.push(`"${t.text?.slice(0, 24)}": drawn lines run through this text (${hits} stroke points inside its box)`);
    }
    let all: Box | null = null;
    for (const it of this.items) if (it.box.w || it.box.h) all = unionBox(all, it.box);
    const entry = {
      scene: useScene().name,
      storyboard: this.scene?.id ?? null,
      origin: this.origin,
      duration: this.duration,
      inkEnd: +this.inkEnd.toFixed(3),
      size: [this.width, this.height],
      theme: this.theme.name,
      hand: this.handName,
      content: all,
      ops: this.ops.map(op => {
        const ink = op.segs.reduce((n, s) => n + s.length, 0);
        const drawn = op.segs.reduce((n, s) => n + (s.t1 - s.t0), 0);
        const want = typeof op.at === 'function' ? null : op.at;
        return {id: op.id, label: op.label, kind: op.kind, hand: op.hand && !op.hideHand, cue: want, start: +op.start.toFixed(3), end: +op.end.toFixed(3), delay: +op.delay.toFixed(3), rushed: +op.rushed.toFixed(2), strokes: op.segs.length, lengthPx: Math.round(ink), speed: drawn ? Math.round(ink / drawn) : 0, times: op.hand ? op.segs.map(s => [+s.t0.toFixed(3), +s.t1.toFixed(3)]) : undefined};
      }),
      items: this.items.map(it => ({id: it.id, kind: it.kind, text: it.text, box: {x: Math.round(it.box.x), y: Math.round(it.box.y), w: Math.round(it.box.w), h: Math.round(it.box.h)}, start: +it.start.toFixed(3), end: +it.end.toFixed(3)})),
      warnings: this.warnings.slice(),
    };
    const w = window as unknown as {__wbReports?: Record<string, unknown>};
    (w.__wbReports ??= {})[entry.scene] = entry;
  }
}

/** An SVG reduced to the outlines of its shapes in ink: what the pen traces before painting a picture in. */
export function outlineOnly(svgText: string): string {
  const doc = new DOMParser().parseFromString(svgText.replace(/(\sdata-[\w-]+)(?=[\s/>])/g, '$1=""'), 'image/svg+xml');
  const root = doc.documentElement;
  for (const el of Array.from(root.querySelectorAll('defs, filter, linearGradient, radialGradient, text, image'))) el.remove();
  for (const el of Array.from(root.querySelectorAll('*'))) {
    el.removeAttribute('data-wash');
    el.removeAttribute('data-hatch');
    el.removeAttribute('data-scribble');
    el.removeAttribute('filter');
    el.removeAttribute('style');
    if (['path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line'].includes(el.localName)) {
      el.setAttribute('fill', 'none');
      el.setAttribute('stroke', 'var(--text)');
      // no width of its own: the theme's line weight applies, whatever the picture's size
      el.removeAttribute('stroke-width');
    }
  }
  root.setAttribute('fill', 'none');
  root.removeAttribute('stroke-width');
  return new XMLSerializer().serializeToString(root);
}
