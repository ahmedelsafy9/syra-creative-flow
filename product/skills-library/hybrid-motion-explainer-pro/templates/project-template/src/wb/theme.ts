/**
 * Art direction presets. A theme is the whole look of a video: paper, ink, accents, line weight,
 * how much the hand wobbles, how fast it draws, which fonts it writes with and which hand holds the pen.
 * Pick one per video (storyboard.json -> "style") and override single fields when needed.
 */
import type {Palette} from './sketch';

export interface Theme {
  name: string;
  /** paper colour */
  bg: string;
  /** text = ink, muted = pencil grey, surface = paper-coloured fills, accent-0..4 = marker colours */
  palette: Palette;
  /** default stroke width in board px (1920×1080 board) */
  lineWidth: number;
  /** how far lines bend, px. 0 = ruler straight */
  wobble: number;
  /** size of the bends, px */
  wobbleScale: number;
  /** calm hand speeds, px per second */
  drawSpeed: number;
  writeSpeed: number;
  paper: 'plain' | 'grid' | 'ruled';
  paperLine: string;
  /** single-line font for real handwriting: hand | print | script | tech */
  strokeFont: string;
  /** CSS families for reveal-mode writing (must be loaded in src/fonts.ts) */
  displayFont: string;
  arabicFont: string;
  /** folder name under assets/hands. `stock` is the user's own photo hand with its fountain pen: always the default */
  hand: string;
}

const base: Theme = {
  name: 'editorial',
  bg: '#FBFAF6',
  palette: {
    text: '#1B1B1F',
    muted: '#9B9A94',
    surface: '#FBFAF6',
    bg: '#FBFAF6',
    stroke: '#E6E3DA',
    'accent-0': '#D9532B',
    'accent-1': '#1F7A6E',
    'accent-2': '#E3A72F',
    'accent-3': '#3B4BA0',
    'accent-4': '#F2C9B8',
  },
  lineWidth: 5,
  wobble: 1.5,
  wobbleScale: 130,
  drawSpeed: 1150,
  writeSpeed: 900,
  paper: 'plain',
  paperLine: '#E9E6DC',
  strokeFont: 'hand',
  displayFont: 'Caveat',
  arabicFont: 'Playpen Sans Arabic',
  hand: 'stock',
};

export const themes: Record<string, Theme> = {
  /** Premium editorial illustration: warm paper, confident black line, a few rich accents. The default. */
  editorial: base,
  /** Minimalist whiteboard: pure white, one thick marker, a single red accent. */
  minimal: {
    ...base,
    name: 'minimal',
    bg: '#FFFFFF',
    palette: {...base.palette, text: '#111111', surface: '#FFFFFF', bg: '#FFFFFF', muted: '#A8A8A8', 'accent-0': '#E5352B', 'accent-1': '#111111', 'accent-2': '#E5352B', 'accent-3': '#111111', 'accent-4': '#FFE1DE'},
    lineWidth: 6,
    wobble: 1,
    strokeFont: 'print',
    displayFont: 'Architects Daughter',
  },
  /** Detailed black ink with saturated colour accents. */
  ink: {
    ...base,
    name: 'ink',
    bg: '#FFFFFF',
    palette: {...base.palette, text: '#0E0E10', surface: '#FFFFFF', bg: '#FFFFFF', 'accent-0': '#E4002B', 'accent-1': '#0077B6', 'accent-2': '#FFB703', 'accent-3': '#7B2D8E', 'accent-4': '#D8F3DC'},
    lineWidth: 4,
    wobble: 1.2,
    drawSpeed: 1300,
  },
  /** Sketchbook: cream ruled paper, soft dark-brown pencil line, looser hand. */
  sketchbook: {
    ...base,
    name: 'sketchbook',
    bg: '#F4ECD8',
    palette: {...base.palette, text: '#3A3530', surface: '#F4ECD8', bg: '#F4ECD8', muted: '#A3977F', stroke: '#E4D9BE', 'accent-0': '#B5482E', 'accent-1': '#4F7A5A', 'accent-2': '#D09A2C', 'accent-3': '#4A5E8C', 'accent-4': '#EBCFB2'},
    lineWidth: 4,
    wobble: 2.6,
    wobbleScale: 100,
    paper: 'ruled',
    paperLine: '#E2D6B8',
    strokeFont: 'hand',
  },
  /** Technical educational diagrams: grid paper, navy line, steady hand, print lettering. */
  technical: {
    ...base,
    name: 'technical',
    bg: '#FDFDFD',
    palette: {...base.palette, text: '#1F2A44', surface: '#FDFDFD', bg: '#FDFDFD', muted: '#8A93A6', 'accent-0': '#E4572E', 'accent-1': '#1D6FE0', 'accent-2': '#F2B134', 'accent-3': '#2A9D8F', 'accent-4': '#DCE8FB'},
    lineWidth: 4,
    wobble: 0.6,
    paper: 'grid',
    paperLine: '#E7ECF3',
    strokeFont: 'print',
    displayFont: 'Architects Daughter',
  },
  /** Architectural / engineering blueprint: white line on deep blue, ruler-straight, drafting capitals. */
  blueprint: {
    ...base,
    name: 'blueprint',
    bg: '#123A6B',
    palette: {...base.palette, text: '#EAF2FF', surface: '#123A6B', bg: '#123A6B', muted: '#7FA3D1', stroke: '#1C4C86', 'accent-0': '#FFD166', 'accent-1': '#8FE3FF', 'accent-2': '#FF8C69', 'accent-3': '#B8F2C8', 'accent-4': '#1C4C86'},
    lineWidth: 3.5,
    wobble: 0.4,
    paper: 'grid',
    paperLine: '#1C4C86',
    strokeFont: 'tech',
    displayFont: 'Architects Daughter',
  },
};

/**
 * Style presets as data: every src/styles/<name>.json becomes a theme. A preset names the theme it
 * extends, overrides engine fields under "theme", and carries art-direction rules under "direction"
 * (line, shading, texture, typography, composition, which assets fit) for whoever plans the video.
 * The engine only reads "theme"; "direction" is for the creative decisions (references/art-direction.md).
 */
export interface StylePreset {
  name: string;
  extends?: string;
  description?: string;
  theme?: Partial<Omit<Theme, 'palette'>> & {palette?: Palette};
  direction?: Record<string, unknown>;
}
const presetFiles = import.meta.glob('../styles/*.json', {eager: true, import: 'default'}) as Record<string, StylePreset>;
export const presets: Record<string, StylePreset> = {};
// presets may extend other presets: resolve in passes until nothing new resolves
for (let pending = Object.values(presetFiles), guard = 0; pending.length && guard < 10; guard++) {
  pending = pending.filter(p => {
    const parent = themes[p.extends ?? 'editorial'];
    if (!parent) return true;
    themes[p.name] = {...parent, ...(p.theme ?? {}), name: p.name, palette: {...parent.palette, ...(p.theme?.palette ?? {})}};
    presets[p.name] = p;
    return false;
  });
  if (guard === 9) for (const p of pending) console.warn(`whiteboard: style preset "${p.name}" extends unknown "${p.extends}"`);
}

export function resolveTheme(t?: string | Partial<Theme>): Theme {
  if (!t) return base;
  if (typeof t === 'string') {
    if (!themes[t]) throw new Error(`whiteboard: no theme "${t}". Available: ${Object.keys(themes).join(', ')}`);
    return themes[t];
  }
  const from = themes[t.name ?? 'editorial'] ?? base;
  return {...from, ...t, palette: {...from.palette, ...(t.palette ?? {})}};
}
