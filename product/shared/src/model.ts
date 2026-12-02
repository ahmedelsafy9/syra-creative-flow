// The production model: what one production is, as the Flow Server stores it and the UI shows it.
// docs/01-architecture.md §7.2. Plain data only (JSON-safe), so it can live in production.json and travel over SSE.

export type Aspect = "16:9" | "9:16" | "1:1";
export type ApprovalMode = "guided" | "autopilot";

export type ProductionStatus =
  | "draft"
  | "running"
  | "paused"
  | "waiting_for_user"
  | "failed"
  | "completed"
  | "cancelled";

export type TaskStatus =
  | "pending"
  | "queued"
  | "running"
  | "completed"
  | "failed"
  | "needs_review"
  | "waiting_for_approval"
  | "skipped"
  | "cancelled"
  | "stale";

/** What the UI shows for a stage (derived from its tasks, never stored). */
export type StageState =
  | "not_started"
  | "queued"
  | "running"
  | "completed"
  | "failed"
  | "needs_review"
  | "waiting_for_approval";

export type TaskKind =
  | "analyze_script"
  | "creative_direction"
  | "plan_scenes"
  | "voice"
  | "voice_review"
  | "transcribe_voice"
  | "image"
  | "studio_setup"
  | "build_scene"
  | "assemble"
  | "review"
  | "preview_gate"
  | "render";

export type StageKind =
  | "understand"
  | "direction"
  | "voice"
  | "scenes"
  | "visuals"
  | "build"
  | "quality"
  | "preview"
  | "render";

export type Executor = "director" | "capability" | "studio";

export interface AssetRef {
  assetId: string;
}

export type AssetKind = "script" | "reference" | "voice" | "image" | "frame" | "contact_sheet" | "video" | "data";

export interface Asset {
  id: string;
  kind: AssetKind;
  title: string;
  /** Served by GET /api/productions/:id/files/:assetId. The mock uses data: URLs. */
  url: string;
  mime: string;
  createdAt: string;
  taskId?: string;
  sceneId?: string;
  durationSec?: number;
  width?: number;
  height?: number;
  /** Where it came from, for Details: provider and model, or "SYRA Studio", or "You". */
  source?: string;
  costUsd?: number | null;
  /** Mock assets are marked so the UI can say they are not real files. */
  simulated?: boolean;
  /** The file's name inside the production's assets folder (server side; the UI uses `url`). */
  file?: string;
}

export interface VoiceChoice {
  provider: string;
  voiceName: string;
  description: string;
  sampleAssetId?: string;
  voiceId?: string;
  /** One short line of delivery direction for the voice provider. */
  delivery?: string;
  /** How the voice is made: the Fish Audio connector, Google AI Studio in the browser, or the person's recording. */
  route?: "fish" | "ai-studio" | "own";
}

/** One beat's creative intention (creative-direction skill 2.0): what it is for and how it is shown. */
export interface BeatIntent {
  beat: string;
  purpose: string;
  feel: string;
  image: string;
  treatment: "literal" | "metaphor" | "symbol" | "abstract" | "data";
  shot: string;
  transition: string;
}

/**
 * The creative concept of a production (creative-direction skill 2.0): the idea, how it is told and shown inside the
 * chosen SYRA Studio look, and an intention for every beat. Directions chosen before 2.0 have none.
 */
export interface DirectionConcept {
  idea: string;
  interpretation: string;
  journey: string[];
  motifs: { name: string; meaning: string; inStyle: string }[];
  styleGrammar: string;
  camera: string;
  motion: string;
  hook: string;
  peaks?: string[];
  payoff: string;
  variety: string;
  beats: BeatIntent[];
  rejected: { idea: string; why: string }[];
  production?: string;
}

export interface CreativeDirection {
  summary: string;
  tone: string;
  audience: string;
  look: { styleIds: string[]; name: string; note: string; thumbnailAssetId?: string };
  voice: VoiceChoice;
  pacing: string;
  durationTargetSec: number;
  sceneCount: number;
  why: string;
  /** The creative concept (creative-direction 2.0); absent in directions chosen before it. */
  concept?: DirectionConcept;
}

export interface Stage {
  id: string;
  kind: StageKind;
  title: string;
  /** One line under the title while nothing more specific is known. */
  blurb: string;
  taskIds: string[];
}

export interface UserFacingError {
  message: string;
  /** What the person can do about it, in one sentence. */
  hint?: string;
  retryable: boolean;
  code?: string;
}

export interface TaskAttempt {
  n: number;
  startedAt: string;
  endedAt?: string;
  error?: UserFacingError;
  costUsd?: number;
}

export interface SkillUse {
  id: string;
  title: string;
  version: string;
}

export interface Task {
  id: string;
  stageId: string;
  kind: TaskKind;
  title: string;
  /** Why the Director planned it, in plain words. */
  why: string;
  deps: string[];
  status: TaskStatus;
  executor: Executor;
  skills: SkillUse[];
  sceneId?: string;
  output?: { summary?: string; assetIds?: string[] };
  attempts: TaskAttempt[];
  /** Only from real signals (Studio job_status, scene i of N). Absent means indeterminate. */
  progress?: { fraction?: number; label: string };
  startedAt?: string;
  endedAt?: string;
}

export interface Plan {
  version: number;
  summary: string;
  stages: Stage[];
  tasks: Task[];
}

export interface Decision {
  id: string;
  at: string;
  topic: string;
  choice: string;
  reason: string;
  options?: string[];
}

export interface ApprovalOption {
  id: string;
  label: string;
  description?: string;
  recommended?: boolean;
}

export type ApprovalKind = "direction" | "voice" | "preview" | "spend" | "choice";

export interface Approval {
  id: string;
  kind: ApprovalKind;
  taskId?: string;
  question: string;
  why: string;
  options: ApprovalOption[];
  /** Assets that help decide: look thumbnail, voice sample, frames. */
  assetIds: string[];
  allowNote: boolean;
  status: "open" | "resolved";
  createdAt: string;
  resolution?: { choice: string; note?: string; at: string };
}

export interface SceneSummary {
  id: string;
  index: number;
  title: string;
  /** The narration words the scene covers (Arabic for the first milestone). */
  line: string;
  startSec: number;
  endSec: number;
  frameAssetId?: string;
  /** The plan for the scene, kept for whoever builds it (scene plans from before 2.0 kept only the fields above). */
  visual?: string;
  onScreen?: string;
  motion?: string;
  media?: "motion" | "image" | "clip";
  /** Creative-direction 2.0: what the scene is for, and its variety tags. */
  purpose?: string;
  composition?: string;
  camera?: string;
  transition?: string;
  metaphor?: string;
  motif?: string;
}

export type StudioConnection = "unknown" | "connected" | "not_running" | "needs_update" | "busy";

export interface StudioLink {
  connection: StudioConnection;
  projectTitle?: string;
  projectDir?: string;
  projectId?: string;
  /** Latest still rendered by Studio (render_frame / contact_sheet). */
  lastFrameAssetId?: string;
  /** The person pressed "Take over" in Studio during an agent task. */
  userTookOver?: boolean;
  /** Production assets brought into the Studio project: asset id → the file's path in the project (Studio's media id). */
  media?: { assetId: string; path: string }[];
  /** Studio's word timing of the narration, saved as a data asset. */
  transcriptAssetId?: string;
}

export interface ActivityLine {
  at: string;
  text: string;
  taskId?: string;
}

export interface QualityFinding {
  severity: "info" | "warning" | "error";
  message: string;
  where?: string;
  fixed?: boolean;
}

export interface ProductionInput {
  script: string;
  language: string;
  aspect: Aspect;
  style?: string;
  voice?: string;
  instructions?: string;
  /** The person's direction prompt: the feel they want (mood, pace, audience, references), in their own words. */
  directionPrompt?: string;
  referenceAssetIds: string[];
  approvals: ApprovalMode;
  /** The skills chosen for this production (ids). Absent in productions made before skills could be chosen. */
  skills?: string[];
  /** A folder the person chose: the narration and the final video are saved there by themselves. */
  saveFolder?: string;
  /**
   * Realistic scenes from Google Flow, mixed into the motion graphics: the person approved spending up to `budget`
   * Flow credits on them before the production started (it may run with nobody watching). Absent: none.
   */
  realScenes?: RealScenes;
}

/** Realistic scenes from Google Flow and the credits approved for them (a video, or a whole course). */
export interface RealScenes {
  budget: number;
}

export interface Production {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  status: ProductionStatus;
  /** Last event applied. */
  seq: number;
  input: ProductionInput;
  directorState: "idle" | "thinking" | "working" | "waiting" | "done";
  activity: ActivityLine[];
  analysis?: {
    summary: string;
    keyPoints: string[];
    estimatedDurationSec: number;
    language: string;
    languageCode?: string;
    audience?: string;
    /** The script prepared for speech (same words; numbers and symbols written out). */
    narration?: string;
    risks?: string[];
  };
  direction?: CreativeDirection;
  plan?: Plan;
  scenes: SceneSummary[];
  studio: StudioLink;
  assets: Asset[];
  decisions: Decision[];
  approvals: Approval[];
  skillsLoaded: SkillUse[];
  quality?: { status: "running" | "passed" | "issues"; findings: QualityFinding[] };
  render?: { status: "running" | "completed" | "failed"; fraction?: number; label?: string; timeLeftSec?: number };
  cost: { spentUsd: number; limitUsd: number | null };
  /** Google Flow credits booked so far for realistic scenes (input.realScenes.budget is the limit). */
  flowCredits?: { spent: number };
  output?: { videoAssetId: string; durationSec: number; renderedAt: string; studioRenderPath: string };
  error?: UserFacingError;
  /** Why the production is paused, when the person didn't pause it themselves. */
  pauseReason?: string;
}

/** What the start screen sends. */
export interface NewProductionRequest {
  script: string;
  aspect: Aspect;
  style?: string;
  voice?: string;
  instructions?: string;
  directionPrompt?: string;
  referenceAssetIds: string[];
  /** The person's own voice-over, uploaded with the production (POST /api/uploads); it becomes the narration. */
  voiceUploadId?: string;
  /** Where the narration and the final video are saved by themselves (a folder on this PC). */
  saveFolder?: string;
  /** Realistic scenes from Google Flow, with the credits approved for them. */
  realScenes?: RealScenes;
  approvals: ApprovalMode;
  /** Skill ids for this production; absent means the ones that are on in Settings. */
  skills?: string[];
}

/** A row in the recent-productions list. */
export interface ProductionSummary {
  id: string;
  title: string;
  status: ProductionStatus;
  updatedAt: string;
  durationSec?: number;
  thumbnailUrl?: string;
}
