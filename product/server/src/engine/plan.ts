// The plan is data the Director writes from a fixed vocabulary of task kinds (docs/01-architecture.md §7.3).
// This file owns the vocabulary, how kinds group into the stages the person sees, and the checks a plan must pass.

import type { Plan, Stage, StageKind, Task, TaskKind } from "@syra-flow/shared";
import { z } from "zod";

export const KIND_INFO: Record<TaskKind, { stage: StageKind; executor: Task["executor"]; studioEdit: boolean; implemented: boolean }> = {
  analyze_script: { stage: "understand", executor: "director", studioEdit: false, implemented: true },
  creative_direction: { stage: "direction", executor: "director", studioEdit: false, implemented: true },
  voice: { stage: "voice", executor: "capability", studioEdit: false, implemented: true },
  voice_review: { stage: "voice", executor: "director", studioEdit: false, implemented: true },
  studio_setup: { stage: "voice", executor: "studio", studioEdit: true, implemented: true },
  transcribe_voice: { stage: "voice", executor: "studio", studioEdit: false, implemented: true },
  plan_scenes: { stage: "scenes", executor: "director", studioEdit: false, implemented: false },
  image: { stage: "visuals", executor: "capability", studioEdit: false, implemented: false },
  build_scene: { stage: "build", executor: "director", studioEdit: true, implemented: false },
  assemble: { stage: "build", executor: "studio", studioEdit: true, implemented: false },
  review: { stage: "quality", executor: "director", studioEdit: false, implemented: false },
  preview_gate: { stage: "preview", executor: "director", studioEdit: false, implemented: false },
  render: { stage: "render", executor: "studio", studioEdit: false, implemented: false },
};

const STAGES: { kind: StageKind; title: string; blurb: string }[] = [
  { kind: "understand", title: "Understand the script", blurb: "What it says, who it's for, how long it runs" },
  { kind: "direction", title: "Creative direction", blurb: "Look, tone, voice and pacing" },
  { kind: "voice", title: "Narration", blurb: "Voice, your listen, then every word timed in SYRA Studio" },
  { kind: "scenes", title: "Scene plan", blurb: "Scenes anchored to the narration" },
  { kind: "visuals", title: "Pictures", blurb: "Images the scenes need" },
  { kind: "build", title: "Build in SYRA Studio", blurb: "Each scene composed and animated in your project" },
  { kind: "quality", title: "Quality check", blurb: "Frames, text, timing and sound" },
  { kind: "preview", title: "Your preview", blurb: "Watch it in SYRA Studio before the final render" },
  { kind: "render", title: "Final render", blurb: "SYRA Studio renders the video" },
];

export const ANALYZE_TASK_ID = "t-analyze";

export function initialPlan(): Plan {
  const t = task(ANALYZE_TASK_ID, "analyze_script", "Read and understand the script", "Everything else depends on knowing the idea, the audience and the length.", [], []);
  return { version: 1, summary: "Reading the script first", stages: stagesFor([t]), tasks: [t] };
}

export const PlannedTask = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,40}$/, "ids are short kebab-case, e.g. voice or scene-2"),
  kind: z.enum(Object.keys(KIND_INFO) as [TaskKind, ...TaskKind[]]),
  title: z.string().min(3).max(80),
  why: z.string().min(3).max(240),
  deps: z.array(z.string()).max(12),
  skills: z.array(z.string()).max(6).default([]),
  scene: z.number().int().min(1).max(30).optional(),
});
export type PlannedTask = z.infer<typeof PlannedTask>;

/** Builds the next plan version from the Director's tasks; throws with a plain reason when the plan can't run. */
export function planFromDirector(current: Plan, planned: PlannedTask[], summary: string, skillVersion: (id: string) => Task["skills"][number] | undefined): Plan {
  // Finished work stays, and so does the analysis (it is still running while it writes this plan).
  const keep = current.tasks.filter((t) => t.status === "completed" || t.id === ANALYZE_TASK_ID);
  const ids = new Map<string, string>(); // planner id → task id
  for (const p of planned) {
    if (p.kind === "analyze_script") throw new Error("The script is already analysed: don't plan analyze_script again.");
    const id = `t-${p.id}`;
    if (ids.has(p.id) || keep.some((k) => k.id === id)) throw new Error(`Two tasks share the id "${p.id}".`);
    ids.set(p.id, id);
  }
  const tasks: Task[] = [...keep];
  for (const p of planned) {
    const deps = p.deps.map((d) => {
      if (d === "analyze" || d === ANALYZE_TASK_ID || d === "analyze-script") return ANALYZE_TASK_ID;
      const id = ids.get(d);
      if (!id) throw new Error(`Task "${p.id}" depends on "${d}", which isn't in the plan.`);
      return id;
    });
    const skills = p.skills.map((s) => skillVersion(s)).filter((s): s is Task["skills"][number] => !!s);
    tasks.push({ ...task(ids.get(p.id)!, p.kind, p.title, p.why, deps.length ? deps : [ANALYZE_TASK_ID], skills), ...(p.scene ? { sceneId: `sc-${p.scene}` } : {}) });
  }
  withVoiceReview(tasks);
  checkGraph(tasks);
  if (tasks.filter((t) => t.kind === "render").length > 1) throw new Error("A plan renders once.");
  if (tasks.filter((t) => t.kind === "creative_direction").length !== 1) throw new Error("A plan needs exactly one creative_direction task.");
  return { version: current.version + 1, summary, stages: stagesFor(tasks), tasks };
}

export const VOICE_REVIEW_TASK_ID = "t-voice-review";

/**
 * The person always hears the whole narration before anything is built on it. After each voice task the plan gets a
 * "Listen to the narration" step (unless the Director planned one), and whatever waited on the voice waits on it.
 */
function withVoiceReview(tasks: Task[]) {
  for (const voice of tasks.filter((t) => t.kind === "voice")) {
    let review = tasks.find((t) => t.kind === "voice_review" && t.deps.includes(voice.id));
    if (!review) {
      const id = tasks.some((t) => t.id === VOICE_REVIEW_TASK_ID) ? `${VOICE_REVIEW_TASK_ID}-${voice.id.replace(/^t-/, "")}` : VOICE_REVIEW_TASK_ID;
      review = task(id, "voice_review", "Listen to the narration", "You hear the whole voice-over before anything is built on it.", [voice.id], []);
      tasks.splice(tasks.indexOf(voice) + 1, 0, review);
    }
    for (const t of tasks) if (t !== review && t.status !== "completed" && t.deps.includes(voice.id)) t.deps = [...new Set(t.deps.map((d) => (d === voice.id ? review!.id : d)))];
  }
}

function checkGraph(tasks: Task[]) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const state = new Map<string, 1 | 2>();
  const visit = (id: string, path: string[]) => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) throw new Error(`The plan has a loop: ${[...path, id].join(" → ")}.`);
    state.set(id, 1);
    for (const d of byId.get(id)?.deps ?? []) {
      if (!byId.has(d)) throw new Error(`"${id}" depends on "${d}", which isn't in the plan.`);
      visit(d, [...path, id]);
    }
    state.set(id, 2);
  };
  for (const t of tasks) visit(t.id, []);
}

export function stagesFor(tasks: Task[]): Stage[] {
  return STAGES.flatMap((s) => {
    const ids = tasks.filter((t) => KIND_INFO[t.kind].stage === s.kind).map((t) => t.id);
    return ids.length ? [{ id: `s-${s.kind}`, kind: s.kind, title: s.title, blurb: s.blurb, taskIds: ids }] : [];
  });
}

function task(id: string, kind: TaskKind, title: string, why: string, deps: string[], skills: Task["skills"]): Task {
  return { id, stageId: `s-${KIND_INFO[kind].stage}`, kind, title, why, deps, status: "pending", executor: KIND_INFO[kind].executor, skills, attempts: [] };
}

/**
 * After plan_scenes: one build_scene task per scene, chained in order. The Director planned its build tasks before the
 * scenes existed; unfinished ones are replaced, and anything that waited on them waits on the last scene instead.
 */
export function expandScenes(plan: Plan, sceneCount: number): Plan {
  const builds = plan.tasks.filter((t) => t.kind === "build_scene");
  if (builds.some((t) => t.status === "completed" || t.status === "running")) return plan;
  const ids = new Set(builds.map((t) => t.id));
  const baseDeps = [...new Set(builds.flatMap((t) => t.deps).filter((d) => !ids.has(d)))];
  const planScenes = plan.tasks.find((t) => t.kind === "plan_scenes");
  if (planScenes && !baseDeps.includes(planScenes.id)) baseDeps.push(planScenes.id);
  const skills = builds[0]?.skills ?? [];
  const fresh: Task[] = Array.from({ length: sceneCount }, (_, i) => ({
    ...task(`t-scene-${i + 1}`, "build_scene", `Scene ${i + 1}`, "Composed and animated in SYRA Studio, timed to the narration.", i ? [`t-scene-${i}`, ...baseDeps] : baseDeps, skills),
    sceneId: `sc-${i + 1}`,
  }));
  const last = fresh.at(-1)?.id;
  const rest = plan.tasks.filter((t) => !ids.has(t.id)).map((t) => (t.deps.some((d) => ids.has(d)) && last ? { ...t, deps: [...new Set([...t.deps.filter((d) => !ids.has(d)), last])] } : t));
  const idx = rest.findIndex((t) => t.kind === "plan_scenes");
  const tasks = [...rest.slice(0, idx + 1), ...fresh, ...rest.slice(idx + 1)];
  checkGraph(tasks);
  return { ...plan, version: plan.version + 1, stages: stagesFor(tasks), tasks };
}

/** Every task that depends, directly or not, on `id`. */
export function downstream(tasks: Task[], id: string): string[] {
  const out = new Set<string>();
  let frontier = [id];
  while (frontier.length) {
    const next: string[] = [];
    for (const t of tasks) if (!out.has(t.id) && t.deps.some((d) => frontier.includes(d))) (out.add(t.id), next.push(t.id));
    frontier = next;
  }
  return [...out];
}
