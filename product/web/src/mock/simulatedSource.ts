// Development only: a FlowSource backed by scripted runs. Swapped for the live source in Phase 3.

import type { NewProductionRequest, ProductionSummary } from "@syra-flow/shared";
import type { AppStatus, FlowSource, ProductionChannel, SimulationControls, StartOptions } from "../data/source.ts";
import { LOOKS, lookThumb } from "./frames.ts";
import { SimulatedRun } from "./runner.ts";
import { INFLATION, INTERNET, SAVING, scenarioFor } from "./scenarios.ts";

const DAY = 86_400_000;

export function createSimulatedSource(): FlowSource {
  const runs = new Map<string, SimulatedRun>();
  const listListeners = new Set<() => void>();
  const simListeners = new Set<() => void>();
  let speed = 1;
  let counter = 0;
  let listCache: ProductionSummary[] = [];

  const notifyList = () => {
    listCache = [...runs.values()]
      .map((r) => r.get())
      .map((p) => ({
        id: p.id,
        title: p.title,
        status: p.status,
        updatedAt: p.updatedAt,
        durationSec: p.output?.durationSec ?? p.analysis?.estimatedDurationSec,
        thumbnailUrl: p.assets.find((a) => a.id === (p.scenes[0]?.frameAssetId ?? p.direction?.look.thumbnailAssetId))?.url,
      }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    for (const l of listListeners) l();
  };

  function start(req: NewProductionRequest, opts: Omit<ConstructorParameters<typeof SimulatedRun>[3], "speed"> = {}): string {
    const id = `p-${Date.now().toString(36)}-${++counter}`;
    const run = new SimulatedRun(id, req, scenarioFor(req.script), { ...opts, speed: () => speed });
    runs.set(id, run);
    let pending = false;
    run.subscribe(() => {
      if (pending) return;
      pending = true;
      queueMicrotask(() => {
        pending = false;
        notifyList();
      });
    });
    void run.run();
    notifyList();
    return id;
  }

  // Seeds: one finished production and one waiting for an answer, so the list and the finished state can be seen at once.
  start({ script: SAVING.script, aspect: "9:16", referenceAssetIds: [], approvals: "guided" }, { instant: true, autoAnswer: true, virtualStart: Date.now() - 2 * DAY });
  start({ script: INTERNET.script, aspect: "16:9", referenceAssetIds: [], approvals: "guided" }, { instant: true, goLiveAtFirstQuestion: true, virtualStart: Date.now() - 3 * 3600_000 });

  const simulation: SimulationControls = {
    get speed() {
      return speed;
    },
    setSpeed(s: number) {
      speed = s;
      for (const l of simListeners) l();
    },
    trigger(productionId, what) {
      runs.get(productionId)?.trigger(what);
    },
    subscribe(l) {
      simListeners.add(l);
      return () => simListeners.delete(l);
    },
  };

  const status: AppStatus = { studio: "connected", studioVersion: "0.5.0-beta.3", director: "ready", voice: "ready", voiceProvider: "Fish Audio" };

  const options: StartOptions = {
    looks: Object.entries(LOOKS).map(([id, l]) => ({
      id,
      name: l.name,
      note: id === "calm-serif" ? "Soft, reassuring, large serif headlines" : id === "data-charts" ? "Clear numbers and simple charts" : "Technical drawings on deep blue",
      thumbnailUrl: lookThumb(id),
    })),
    voices: [
      { id: "warm", name: "Warm Egyptian narrator", description: "Male, unhurried, friendly" },
      { id: "calm", name: "Calm Egyptian narrator", description: "Female, clear and gentle" },
    ],
    sampleScripts: [
      { label: "Inflation, in Egyptian Arabic", script: INFLATION.script },
      { label: "Saving from your first salary", script: SAVING.script },
    ],
    skills: [
      { id: "director", title: "Director's charter", description: "The AI Director's working standards.", category: "core", version: "1.1.0", on: true, source: "built-in", always: true, use: ["whole"], hasFiles: false },
      { id: "script-analysis", title: "Script analysis", description: "Reading a script and planning the production from it.", category: "story", version: "1.1.0", on: true, source: "built-in", always: false, use: ["story"], hasFiles: false },
      { id: "egyptian-arabic-explainer", title: "Egyptian Arabic explainers", description: "Writing, voicing and showing explainers in Egyptian Arabic.", category: "language", version: "1.0.0", on: true, source: "built-in", always: false, use: ["story", "look", "scenes", "review"], hasFiles: false },
      { id: "hyperframes-motion-design", title: "Motion design in SYRA Studio", description: "Building each scene as HyperFrames motion graphics.", category: "motion", version: "1.0.0", on: true, source: "built-in", always: false, use: ["scenes", "review"], hasFiles: false },
      { id: "hyper-pro", title: "Hyper pro", description: "Whiteboard animation where a real hand draws every element on the word that says it.", category: "general", version: "1.0.0", on: false, source: "claude", always: false, use: ["whole"], hasFiles: true },
      { id: "animate", title: "Animate", description: "Motion graphics over an already-cut talking-head video.", category: "general", version: "1.0.0", on: false, source: "claude", always: false, use: ["whole"], hasFiles: true },
    ],
  };

  return {
    kind: "simulation",
    status: () => status,
    options: () => options,
    list: () => listCache,
    subscribeList(l) {
      listListeners.add(l);
      return () => listListeners.delete(l);
    },
    async create(req) {
      // The live demo shows a voice failure that needs Retry, so that path can be reviewed.
      return start(req, { failVoiceOnce: true });
    },
    channel(id): ProductionChannel | undefined {
      const run = runs.get(id);
      if (!run) return undefined;
      return { get: () => run.get(), phase: () => "ready", subscribe: (l) => run.subscribe(l), send: (c) => run.send(c) };
    },
    subscribeMeta: () => () => {},
    simulation,
  };
}
