// Variety with cohesion (creative-direction skill 2.0): a scene plan the app refuses when it repeats itself. Each
// planned scene names its composition, camera move, transition and metaphor in a few words; neighbours must differ,
// no composition may dominate, and a metaphor may return only as one of the direction's declared motifs. The style's
// signature transition may repeat when the direction names it. The agent gets the reasons and fixes the plan.

import type { DirectionConcept } from "@syra-flow/shared";

export interface VarietyScene {
  composition: string;
  camera: string;
  transition: string;
  metaphor?: string;
  motif?: string;
}

const norm = (s: string | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
/** A camera that doesn't move: holding still in two neighbouring scenes is a choice, not a repetition. */
const STILL = /^(still|static|none|hold|held|locked|locked off|no move|no camera move)$/;
/** The last scene's "transition" may be its ending. */
const ENDING = /^(end|ending|none|cut to black|fade out|out)$/;

export function varietyProblems(scenes: VarietyScene[], concept?: Pick<DirectionConcept, "motifs" | "styleGrammar">): string[] {
  const n = scenes.length;
  const problems: string[] = [];
  if (n < 2) return problems;
  const motifs = (concept?.motifs ?? []).map((m) => norm(m.name));
  for (let i = 1; i < n; i++) {
    const a = scenes[i - 1]!;
    const b = scenes[i]!;
    if (norm(a.composition) && norm(a.composition) === norm(b.composition)) problems.push(`scenes ${i} and ${i + 1} both use the composition "${b.composition}": neighbours must look different`);
    if (norm(a.camera) && norm(a.camera) === norm(b.camera) && !STILL.test(norm(b.camera))) problems.push(`scenes ${i} and ${i + 1} both use the camera move "${b.camera}"`);
  }
  const most = Math.max(2, Math.ceil(n / 3));
  const counts = new Map<string, number>();
  for (const s of scenes) if (norm(s.composition)) counts.set(norm(s.composition), (counts.get(norm(s.composition)) ?? 0) + 1);
  for (const [c, k] of counts) if (k > most) problems.push(`the composition "${c}" is used in ${k} of ${n} scenes (at most ${most})`);
  const byMetaphor = new Map<string, number[]>();
  scenes.forEach((s, i) => {
    if (norm(s.metaphor)) byMetaphor.set(norm(s.metaphor), [...(byMetaphor.get(norm(s.metaphor)) ?? []), i + 1]);
    if (norm(s.motif) && motifs.length && !motifs.includes(norm(s.motif))) problems.push(`scene ${i + 1}'s motif "${s.motif}" isn't one of the direction's motifs (${concept!.motifs.map((m) => m.name).join(", ")})`);
  });
  for (const [m, at] of byMetaphor) {
    if (at.length < 2) continue;
    const declared = motifs.includes(m) || at.every((k) => motifs.includes(norm(scenes[k - 1]!.motif)));
    if (!declared) problems.push(`the metaphor "${m}" appears in scenes ${at.join(", ")} without being one of the direction's motifs: make it a motif (each return changes it) or change one`);
  }
  const changes = scenes.slice(0, -1).map((s) => norm(s.transition)).filter((t) => t && !ENDING.test(t));
  if (changes.length >= 3 && new Set(changes).size === 1 && !norm(concept?.styleGrammar).includes(changes[0]!)) {
    problems.push(`every scene change uses "${changes[0]}": vary the transitions, or name it in the direction's styleGrammar as the look's signature transition`);
  }
  return problems;
}
