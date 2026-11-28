// Builds docs/visual-directions.html: six high-fidelity mock screens with the real logo embedded.
// Usage: node build-directions.mjs <template.html> <logo.webp> <out.html>
import { readFileSync, writeFileSync } from "node:fs";

const [tpl, logoFile, out] = process.argv.slice(2);
const logo = `data:image/webp;base64,${readFileSync(logoFile).toString("base64")}`;

const script = "تخيّل إن معاك مية جنيه… زمان كانت بتجيب حاجات كتير، النهارده بالعافية تجيب سندوتش. ده اللي اسمه التضخّم.";
const direction = "إحساس دافي وهادي، لجمهور شباب مصري — calm and warm, like a friend explaining";
const wave = Array.from({ length: 44 }, (_, i) => {
  const h = 6 + Math.round(Math.abs(Math.sin(i * 1.3) * 12 + Math.sin(i * 0.47) * 7));
  return `<i class="${i < 17 ? "on" : ""}" style="height:${h}px"></i>`;
}).join("");

const director = (label = "AI Director · Claude") => `
  <aside class="director">
    <div class="who">${label}</div>
    <h3>Listen to the narration</h3>
    <div class="track"><span class="p"></span><span class="bars">${wave}</span><span class="t">0:14 / 0:36</span></div>
    <div class="btns"><span>Sounds good, continue</span><span>Record it again</span></div>
    <ul class="steps">
      <li class="done"><i>✓</i>Understand the script</li>
      <li class="done"><i>✓</i>Look and voice · Flat vector, Fatima</li>
      <li class="now"><i></i>Narration · your listen</li>
      <li><i></i>Six scenes in SYRA Studio</li>
      <li><i></i>Your preview, then the render</li>
    </ul>
  </aside>`;

const form = ({ chips, go = "Prepare for Claude", dirLabel = "Direction for this video", rtl = false }) => `
  <div class="composer">${script}</div>
  <div class="direction"><span class="k">${dirLabel}</span>${direction}</div>
  <div class="row">${chips}<button class="go"${rtl ? " dir=rtl" : ""}>${go}</button></div>`;

const recent = (n = 4, label = "Recent productions") => `
  <div class="recent"><h4>${label}</h4><div class="items">${[
    ["مية جنيه والتضخّم", "0:36 · Ready"],
    ["أول مرتب: تحوّش إزاي؟", "0:52 · In production"],
    ["الذهب ولا الدولار؟", "Waiting for Claude"],
    ["ليه الأسعار بتعلى؟", "1:04 · Ready"],
  ].slice(0, n).map(([t, m]) => `<div class="item"><span class="th"></span><span><b>${t}</b><small>${m}</small></span></div>`).join("")}</div></div>`;

const bar = (nav = "<span>New production</span><span>Skills</span><span>Settings</span>") => `
  <header class="bar"><img src="${logo}" alt="" /><b>SYRA Creative Flow</b><nav>${nav}</nav></header>`;

const D = [
  {
    id: "d1", name: "Observatory", idea: "Calm, precise and premium. Near-black, hairline borders, quiet grey type and one soft magenta aurora from the logo. The most restful to work in all day.",
    from: "Linear", sw: ["#08070b", "#111016", "#eeedf1", "#8b8896", "#e0337a"],
    why: "<b>Best for:</b> long working sessions; the video and the Director stay the brightest things on screen.",
    html: `${bar()}<div class="stage"><div>
      <span class="eyebrow"><em>New</em> Voice review before anything is built</span>
      <h1>Give Claude your script.<br/>It directs the whole video.</h1>
      ${form({ chips: `<span class="chip">Look · Director chooses</span><span class="chip">Voice · Fatima</span><span class="chip">9:16</span><span class="chip">Skills · Hyper pro</span>` })}
    </div>${director()}</div>${recent()}`,
  },
  {
    id: "d2", name: "Key Light", idea: "One dramatic sculpture of pink light behind the headline, a floating glass bar, and small monospace captions, as if the app were lit on a film set.",
    from: "Raycast", sw: ["#050405", "#0e0c0f", "#ff2f73", "#ff8fb2", "#6b5cff"],
    why: "<b>Best for:</b> a bold, memorable first impression; the light can react to work (brighter while Claude builds).",
    html: `<div class="light"></div>${bar()}<div class="stage"><div>
      <div class="cap">Script · 77 words · about 47 s</div>
      <h1>Script in.<br/>Film out.</h1>
      ${form({ chips: `<span class="chip">LOOK: AUTO</span><span class="chip">VOICE: FATIMA</span><span class="chip">9:16</span><span class="chip">SKILLS: HYPER-PRO</span>`, go: "Prepare for Claude ⏎" })}
    </div>${director("Director · live")}</div>${recent()}`,
  },
  {
    id: "d3", name: "Premiere", idea: "A film studio. Big editorial serif headlines, letterbox bars with a timecode, film grain, and your logo as a cinematic still. Square corners, white-on-black, pink only for what is live.",
    from: "Runway", sw: ["#0a0a0a", "#121212", "#f5f3f0", "#8d8983", "#ff6fa0"],
    why: "<b>Best for:</b> feeling like a production house; very confident and editorial.",
    html: `<div class="still" style="background-image:url('${logo}')"></div>${bar("<span>Productions</span><span>Skills</span><span>Settings</span>")}
      <div class="letter top"><span class="rec">REC · DIRECTED BY CLAUDE</span><span>TC 00:00:14:07</span><span>16:9 · 30 FPS</span></div>
      <div class="stage"><div>
      <h1>Your script,<br/><em>directed.</em></h1>
      <p class="sub">Claude plans the look, the voice and every scene, and builds them in SYRA Studio while you watch.</p>
      ${form({ chips: `<span class="chip">Look — Director chooses</span><span class="chip">Voice — Fatima</span><span class="chip">Skills — Hyper pro</span>`, go: "Prepare for Claude" })}
    </div>${director("Scene 00 · The voice")}</div>${recent(4, "Reels")}
      <div class="letter bot"><span>SYRA CREATIVE FLOW</span><span>REEL 01 · مية جنيه والتضخّم</span><span>● ● ●</span></div>`,
  },
  {
    id: "d4", name: "Orbit Glass", idea: "Your logo made into a world: deep space with stars, glass panels with pink rim light, and orbit rings circling the Director, so the brand mark is the whole interface.",
    from: "Your logo", sw: ["#050208", "#2a0b25", "#ff6fae", "#c2185b", "#ffd3e6"],
    why: "<b>Best for:</b> the strongest match with the logo; the most magical feel (glows used with restraint).",
    html: `<div class="stars"></div><div class="planet"></div><div class="nebula"></div><div class="orbit o2"></div><div class="orbit"></div>${bar()}<div class="stage"><div>
      <h1>Your script, <span>in orbit.</span><br/>Claude directs the rest.</h1>
      ${form({ chips: `<span class="chip">Look · Director chooses</span><span class="chip">Voice · Fatima</span><span class="chip">Skills · Hyper pro</span>` })}
    </div>${director()}</div>${recent()}`,
  },
  {
    id: "d5", name: "Cairo Night", idea: "Rooted in your team: an eight-point Egyptian star pattern drawn in gold, a Ruqaa calligraphy headline, and a mashrabiya arch around the Director. Magenta from the logo, gold from Cairo at night.",
    from: "Egyptian geometry · Ruqaa", sw: ["#150a1d", "#1f1129", "#e2b866", "#d6336c", "#f6ece0"],
    why: "<b>Best for:</b> a one-of-a-kind identity that says Egyptian creative studio at first glance.",
    html: `<div class="pattern"></div>${bar("<span>Settings</span><span>Skills</span><span>New production</span>")}<div class="stage"><div>
      <div class="ar">اكتب السكريبت… <span>والمخرج عليه</span></div>
      <h1>Give Claude your script. It directs the whole video.</h1>
      ${form({ chips: `<span class="chip" dir="rtl">الشكل · يختاره المخرج</span><span class="chip" dir="rtl">الصوت · فاطمة</span><span class="chip">Skills · Hyper pro</span>`, go: "جهّزه لـ Claude", dirLabel: "اتجاه الفيديو · Direction", rtl: true })}
    </div>${director("المخرج · Claude")}</div>${recent(4, "آخر الإنتاجات · Recent")}`,
  },
  {
    id: "d6", name: "Daylight Studio", idea: "Bright and playful: warm paper, bold grotesk type, a design-tool selection box around the key word, sticker labels and hard-shadow cards. Magenta is the one colour.",
    from: "Spline · Krea", sw: ["#f3efe8", "#ffffff", "#141114", "#e0337a", "#ffd23f"],
    why: "<b>Best for:</b> energy and approachability; feels like a creative tool, not a dashboard.",
    html: `${bar()}<span class="tag t1">✦ Claude is the Director</span><span class="tag t2">no API keys</span><div class="stage"><div>
      <h1>Script in.<br/><span class="sel">Directed</span> <span class="dim">video out.</span></h1>
      ${form({ chips: `<span class="chip">Look: auto</span><span class="chip">Voice: Fatima</span><span class="chip hot">Hyper pro</span>` })}
    </div>${director()}</div>${recent()}`,
  },
];

const sections = D.map((d, i) => `
  <section class="dir" id="${d.id}">
    <div class="dir-head">
      <div><div class="n">DIRECTION ${String(i + 1).padStart(2, "0")}</div><h2>${d.name}</h2><p>${d.idea}</p></div>
      <div class="from"><b>Borrowed from</b>${d.from}</div>
    </div>
    <div class="frame"><div class="mock ${d.id}">${d.html}</div></div>
    <div class="meta"><div class="why">${d.why}</div><div class="sw">${d.sw.map((c) => `<i style="background:${c}" title="${c}"></i>`).join("")}</div></div>
  </section>`).join("\n");

writeFileSync(out, readFileSync(tpl, "utf8").replace("__LOGO__", logo).replace("__SECTIONS__", sections));
console.log("wrote", out, Math.round(readFileSync(out).length / 1024), "KB");
