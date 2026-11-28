// A course theme: the team's primary and secondary colour, turned into the design tokens every lesson uses
// (docs/03-bulk-production.md §3.7). Pure functions, shared by the server (tokens) and the app (live hints).

import type { ThemeChoice } from "./courses.ts";

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** "#abc", "abc", "#AABBCC" → "#AABBCC"; anything else → undefined. */
export function normalizeHex(value: string): string | undefined {
  const m = value.trim().match(HEX);
  if (!m) return undefined;
  const h = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join("") : m[1]!;
  return `#${h.toUpperCase()}`;
}

function rgb(hex: string): [number, number, number] {
  const h = normalizeHex(hex) ?? "#000000";
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

function toHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1–21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Mixes `hex` toward `toward` by `amount` (0–1). */
export function mix(hex: string, toward: string, amount: number): string {
  const a = rgb(hex);
  const b = rgb(toward);
  return toHex([0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * amount) as [number, number, number]);
}

/** The grounds a look usually has: we don't know the look's own ground until its DESIGN.md is read. */
export const DARK_GROUND = "#0E1726";
export const LIGHT_GROUND = "#FFFFFF";

export interface ThemeTokens {
  /** --accent-0 … --accent-4: the primary and its steps (hero, frame, titles). */
  accent: string[];
  /** --support-0 … --support-3: the secondary and its steps (diagrams, icons, highlights). */
  support: string[];
  /** A fill for secondary cards: the secondary, very quiet. */
  supportSurface: { dark: string; light: string };
}

/** The tokens a theme gives every lesson. The look keeps its ground, ink and materials. */
export function themeTokens(t: ThemeChoice): ThemeTokens {
  const p = normalizeHex(t.primary) ?? "#F0468E";
  const s = normalizeHex(t.secondary) ?? "#5CC8C2";
  return {
    accent: [p, mix(p, "#FFFFFF", 0.3), mix(p, "#000000", 0.25), mix(p, "#FFFFFF", 0.55), mix(p, "#000000", 0.45)],
    support: [s, mix(s, "#FFFFFF", 0.3), mix(s, "#000000", 0.25), mix(s, "#FFFFFF", 0.55)],
    supportSurface: { dark: mix(s, DARK_GROUND, 0.82), light: mix(s, LIGHT_GROUND, 0.88) },
  };
}

export interface ThemeHint {
  /** Which colour the hint is about. */
  color: "primary" | "secondary" | "both";
  /** One plain sentence for the team. */
  text: string;
}

/**
 * Plain hints about a theme, before anything is made: readable as text on dark and light grounds (4.5:1 for body
 * text, 3:1 for large titles and shapes), and whether the two colours are too close to tell apart.
 */
export function themeHints(t: ThemeChoice): ThemeHint[] {
  const hints: ThemeHint[] = [];
  const p = normalizeHex(t.primary);
  const s = normalizeHex(t.secondary);
  if (!p) hints.push({ color: "primary", text: "The primary colour isn't a colour code (like #F0468E)." });
  if (!s) hints.push({ color: "secondary", text: "The secondary colour isn't a colour code (like #5CC8C2)." });
  if (!p || !s) return hints;
  for (const [key, hex, label] of [["primary", p, "Primary"], ["secondary", s, "Secondary"]] as const) {
    const onDark = contrast(hex, DARK_GROUND);
    const onLight = contrast(hex, LIGHT_GROUND);
    if (onDark < 3 && onLight < 3) hints.push({ color: key, text: `${label} is hard to see on both dark and light backgrounds: pick a brighter or a deeper shade.` });
    // Only the primary carries titles; the secondary colours shapes, so one-sided contrast doesn't matter for it.
    else if (key === "primary" && onDark < 3) hints.push({ color: key, text: `${label} is too dark for titles on a dark look; it will be used for shapes there, not text.` });
    else if (key === "primary" && onLight < 3) hints.push({ color: key, text: `${label} is too light for titles on a light look; it will be used for shapes there, not text.` });
  }
  if (contrast(p, s) < 1.35) hints.push({ color: "both", text: "The two colours are very close: diagrams and highlights won't stand apart from the titles." });
  return hints;
}
