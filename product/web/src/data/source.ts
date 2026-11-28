// The only boundary between the UI and production data. Phase 2: SimulatedSource (src/mock). Phase 3: LiveSource,
// which reads the snapshot + SSE stream from the Flow Server and posts commands. Screens never know which one runs.

import type { Command, NewProductionRequest, Production, ProductionSummary } from "@syra-flow/shared";

export interface ProductionChannel {
  /** Undefined until the first snapshot arrives. */
  get(): Production | undefined;
  /** loading until the first snapshot; missing when the server has no such production. */
  phase(): "loading" | "ready" | "missing";
  subscribe(listener: () => void): () => void;
  send(command: Command): Promise<void>;
}

export type Readiness = "ready" | "missing" | "unknown";

export interface AppStatus {
  studio: "connected" | "not_running" | "needs_update" | "unknown";
  studioVersion?: string;
  studioMessage?: string;
  /** The Flow Server itself can't be reached (live source only). */
  offline?: boolean;
  director: Readiness;
  voice: Readiness;
  voiceProvider?: string;
}

export interface LookOption {
  id: string;
  name: string;
  note: string;
  thumbnailUrl: string;
  /** Every word on the look's info card, lowercased, for searching. */
  keywords?: string;
}

export interface VoiceOption {
  id: string;
  name: string;
  description: string;
}

/** When a skill is used, in the person's words (the server maps these to task kinds). */
export type SkillUseKey = "whole" | "story" | "look" | "scenes" | "review";

export interface SkillOption {
  id: string;
  title: string;
  description: string;
  category: string;
  version: string;
  /** Chosen by default for new productions. */
  on: boolean;
  /** Came with the app, added in the app, or one of the person's own Claude skills (read in place). */
  source: "built-in" | "added" | "claude";
  /** The Director's charter: always used, can't be turned off. */
  always: boolean;
  use: SkillUseKey[];
  hasFiles: boolean;
}

export interface StartOptions {
  looks: LookOption[];
  voices: VoiceOption[];
  sampleScripts: { label: string; script: string }[];
  skills: SkillOption[];
}

export interface SimulationControls {
  speed: number;
  setSpeed(speed: number): void;
  /** Development triggers for states that are hard to reach by hand. */
  trigger(productionId: string, what: "user_takes_over" | "studio_closes"): void;
  subscribe(listener: () => void): () => void;
}

export interface FlowSource {
  kind: "simulation" | "live";
  status(): AppStatus;
  options(): StartOptions;
  list(): ProductionSummary[];
  subscribeList(listener: () => void): () => void;
  create(request: NewProductionRequest): Promise<string>;
  channel(productionId: string): ProductionChannel | undefined;
  /** Status and start options change (Studio opens, a key is added): re-read them. */
  subscribeMeta(listener: () => void): () => void;
  /** Stages a reference file; returns the id to pass in referenceAssetIds. */
  upload?(file: File): Promise<string>;
  simulation?: SimulationControls;
}
