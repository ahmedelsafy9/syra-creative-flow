// Development only. Draws stand-in "Studio frames" as SVG data URLs so the prototype has something real to look at.
// In the product these are JPEGs from Studio's render_frame / contact_sheet.

import type { Aspect } from "@syra-flow/shared";

export type Motif = "coins" | "bag" | "question" | "chart" | "machine" | "plant" | "phone" | "tower" | "cable" | "globe";

export interface Look {
  name: string;
  ground: string;
  haze: string;
  ink: string;
  accent: string;
  soft: string;
}

export const LOOKS: Record<string, Look> = {
  "calm-serif": { name: "Calm Serif", ground: "#f3f6f4", haze: "#d9efe6", ink: "#123b3a", accent: "#0f766e", soft: "#ffffff" },
  "data-charts": { name: "Data Charts", ground: "#f5f4fb", haze: "#e3defa", ink: "#211c4a", accent: "#5b4bdb", soft: "#ffffff" },
  blueprint: { name: "Blueprint", ground: "#0f2b52", haze: "#173d70", ink: "#e8f1ff", accent: "#7cc4ff", soft: "#1a4680" },
};

function size(aspect: Aspect): [number, number] {
  return aspect === "9:16" ? [720, 1280] : aspect === "1:1" ? [960, 960] : [1280, 720];
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function motif(m: Motif, cx: number, cy: number, r: number, L: Look): string {
  const a = L.accent;
  const ink = L.ink;
  switch (m) {
    case "coins":
      return [0, 1, 2]
        .map((i) => `<ellipse cx="${cx}" cy="${cy + r * 0.5 - i * r * 0.28}" rx="${r * 0.7}" ry="${r * 0.22}" fill="${L.soft}" stroke="${a}" stroke-width="6"/>`)
        .join("") + `<text x="${cx}" y="${cy - r * 0.18}" font-size="${r * 0.32}" text-anchor="middle" fill="${a}" font-family="Segoe UI, Tahoma, sans-serif" font-weight="700">100</text>`;
    case "bag":
      return `<path d="M${cx - r * 0.6} ${cy - r * 0.2} h${r * 1.2} l${r * 0.15} ${r * 0.9} h-${r * 1.5} z" fill="${L.soft}" stroke="${a}" stroke-width="6" stroke-linejoin="round"/>
        <path d="M${cx - r * 0.3} ${cy - r * 0.2} q${r * 0.3} -${r * 0.6} ${r * 0.6} 0" fill="none" stroke="${a}" stroke-width="6"/>
        <circle cx="${cx - r * 0.2}" cy="${cy + r * 0.25}" r="${r * 0.16}" fill="${a}" opacity=".85"/><circle cx="${cx + r * 0.22}" cy="${cy + r * 0.3}" r="${r * 0.13}" fill="${ink}" opacity=".5"/>`;
    case "question":
      return `<circle cx="${cx}" cy="${cy}" r="${r * 0.75}" fill="${L.soft}" stroke="${a}" stroke-width="6"/><text x="${cx}" y="${cy + r * 0.3}" font-size="${r}" text-anchor="middle" fill="${a}" font-family="Georgia, serif" font-weight="700">؟</text>`;
    case "chart":
      return [0.35, 0.55, 0.8, 1.05]
        .map((h, i) => `<rect x="${cx - r * 0.8 + i * r * 0.42}" y="${cy + r * 0.6 - r * h}" width="${r * 0.3}" height="${r * h}" rx="6" fill="${i === 3 ? a : L.soft}" stroke="${a}" stroke-width="5"/>`)
        .join("") + `<path d="M${cx - r * 0.75} ${cy + r * 0.1} L${cx + r * 0.65} ${cy - r * 0.55}" stroke="${ink}" stroke-width="5" stroke-dasharray="10 8"/>`;
    case "machine":
      return `<rect x="${cx - r * 0.7}" y="${cy - r * 0.45}" width="${r * 1.4}" height="${r * 0.95}" rx="18" fill="${L.soft}" stroke="${a}" stroke-width="6"/>
        <circle cx="${cx - r * 0.25}" cy="${cy}" r="${r * 0.22}" fill="none" stroke="${ink}" stroke-width="6"/><circle cx="${cx + r * 0.28}" cy="${cy}" r="${r * 0.16}" fill="${a}"/>`;
    case "plant":
      return `<path d="M${cx} ${cy + r * 0.6} V${cy - r * 0.2}" stroke="${a}" stroke-width="8"/><path d="M${cx} ${cy} q-${r * 0.6} -${r * 0.1} -${r * 0.55} -${r * 0.6} q${r * 0.5} 0 ${r * 0.55} ${r * 0.6}z" fill="${a}"/>
        <path d="M${cx} ${cy - r * 0.15} q${r * 0.55} -${r * 0.05} ${r * 0.5} -${r * 0.55} q-${r * 0.5} 0 -${r * 0.5} ${r * 0.55}z" fill="${a}" opacity=".7"/><rect x="${cx - r * 0.35}" y="${cy + r * 0.5}" width="${r * 0.7}" height="${r * 0.3}" rx="8" fill="${ink}" opacity=".8"/>`;
    case "phone":
      return `<rect x="${cx - r * 0.4}" y="${cy - r * 0.75}" width="${r * 0.8}" height="${r * 1.5}" rx="22" fill="${L.soft}" stroke="${a}" stroke-width="6"/>
        ${[0, 1, 2].map((i) => `<path d="M${cx - r * (0.2 + i * 0.16)} ${cy - r * (0.2 + i * 0.12)} q${r * (0.2 + i * 0.16)} -${r * (0.2 + i * 0.1)} ${r * (0.4 + i * 0.32)} 0" fill="none" stroke="${a}" stroke-width="5" opacity="${1 - i * 0.25}"/>`).join("")}`;
    case "tower":
      return `<path d="M${cx} ${cy - r * 0.8} L${cx - r * 0.4} ${cy + r * 0.7} M${cx} ${cy - r * 0.8} L${cx + r * 0.4} ${cy + r * 0.7} M${cx - r * 0.25} ${cy + r * 0.1} H${cx + r * 0.25}" stroke="${a}" stroke-width="7" fill="none"/>
        <circle cx="${cx}" cy="${cy - r * 0.8}" r="${r * 0.1}" fill="${ink}"/>`;
    case "cable":
      return `<path d="M${cx - r} ${cy + r * 0.3} C${cx - r * 0.3} ${cy - r * 0.6}, ${cx + r * 0.3} ${cy + r * 0.8}, ${cx + r} ${cy - r * 0.2}" stroke="${a}" stroke-width="10" fill="none" stroke-linecap="round"/>
        <circle cx="${cx - r}" cy="${cy + r * 0.3}" r="${r * 0.12}" fill="${ink}"/><circle cx="${cx + r}" cy="${cy - r * 0.2}" r="${r * 0.12}" fill="${ink}"/>`;
    case "globe":
      return `<circle cx="${cx}" cy="${cy}" r="${r * 0.75}" fill="${L.soft}" stroke="${a}" stroke-width="6"/><ellipse cx="${cx}" cy="${cy}" rx="${r * 0.32}" ry="${r * 0.75}" fill="none" stroke="${a}" stroke-width="4"/>
        <path d="M${cx - r * 0.75} ${cy} H${cx + r * 0.75}" stroke="${a}" stroke-width="4"/>`;
  }
}

/** A stand-in for a Studio still of one scene. */
export function sceneFrame(opts: { aspect: Aspect; lookId: string; headline: string; caption?: string; motif: Motif; index: number }): string {
  const L = LOOKS[opts.lookId] ?? LOOKS["calm-serif"]!;
  const [W, H] = size(opts.aspect);
  const tall = H > W;
  const r = Math.min(W, H) * (tall ? 0.22 : 0.2);
  const mx = tall ? W / 2 : W * 0.28;
  const my = tall ? H * 0.62 : H * 0.55;
  const tx = tall ? W / 2 : W * 0.9;
  // direction="rtl": "start" is the right-hand end of the line.
  const anchor = tall ? "middle" : "start";
  const hl = Math.round(Math.min(W, H) * (tall ? 0.07 : 0.075));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <defs><radialGradient id="h" cx="${tall ? 50 : 30}%" cy="55%" r="60%"><stop offset="0" stop-color="${L.haze}"/><stop offset="1" stop-color="${L.ground}"/></radialGradient></defs>
  <rect width="${W}" height="${H}" fill="url(#h)"/>
  <circle cx="${mx}" cy="${my}" r="${r * 1.25}" fill="${L.soft}" opacity=".55"/>
  ${motif(opts.motif, mx, my, r, L)}
  <text x="${tx}" y="${tall ? H * 0.2 : H * 0.42}" direction="rtl" text-anchor="${anchor}" font-family="Segoe UI, Tahoma, sans-serif" font-weight="700" font-size="${hl}" fill="${L.ink}">${esc(opts.headline)}</text>
  ${opts.caption ? `<text x="${tx}" y="${tall ? H * 0.2 + hl * 1.3 : H * 0.42 + hl * 1.2}" direction="rtl" text-anchor="${anchor}" font-family="Segoe UI, Tahoma, sans-serif" font-size="${Math.round(hl * 0.48)}" fill="${L.accent}">${esc(opts.caption)}</text>` : ""}
  <rect x="${tall ? W / 2 - 40 : W * 0.9 - 80}" y="${tall ? H * 0.2 + hl * 1.9 : H * 0.42 + hl * 1.7}" width="80" height="6" rx="3" fill="${L.accent}"/>
  <text x="28" y="${H - 26}" font-family="Segoe UI, sans-serif" font-size="18" fill="${L.ink}" opacity=".45">${opts.index}</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** The look's own thumbnail, as Studio's style card would show it. */
export function lookThumb(lookId: string): string {
  const L = LOOKS[lookId] ?? LOOKS["calm-serif"]!;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" width="320" height="180">
  <rect width="320" height="180" fill="${L.ground}"/><circle cx="96" cy="100" r="62" fill="${L.haze}"/>
  <rect x="66" y="70" width="60" height="60" rx="14" fill="${L.soft}" stroke="${L.accent}" stroke-width="4"/>
  <rect x="176" y="62" width="110" height="14" rx="7" fill="${L.ink}"/><rect x="196" y="86" width="90" height="10" rx="5" fill="${L.accent}"/>
  <rect x="216" y="104" width="70" height="8" rx="4" fill="${L.ink}" opacity=".35"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
