// Development only: the content of simulated productions (short Egyptian Arabic explainers).

import type { Motif } from "./frames.ts";

export interface ScenarioScene {
  title: string;
  headline: string;
  caption?: string;
  line: string;
  motif: Motif;
  seconds: number;
}

export interface Scenario {
  title: string;
  script: string;
  summary: string;
  keyPoints: string[];
  audience: string;
  lookId: string;
  altLookId: string;
  scenes: ScenarioScene[];
}

export const INFLATION: Scenario = {
  title: "ليه الفلوس بتفقد قيمتها؟",
  script: [
    "تخيّل إن معاك مية جنيه النهارده.",
    "السنة اللي فاتت كانت بتجيب كيس فاكهة كبير، النهارده بالعافية تجيب نصّه.",
    "الفلوس ما اتغيّرتش… اللي اتغيّر هو قيمتها.",
    "ده اسمه التضخّم: لما الأسعار كلها تطلع مع بعض، وقوة الفلوس اللي في جيبك تقل.",
    "طب ليه بيحصل؟ ساعات لأن الفلوس اللي في السوق بتزيد أسرع من الحاجات اللي بنشتريها.",
    "وساعات لأن تكلفة إننا نعمل الحاجة نفسها بتغلى.",
    "الحل مش إنك تخبّي فلوسك تحت المرتبة…",
    "الحل إنك تفهم إزاي تخلّيها تشتغل معاك.",
  ].join("\n"),
  summary: "A friendly explainer of inflation for young Egyptians: the same 100 pounds buys less, why prices rise together, and that the answer is to make money work rather than hide it.",
  keyPoints: ["Money keeps its number but loses its value", "Inflation is prices rising together", "Two causes: more money than goods, and higher costs", "The answer is understanding, not hiding cash"],
  audience: "Young Egyptians, 18 to 30, watching on their phones",
  lookId: "calm-serif",
  altLookId: "data-charts",
  scenes: [
    { title: "The hundred pounds", headline: "معاك ١٠٠ جنيه", caption: "النهارده", line: "تخيّل إن معاك مية جنيه النهارده.", motif: "coins", seconds: 5.5 },
    { title: "Half a bag", headline: "نفس الفلوس… نص الكيس", line: "السنة اللي فاتت كانت بتجيب كيس فاكهة كبير، النهارده بالعافية تجيب نصّه.", motif: "bag", seconds: 8.5 },
    { title: "The value changed", headline: "القيمة هي اللي اتغيّرت", line: "الفلوس ما اتغيّرتش… اللي اتغيّر هو قيمتها.", motif: "question", seconds: 6 },
    { title: "This is inflation", headline: "ده اسمه التضخّم", caption: "الأسعار بتطلع مع بعض", line: "ده اسمه التضخّم: لما الأسعار كلها تطلع مع بعض، وقوة الفلوس اللي في جيبك تقل.", motif: "chart", seconds: 9.5 },
    { title: "Why it happens", headline: "فلوس أكتر… وتكلفة أعلى", line: "طب ليه بيحصل؟ ساعات لأن الفلوس اللي في السوق بتزيد أسرع من الحاجات اللي بنشتريها. وساعات لأن تكلفة إننا نعمل الحاجة نفسها بتغلى.", motif: "machine", seconds: 12 },
    { title: "Make it work", headline: "خلّي فلوسك تشتغل معاك", line: "الحل مش إنك تخبّي فلوسك تحت المرتبة… الحل إنك تفهم إزاي تخلّيها تشتغل معاك.", motif: "plant", seconds: 7 },
  ],
};

export const SAVING: Scenario = {
  title: "إزاي تبدأ تدّخر من أول مرتب",
  script: [
    "أول مرتب دايمًا بيخلص أسرع ما انت متخيّل.",
    "السر مش إنك تقلّل كل حاجة… السر إنك تدفع لنفسك الأول.",
    "أول ما المرتب ينزل، حط عشرة في المية على جنب، قبل أي مصروف.",
    "وبعدين عيش بالباقي براحتك.",
    "بعد سنة، هتلاقي عندك حاجة ما كنتش متخيّل إنها ممكنة.",
  ].join("\n"),
  summary: "A short, upbeat explainer on paying yourself first: set aside 10% the day the salary arrives, then spend the rest freely.",
  keyPoints: ["The first salary disappears fast", "Pay yourself first", "10% before any spending", "Small habit, big result after a year"],
  audience: "Fresh graduates starting their first job",
  lookId: "data-charts",
  altLookId: "calm-serif",
  scenes: [
    { title: "Gone too fast", headline: "أول مرتب… طار", line: "أول مرتب دايمًا بيخلص أسرع ما انت متخيّل.", motif: "coins", seconds: 5 },
    { title: "Pay yourself first", headline: "ادفع لنفسك الأول", line: "السر مش إنك تقلّل كل حاجة… السر إنك تدفع لنفسك الأول.", motif: "question", seconds: 7 },
    { title: "Ten percent", headline: "١٠٪ على جنب", caption: "قبل أي مصروف", line: "أول ما المرتب ينزل، حط عشرة في المية على جنب، قبل أي مصروف.", motif: "chart", seconds: 7.5 },
    { title: "Live with the rest", headline: "وعيش بالباقي", line: "وبعدين عيش بالباقي براحتك.", motif: "bag", seconds: 4 },
    { title: "A year later", headline: "بعد سنة", caption: "هتتفاجئ", line: "بعد سنة، هتلاقي عندك حاجة ما كنتش متخيّل إنها ممكنة.", motif: "plant", seconds: 6 },
  ],
};

export const INTERNET: Scenario = {
  title: "إزاي النت بيوصل لموبايلك؟",
  script: [
    "لما تفتح فيديو على موبايلك، الفيديو ده مش موجود جوّه الموبايل.",
    "هو متخزّن في سيرفر، ممكن يكون في بلد تانية خالص.",
    "الطلب بتاعك بيطلع من الموبايل لأقرب برج.",
    "ومن البرج لكابلات تحت الأرض وتحت البحر.",
    "لحد ما يوصل للسيرفر، ويرجعلك الفيديو… في أقل من ثانية.",
  ].join("\n"),
  summary: "How a video reaches a phone: request to the nearest tower, through underground and undersea cables to a distant server, and back in under a second.",
  keyPoints: ["The video lives on a server, not the phone", "Phone to tower", "Tower to cables under land and sea", "Round trip under a second"],
  audience: "Curious teenagers and adults",
  lookId: "blueprint",
  altLookId: "data-charts",
  scenes: [
    { title: "Not inside the phone", headline: "الفيديو مش جوّه الموبايل", line: "لما تفتح فيديو على موبايلك، الفيديو ده مش موجود جوّه الموبايل.", motif: "phone", seconds: 6 },
    { title: "A far server", headline: "سيرفر في بلد تانية", line: "هو متخزّن في سيرفر، ممكن يكون في بلد تانية خالص.", motif: "globe", seconds: 5.5 },
    { title: "The tower", headline: "لأقرب برج", line: "الطلب بتاعك بيطلع من الموبايل لأقرب برج.", motif: "tower", seconds: 5 },
    { title: "Under the sea", headline: "كابلات تحت البحر", line: "ومن البرج لكابلات تحت الأرض وتحت البحر.", motif: "cable", seconds: 5.5 },
    { title: "Back in a second", headline: "في أقل من ثانية", line: "لحد ما يوصل للسيرفر، ويرجعلك الفيديو… في أقل من ثانية.", motif: "machine", seconds: 6 },
  ],
};

export function scenarioFor(script: string): Scenario {
  const s = script.trim();
  if (s === SAVING.script) return SAVING;
  if (s === INTERNET.script) return INTERNET;
  if (s === INFLATION.script) return INFLATION;
  // Any other script: keep the inflation production's shape but show the person's own lines and title.
  const lines = s.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const first = lines[0] ?? "Your video";
  return {
    ...INFLATION,
    title: first.length > 48 ? `${first.slice(0, 46)}…` : first,
    script: s,
    summary: "A short explainer built from your script.",
    scenes: INFLATION.scenes.map((sc, i) => {
      const line = lines[i] ?? sc.line;
      return { ...sc, line, headline: line.length > 26 ? `${line.slice(0, 24)}…` : line, caption: undefined };
    }),
  };
}
