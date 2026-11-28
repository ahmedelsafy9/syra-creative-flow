// Rethemes web/src/styles/app.css to "Orbit Glass": maps every light colour to its dark/glass equivalent, then appends
// the Orbit Glass layer (star field, glass panels, pink rim light, glowing primary buttons, orbit Director panel).
import { readFileSync, writeFileSync } from "node:fs";

const file = process.argv[2];
let css = readFileSync(file, "utf8");
if (css.includes("ORBIT GLASS")) throw new Error("already themed");

// 1. Tokens.
const root = css.slice(css.indexOf(":root {"), css.indexOf("}", css.indexOf(":root {")) + 1);
css = css.replace(root, `:root {
  /* Orbit Glass: the logo's night sky. Pink = now and the main action; green = done; amber = waiting for you; red = failed. */
  --paper: #07030b;
  --surface: rgba(255, 255, 255, 0.055);
  --surface-solid: #170b1d;
  --tint: rgba(255, 255, 255, 0.07);
  --ink: #f8eef6;
  --ink-2: #dccbd9;
  --mute: #a893a5;
  --mute-2: #7e6a7b;
  --line: rgba(255, 160, 205, 0.15);
  --line-2: rgba(255, 160, 205, 0.3);
  --violet: #f0468e;
  --violet-2: #ff9cc8;
  --violet-wash: rgba(240, 70, 142, 0.17);
  --stage: #12051a;
  --stage-2: #2a0b25;
  --done: #3ddc97;
  --done-wash: rgba(61, 220, 151, 0.14);
  --wait: #ffc061;
  --wait-wash: rgba(255, 192, 97, 0.13);
  --fail: #ff6b6b;
  --fail-wash: rgba(255, 107, 107, 0.14);
  --r-s: 8px;
  --r-m: 14px;
  --r-l: 22px;
  --rim: inset 0 1px 0 rgba(255, 255, 255, 0.12);
  --shadow: inset 0 1px 0 rgba(255, 255, 255, 0.1), 0 24px 60px -30px rgba(0, 0, 0, 0.9);
  --glow: 0 0 34px -6px rgba(240, 70, 142, 0.6);
  --grad: linear-gradient(135deg, #ff6fae, #c2185b);
  --font: "Readex Pro Variable", "Readex Pro", "Segoe UI", Tahoma, system-ui, sans-serif;
  color-scheme: dark;
}`);

// 2. Hard-coded light colours.
const map = [
  [/background: #fff\b;/g, "background: var(--surface-solid);"],
  [/#efeef6|#f1f0f7|#ecebf2|#ebe9f5|#e9e7f3|#ecebf3|#faf9fd|#fafafd|#eee\b/g, "var(--tint)"],
  [/#a3a0bb|#b7b4cc|#c9c5dd/g, "var(--mute-2)"],
  [/#d9d7e6/g, "rgba(255, 255, 255, 0.16)"],
  [/rgba\(25, 22, 51, 0\.06\)/g, "rgba(255, 255, 255, 0.07)"],
  [/rgba\(25, 22, 51, 0\.7[0-9]?\)/g, "rgba(8, 3, 12, 0.75)"],
  [/rgba\(25, 22, 51, 0\.36\)/g, "rgba(4, 1, 8, 0.62)"],
  [/rgba\(25, 22, 51, 0\.(45|18|12)\)/g, "rgba(0, 0, 0, 0.6)"],
  [/rgba\(246, 245, 251, 0\.85\)/g, "rgba(9, 3, 13, 0.55)"],
  [/rgba\(255, 255, 255, 0\.7\)/g, "rgba(255, 255, 255, 0.04)"],
  [/rgba\(169, 156, 255, 0\.22\)/g, "rgba(255, 111, 174, 0.22)"],
  [/#2c2852|#4b3cd8/g, "#c2185b"],
  [/#3a2f8f/g, "#4a1240"],
  [/#f2f0ff/g, "#fbeef6"], [/#d9d4ff/g, "#f3dbe9"], [/#cbc5f5/g, "#e6c9db"], [/#a29cd0/g, "#b99ab0"], [/#b8b2e6/g, "#c9a9be"], [/#e6e2ff/g, "#ffe3f0"],
  [/#f0d9a8/g, "rgba(255, 192, 97, 0.38)"],
  [/linear-gradient\(180deg, #fff9ec, #fffdf8\)/g, "rgba(255, 192, 97, 0.07)"],
  [/#f1c9c5/g, "rgba(255, 107, 107, 0.38)"],
  [/linear-gradient\(180deg, #fdeeed, #fffafa\)/g, "rgba(255, 107, 107, 0.07)"],
];
for (const [a, b] of map) css = css.replace(a, b);

// 3. The Orbit Glass layer.
css += `

/* ================= ORBIT GLASS ================= */
body {
  background:
    radial-gradient(900px 520px at 85% -10%, rgba(224, 51, 122, 0.22), transparent 70%),
    radial-gradient(700px 500px at -10% 110%, rgba(123, 31, 162, 0.18), transparent 70%),
    radial-gradient(120% 90% at 70% 0%, #1d0819 0%, #0c0410 45%, #050208 100%) fixed;
  background-color: #050208;
}
body::before {
  content: ""; position: fixed; inset: 0; z-index: -1; pointer-events: none; opacity: 0.75;
  background-image:
    radial-gradient(1.2px 1.2px at 10% 20%, rgba(255, 255, 255, 0.55), transparent),
    radial-gradient(1px 1px at 30% 70%, rgba(255, 255, 255, 0.4), transparent),
    radial-gradient(1.4px 1.4px at 55% 30%, rgba(255, 209, 230, 0.7), transparent),
    radial-gradient(1px 1px at 80% 80%, rgba(255, 255, 255, 0.45), transparent),
    radial-gradient(1px 1px at 90% 15%, rgba(255, 255, 255, 0.55), transparent),
    radial-gradient(1.3px 1.3px at 45% 90%, rgba(255, 192, 221, 0.6), transparent),
    radial-gradient(1px 1px at 20% 50%, rgba(255, 255, 255, 0.35), transparent),
    radial-gradient(1px 1px at 68% 55%, rgba(255, 255, 255, 0.4), transparent);
  background-size: 360px 320px;
}
#root { position: relative; z-index: 0; }
::selection { background: rgba(240, 70, 142, 0.45); }
* { scrollbar-color: rgba(255, 160, 205, 0.25) transparent; }

/* glass surfaces */
.panel, .composer, .choice > button, .skill-pick > button, .direction-field textarea, .note-field, .segmented, .recent ul, .audio, .track, .lp-card, .use-picker label, .needs.calm {
  background: var(--surface); border-color: var(--line); box-shadow: var(--rim); backdrop-filter: blur(14px);
}
.composer { box-shadow: var(--rim), 0 0 60px -30px rgba(240, 70, 142, 0.6); }
.composer:focus-within, .direction-field textarea:focus { border-color: rgba(255, 140, 190, 0.55); box-shadow: var(--rim), 0 0 0 3px rgba(240, 70, 142, 0.18), 0 0 50px -20px rgba(240, 70, 142, 0.7); }
.recent ul { border: 1px solid var(--line); border-radius: var(--r-l); padding: 4px 12px; }
.recent li:last-child a { border-bottom: 0; }
.popover, .dialog, .look-picker, .toast { background: var(--surface-solid); border: 1px solid var(--line-2); box-shadow: var(--rim), 0 30px 80px -20px #000, 0 0 60px -30px rgba(240, 70, 142, 0.6); }
.scrim { backdrop-filter: blur(6px); }
.topbar { border-bottom-color: var(--line); backdrop-filter: blur(16px) saturate(1.2); }
.segmented button[aria-checked="true"] { background: rgba(255, 255, 255, 0.12); box-shadow: var(--rim); }
.lp-search { background: rgba(255, 255, 255, 0.04); }
.lp-search:focus-within { background: rgba(255, 255, 255, 0.07); }
.lp-thumb { background: rgba(255, 255, 255, 0.05); }
.lp-card[aria-selected="true"] { border-color: var(--violet-2); box-shadow: var(--rim), 0 0 0 2px var(--violet-wash), var(--glow); }

/* buttons */
.btn { background: rgba(255, 255, 255, 0.05); border-color: var(--line-2); color: var(--ink); }
.btn:hover { border-color: rgba(255, 160, 205, 0.55); background: rgba(255, 255, 255, 0.08); }
.btn.primary, .btn.violet { background: var(--grad); border-color: transparent; color: #fff; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.45), var(--glow); }
.btn.primary:hover, .btn.violet:hover { background: linear-gradient(135deg, #ff83ba, #d81b66); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.5), 0 0 44px -4px rgba(240, 70, 142, 0.75); }
.btn.primary[disabled] { box-shadow: none; }
.btn.quiet { background: transparent; border-color: transparent; color: var(--ink-2); }
.btn.quiet:hover { background: rgba(255, 255, 255, 0.07); }
.audio button, .track-play { background: #fff; color: #c2185b; box-shadow: 0 0 20px rgba(255, 143, 192, 0.7); }
.switch[aria-checked="true"] { background: var(--grad); box-shadow: 0 0 16px -2px rgba(240, 70, 142, 0.7); }
.track input[type="range"] { background: linear-gradient(to right, var(--violet-2) var(--p), rgba(255, 255, 255, 0.14) var(--p)); }
.track input[type="range"]::-webkit-slider-thumb { background: #fff; box-shadow: 0 0 10px var(--violet-2); }

/* brand */
.brand-mark { width: 34px; height: 34px; border-radius: 10px; overflow: hidden; background: #000; box-shadow: 0 0 22px rgba(240, 70, 142, 0.55); }
.brand-mark img { width: 100%; height: 100%; object-fit: cover; object-view-box: inset(10%); display: block; }
.start h1 { background: linear-gradient(180deg, #fff 35%, #e7c9da); -webkit-background-clip: text; background-clip: text; color: transparent; }

/* the Director: a glass panel in orbit */
.director {
  background: linear-gradient(160deg, rgba(255, 255, 255, 0.09), rgba(255, 255, 255, 0.03)), radial-gradient(120% 140% at 0% 0%, #3b0f33 0%, #12051a 60%);
  border: 1px solid rgba(255, 140, 190, 0.38);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18), 0 0 60px -14px rgba(240, 70, 142, 0.55);
  backdrop-filter: blur(18px);
}
.director::before {
  content: ""; position: absolute; pointer-events: none; right: -18%; top: 38%; width: 85%; height: 70%;
  border: 1.5px solid rgba(255, 122, 182, 0.32); border-radius: 50%; transform: rotate(-18deg);
  box-shadow: 0 0 24px rgba(224, 51, 122, 0.25);
}
.director .who { color: var(--violet-2); }
.direction-card, .director .audio { background: rgba(255, 255, 255, 0.06); border-color: rgba(255, 160, 205, 0.22); }
.decisions li { border-inline-start-color: var(--violet-2); }

/* states and details */
.pill.running, .state-label.running { color: var(--violet-2); }
.sicon { background: rgba(255, 255, 255, 0.04); }
.sicon.running { border-color: var(--violet-2); color: var(--violet-2); box-shadow: 0 0 14px -2px rgba(240, 70, 142, 0.7); }
.sicon.completed { color: #07210f; }
.sicon.waiting_for_approval, .sicon.needs_review { color: #2a1600; }
.bar > i { background: var(--grad); box-shadow: 0 0 10px rgba(240, 70, 142, 0.7); }
.stage-row:hover, .stage[data-open="true"] > .stage-row { background: rgba(255, 255, 255, 0.04); }
.screen, .strip .cell { background-color: rgba(255, 255, 255, 0.05); }
.strip .cell.building { border-color: var(--violet-2); box-shadow: 0 0 0 2px var(--violet-wash), var(--glow); }
.needs { backdrop-filter: blur(14px); box-shadow: var(--rim); }
.needs-top > svg { color: var(--wait); }
.notice, .studio-line code, .chip { background: rgba(255, 255, 255, 0.07); color: var(--ink-2); }
.skill-pick .popover .box { background: transparent; border-color: var(--line-2); }
.skill-pick .popover [aria-checked="true"] .box { background: var(--grad); border-color: transparent; }
.popover button:hover, .popover button[aria-checked="true"] { background: rgba(240, 70, 142, 0.14); }
.field input, .field select { background: rgba(255, 255, 255, 0.05); border-color: var(--line-2); color: var(--ink); }
.field select option { background: var(--surface-solid); }
.toast { color: var(--ink); }
.simbar { background: var(--surface-solid); border-color: var(--line-2); color: var(--mute); }
.simbar button { background: rgba(255, 255, 255, 0.06); border-color: var(--line); color: var(--ink-2); }
`;

writeFileSync(file, css);
console.log("themed", file);
