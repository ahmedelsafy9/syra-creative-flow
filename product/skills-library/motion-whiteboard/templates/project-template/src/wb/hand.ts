/**
 * The drawing hand. Motion Canvas does not make a hand: this is an image (a photo cut-out or an
 * illustration) whose pen tip is pinned to the stroke being drawn, turned the way a forearm pivots
 * from the elbow, leaned a little into its movement, and lifted between strokes.
 *
 * A hand is a folder in assets/hands/<name>/ with a hand.json manifest (see references/hand-drawn-animation.md
 * and scripts/prepare-hand.mjs, which builds one from a photo).
 */
import {Circle, Img, Line, Node, Rect} from '@motion-canvas/2d';
import type {PenState} from './schedule';

export interface HandPose {
  src: string;
  /** image size in px */
  size: [number, number];
  /** the pen tip inside the image, px from its top-left corner */
  tip: [number, number];
}

export interface HandManifest {
  name: string;
  /** "draw" is required. "lift" (optional) is shown while the pen is off the board. */
  poses: {draw: HandPose; lift?: HandPose};
  /** size on a 1920×1080 board, relative to the image's own pixels */
  scale: number;
  /** resting rotation in degrees (positive = clockwise) */
  rotation: number;
  /** how strongly the hand turns as it moves across the board (0 = never, 1 = like a real forearm) */
  swing: number;
  /** extra degrees of lean into fast horizontal movement */
  lean: number;
  /** soft shadow on the board, or false when the image already carries one */
  shadow: false | {color: string; blur: number; offset: [number, number]};
  /** how far above the tip the image reaches at rest (px on the board), for leaving the frame */
  above?: number;
  credit?: string;
}

const manifests = import.meta.glob('/assets/hands/*/hand.json', {eager: true, import: 'default'}) as Record<string, HandManifest>;
const images = import.meta.glob('/assets/hands/*/*.{png,webp,svg,jpg}', {eager: true, query: '?url', import: 'default'}) as Record<string, string>;

export function listHands() {
  return Object.keys(manifests).map(k => k.split('/').slice(-2)[0]);
}

export function loadHand(name: string): {manifest: HandManifest; url: (pose: HandPose) => string} {
  const key = Object.keys(manifests).find(k => k.split('/').slice(-2)[0] === name);
  if (!key) throw new Error(`whiteboard: no hand "${name}" in assets/hands. Available: ${listHands().join(', ') || '(none)'}`);
  const dir = key.slice(0, key.lastIndexOf('/') + 1);
  return {
    manifest: manifests[key],
    url: pose => {
      const u = images[dir + pose.src];
      if (!u) throw new Error(`whiteboard: hand "${name}" lists ${pose.src} but the file is missing in ${dir}`);
      return u;
    },
  };
}

export interface HandOptions {
  name: string;
  width: number;
  height: number;
  /** extra size factor on top of the manifest's */
  scale?: number;
  pen: (t: number) => PenState;
  clock: () => number;
  /** calibration overlay: picture bounds, pen-tip anchor (= rotation origin) and a trail of recent tip positions */
  debug?: boolean;
}

export class Hand {
  public readonly node: Node;
  public readonly manifest: HandManifest;
  public readonly above: number;

  public constructor(o: HandOptions) {
    const {manifest, url} = loadHand(o.name);
    this.manifest = manifest;
    const k = manifest.scale * (o.scale ?? 1) * (o.width / 1920);
    const draw = manifest.poses.draw;
    this.above = manifest.above ?? Math.hypot(draw.size[0], draw.size[1]) * 0.45 * k;

    const elbow: [number, number] = [o.width * 1.26, o.height * 1.65];
    const ref = Math.atan2(o.height / 2 - elbow[1], o.width / 2 - elbow[0]);
    const state = () => o.pen(o.clock());
    const angle = () => {
      const s = state();
      let a = manifest.rotation;
      const cur = Math.atan2(s.y - elbow[1], s.x - elbow[0]);
      a += Math.max(-18, Math.min(18, (((cur - ref) * 180) / Math.PI) * manifest.swing));
      if (manifest.lean) {
        // lean into the movement: average horizontal speed over the last moments, so it never twitches
        const t = o.clock();
        let vx = 0, n = 0;
        for (let i = 0; i < 4; i++) {
          const p = o.pen(t - i * 0.04), q = o.pen(t - i * 0.04 - 0.08);
          if (p.visible && q.visible) {
            vx += (p.x - q.x) / 0.08;
            n++;
          }
        }
        if (n) a += manifest.lean * Math.tanh(vx / n / 1100);
      }
      return a;
    };

    const pose = (p: HandPose, alpha: () => number) =>
      new Img({
        src: url(p),
        width: p.size[0],
        height: p.size[1],
        offset: [(p.tip[0] / p.size[0]) * 2 - 1, (p.tip[1] / p.size[1]) * 2 - 1],
        opacity: alpha,
        ...(manifest.shadow
          ? {
              shadowColor: manifest.shadow.color,
              shadowBlur: () => manifest.shadow && manifest.shadow.blur * (1 + 0.6 * state().lift),
              shadowOffset: () => {
                const sh = manifest.shadow as {offset: [number, number]};
                const l = 1 + 0.9 * state().lift;
                return [sh.offset[0] * l, sh.offset[1] * l] as [number, number];
              },
            }
          : {}),
      });

    this.node = new Node({
      position: () => {
        const s = state();
        // a lifted pen rises off the board: the tip moves up and a little toward the hand
        return [s.x + s.lift * 5 * k * 3, s.y - s.lift * 9 * k * 3];
      },
      rotation: angle,
      scale: () => k * (1 + 0.025 * state().lift),
      opacity: () => (state().visible ? 1 : 0),
    });
    const lift = manifest.poses.lift;
    this.node.add(pose(draw, () => (lift ? 1 - Math.min(1, state().lift * 1.6) : 1)));
    if (lift) this.node.add(pose(lift, () => Math.min(1, state().lift * 1.6)));
    if (o.debug) {
      const red = '#E5352B', px = 1 / k;
      const off: [number, number] = [(draw.tip[0] / draw.size[0]) * 2 - 1, (draw.tip[1] / draw.size[1]) * 2 - 1];
      this.node.add(new Rect({width: draw.size[0], height: draw.size[1], offset: off, stroke: red, lineWidth: 3 * px, lineDash: [14 * px, 10 * px]}));
      this.node.add(new Line({points: [[-46 * px, 0], [46 * px, 0]], stroke: red, lineWidth: 2.5 * px}));
      this.node.add(new Line({points: [[0, -46 * px], [0, 46 * px]], stroke: red, lineWidth: 2.5 * px}));
      this.node.add(new Circle({size: 18 * px, stroke: red, lineWidth: 2.5 * px}));
      this.trail = new Line({
        stroke: '#1F7A6E',
        lineWidth: 3,
        lineDash: [6, 6],
        points: () => {
          const t = o.clock(), pts: [number, number][] = [];
          for (let i = 0; i < 40; i++) {
            const p = o.pen(t - i * 0.02);
            if (p.visible) pts.push([p.x, p.y]);
          }
          return pts.length > 1 ? pts : [[0, 0], [0, 0]];
        },
        opacity: () => (state().visible ? 0.9 : 0),
      });
    }
  }
  /** debug only: the recent path of the pen tip, in board coordinates (add it under the hand) */
  public trail: Line | null = null;
}
