// Bulk production (docs/03-bulk-production.md): courses made from folders of scripts, several at a time.
// A course holds its lessons and the team's picks (style, voice, theme). Each lesson later runs as a production.
import type { RealScenes } from "./model.ts";

/** A primary + a secondary colour: the course's theme (§3.7). Hex, "#RRGGBB". */
export interface ThemeChoice {
  primary: string;
  secondary: string;
  /** A saved theme's name, when it came from one. */
  name?: string;
}

/**
 * The voice choice, as on the start screen: the Director chooses, Fish Audio, Google AI Studio, or "own": the team's own
 * voice-overs, one file per lesson from a folder (nothing is recorded).
 */
export type BulkVoiceRoute = "auto" | "fish" | "ai-studio" | "own";

/**
 * What the team picks for a course (or for every course of a batch): the same choices as a single production on the
 * start screen (look, voice, format, skills, direction), plus the course theme.
 */
export interface CoursePicks {
  /** A look from SYRA Studio's style library, or "auto" (the Director chooses). */
  lookId: string;
  lookName?: string;
  voice: BulkVoiceRoute;
  aspect: "16:9" | "9:16" | "1:1";
  theme: ThemeChoice;
  /** Optional direction for every lesson of the course. */
  directionPrompt?: string;
  /** The team's own skills for every lesson. */
  skills?: string[];
  /**
   * The team listens to every lesson's narration before anything of it goes into SYRA Studio (scenes, motion
   * graphics). On unless set to false.
   */
  listenFirst?: boolean;
  /**
   * A folder the team chose: every lesson's narration (Voices\L01 <title>.wav) and finished video are saved there by
   * themselves, in a subfolder named after the course, as soon as they are made. Nobody clicks Save.
   */
  saveFolder?: string;
  /** Realistic scenes from Google Flow for the course, with the credits approved for them (shared by its lessons). */
  realScenes?: RealScenes;
}

/** A format's frame size and SYRA Studio's name for it. */
export function aspectSize(aspect: CoursePicks["aspect"] | undefined): { width: number; height: number; studio: "landscape" | "vertical" | "square" } {
  if (aspect === "9:16") return { width: 1080, height: 1920, studio: "vertical" };
  if (aspect === "1:1") return { width: 1080, height: 1080, studio: "square" };
  return { width: 1920, height: 1080, studio: "landscape" };
}

/** Google AI Studio's speech voices, with the character AI Studio gives each (check the page: the list may grow). */
export const AI_STUDIO_VOICES: [string, string][] = [
  ["Zephyr", "bright"], ["Puck", "upbeat"], ["Charon", "informative"], ["Kore", "firm"], ["Fenrir", "excitable"], ["Leda", "youthful"],
  ["Orus", "firm"], ["Aoede", "breezy"], ["Callirrhoe", "easy-going"], ["Autonoe", "bright"], ["Enceladus", "breathy"], ["Iapetus", "clear"],
  ["Umbriel", "easy-going"], ["Algieba", "smooth"], ["Despina", "smooth"], ["Erinome", "clear"], ["Algenib", "gravelly"], ["Rasalgethi", "informative"],
  ["Laomedeia", "upbeat"], ["Achernar", "soft"], ["Alnilam", "firm"], ["Schedar", "even"], ["Gacrux", "mature"], ["Pulcherrima", "forward"],
  ["Achird", "friendly"], ["Zubenelgenubi", "casual"], ["Vindemiatrix", "gentle"], ["Sadachbia", "lively"], ["Sadaltager", "knowledgeable"], ["Sulafat", "warm"],
];

/** The one narrator a course uses for all its lessons, chosen once (§3.8); "own": the team's voice-overs. */
export interface CourseVoice {
  provider: "fish" | "ai-studio" | "own";
  /** Fish Audio's voice id, or AI Studio's voice name (Kore, Puck…). */
  voice: string;
  name: string;
  /** The delivery line every lesson is read with (AI Studio's style instructions). */
  style: string;
}

export type CourseLanguage = "ar" | "en" | "mixed";

/**
 * What the team gives for a course (owner, 2026-12-02): its scripts (SYRA Creative Flow makes the voice-overs), or its
 * voice-overs (no scripts: each lesson's text comes from its transcription).
 */
export type CourseSource = "scripts" | "voiceovers";

/** One lesson as read from the folder. */
export interface ScannedLesson {
  /** 1-based position in the course. */
  n: number;
  /** "L01" … */
  code: string;
  title: string;
  /** The script file's full path (read only: the team's files are never changed). */
  file: string;
  words: number;
  characters: number;
  language: CourseLanguage;
  warnings: string[];
  /** Its voice-over, when one sits beside the scripts (or in the voice-over folder) and matches this lesson. */
  voiceFile?: string;
  /** A voice-over lesson's length, when it could be measured. */
  durationSec?: number;
}

/** A folder of voice-overs matched to a course's lessons (by number, then title, then order). */
export interface VoiceScan {
  folder: string;
  /** Lesson script file → its voice-over file (full paths). */
  pairs: Record<string, string>;
  /** Voice-over files that matched no lesson (file names). */
  unmatched: string[];
  /** Lessons with no voice-over (script file paths). */
  missing: string[];
  errors: string[];
}

/** A course folder as the server read it, before anything is made. */
export interface CourseScan {
  folder: string;
  /** Scripts (the default) or voice-overs: in a voice-over course every lesson is an audio file. */
  source?: CourseSource;
  title: string;
  language: CourseLanguage;
  lessons: ScannedLesson[];
  overview?: { file: string; words: number };
  /** Problems that stop the course (no scripts, nothing readable). */
  errors: string[];
  /** Things worth a look (a skipped file, an odd length). */
  warnings: string[];
}

/** Where a lesson is, in the team's words (the dashboard's tiles, §4). */
export type LessonState = "waiting" | "voice" | "listen" | "designing" | "in_studio" | "rendering" | "done" | "needs_you";

/** One scene of a lesson, as Claude planned it (times in seconds of the narration: the voice starts at 0). */
export interface LessonScene {
  n: number;
  start: number;
  end: number;
  says: string;
  idea: string;
  onScreen: string[];
  device?: string;
  /** compositions/L03-s04.html once built. */
  file?: string;
  /** A realistic scene: the shot to make in Google Flow (who or what, the action, the place, the camera). */
  clip?: string;
  /** The clip in the course's Studio project (media/…), once made and brought in. */
  clipMedia?: string;
  /** Why the planned clip wasn't made (budget used up, a bad take): the scene is motion graphics instead. */
  clipSkipped?: string;
  /** Why it must be built again (from the lesson's review). */
  redo?: string;
}

export interface CourseLesson {
  n: number;
  code: string;
  title: string;
  /** The extracted text, in the course folder: scripts/L01.txt. */
  scriptFile: string;
  /** The team's original file. */
  sourceFile: string;
  /** The team's own voice-over for this lesson (read only; a copy is used), when the course has voice "own". */
  ownVoice?: string;
  words: number;
  language: CourseLanguage;
  state: LessonState;
  /** The finished video (full path), once rendered. */
  videoFile?: string;
  note?: string;
  /** Voice parts downloaded from Fish, in order (course-relative paths). */
  voiceParts?: string[];
  /** AI Studio narrations taken from Downloads, by content (size + hash): never taken twice. */
  voiceSources?: string[];
  /** The joined narration (course-relative path) and its length. */
  voiceFile?: string;
  voiceSec?: number;
  /** The team's note when it sent the narration back ("Record it again"), until it says "Sounds good". */
  voiceRedo?: string;
  /** The narration's path inside the Studio project (media/L03-voice.wav). */
  voiceMedia?: string;
  /** Word timings (course-relative JSON path) and their count. */
  wordsFile?: string;
  wordCount?: number;
  scenes?: LessonScene[];
  /** lesson-03.html in the Studio project, once assembled; its total length. */
  page?: string;
  totalSec?: number;
  reviewRounds?: number;
}

export type CourseStatus = "queued" | "running" | "paused" | "done" | "failed";

/**
 * The work of a course (docs/03-bulk-production.md §3.3–3.5): Claude's creative tasks and the server's own.
 * Ids are unique across courses: "<courseId>:L03-s04".
 */
export type CourseTaskKind =
  | "studio_setup"
  | "course_plan"
  | "course_voice"
  | "course_frame"
  | "lesson_voice"
  | "voice_join"
  /** The team listens to the narration: "Sounds good", or "Record it again" with a note. */
  | "voice_listen"
  | "lesson_transcribe"
  | "lesson_scenes"
  | "scene_clip"
  | "scene_build"
  | "lesson_assemble"
  | "lesson_review"
  | "lesson_render"
  /** The team looks at the course frame (stills) in the app: "Looks right", or notes for the master session. */
  | "frame_approve"
  /** The master session makes a real 3-second moment of lesson 1, the way every lesson will be made. */
  | "course_sample"
  | "sample_render"
  /** The team plays the sample in the app: "This is the course", or notes for the master session. */
  | "sample_approve"
  /** The master session compares every rendered lesson and sends fixes back to the lessons that don't match. */
  | "course_check";

/**
 * Who does a Claude task (docs/04-course-sessions.md): the course's master session, or the session of one lesson.
 * Google AI Studio narrations are the exception: they need a browser, so any Claude session with one makes them.
 */
export type SessionRole = "master" | "lesson";

const MASTER_KINDS: ReadonlySet<CourseTaskKind> = new Set(["course_plan", "course_voice", "course_frame", "course_sample", "course_check"]);

/** The session a Claude task belongs to: "<courseId>.master" or "<courseId>.L03". */
export function sessionFor(courseId: string, task: Pick<CourseTask, "kind" | "lesson">): string {
  return MASTER_KINDS.has(task.kind) || !task.lesson ? `${courseId}.master` : `${courseId}.L${String(task.lesson).padStart(2, "0")}`;
}

/** A session name read back: its course, its role and its lesson. Undefined for any other worker name. */
export function parseSession(name: string): { courseId: string; role: SessionRole; lesson?: number } | undefined {
  const m = name.match(/^(.+)\.(master|L(\d{2,3}))$/);
  if (!m) return undefined;
  return m[2] === "master" ? { courseId: m[1]!, role: "master" } : { courseId: m[1]!, role: "lesson", lesson: Number(m[3]) };
}

export type CourseTaskStatus = "waiting" | "ready" | "leased" | "running" | "done" | "failed";

export interface CourseTask {
  id: string;
  kind: CourseTaskKind;
  /** Who does it: a Claude worker (creative), the Flow server itself (mechanical), or the team in the app. */
  by: "claude" | "server" | "team";
  title: string;
  lesson?: number;
  scene?: number;
  deps: string[];
  status: CourseTaskStatus;
  attempts: number;
  lease?: { worker: string; token: string; until: string; since?: string };
  error?: string;
  /** A note for the next attempt (a review's reason to redo a scene). */
  note?: string;
  startedAt?: string;
  doneAt?: string;
}

/** The course plan Claude writes from all the scripts (§3.4 course_plan). */
export interface CoursePlan {
  arc: string;
  devices: { name: string; principle: string; example: string }[];
  lessons: { n: number; point: string; moments: string[]; reserved: string[] }[];
}

/** The course frame Claude designs once (§3.4 course_frame). */
export interface CourseFrame {
  introSec: number;
  outroSec: number;
  /** The visual and sound language every lesson follows. */
  styleMd: string;
  soundMap?: string;
  /** Course-relative paths of the frame templates (intro/outro carry {{fields}}). */
  files: { background: string; intro: string; outro: string; overlay: string };
  /** Stills of lesson 1's intro and outro (course-relative PNGs) for the team to approve. */
  stills?: string[];
}

/** The 3-second sample the master session makes for the team's approval (a real moment of lesson 1). */
export interface CourseSample {
  lesson: number;
  /** Where the moment starts in the lesson's narration (seconds) and how long it is. */
  start: number;
  duration: number;
  /** sample.html in the Studio project, and the rendered MP4 (course-relative) once made. */
  page?: string;
  video?: string;
}

/** A checkpoint the team answers in the app before the lessons are designed. */
export interface CourseCheckpoint {
  kind: "frame" | "sample";
  /** "waiting": the master session is still making it; "ready": the team's turn; "done": approved. */
  state: "waiting" | "ready" | "done";
  /** How many stills (frame) there are to show: GET /api/courses/:id/frame/:i. */
  stills?: number;
  /** The sample's video is ready to play: GET /api/courses/:id/sample. */
  video?: boolean;
  /** The team's last note, while the master session works on it. */
  note?: string;
  /** When the stills or the video were last made (a new version plays instead of the old one). */
  at?: string;
}

export interface Course {
  id: string;
  batchId: string;
  title: string;
  /** The team's folder (read only). */
  folder: string;
  /** Scripts (the voice-overs are made) or the team's voice-overs (no scripts; texts come from transcription). */
  source?: CourseSource;
  language: CourseLanguage;
  overview?: { file: string; words: number; textFile: string };
  lessons: CourseLesson[];
  picks: CoursePicks;
  status: CourseStatus;
  /** The course's SYRA Studio project (one per course, §3.6). */
  studio?: { projectId?: string; dir?: string; logoMedia?: string };
  /** The look in use: the team's pick, or the one the Director chose when the pick is "auto". */
  look?: { id: string; name: string };
  /** The course's narrator, chosen once for every lesson. */
  voice?: CourseVoice;
  /** The picked look's DESIGN.md (course-relative path), saved at setup. */
  lookFile?: string;
  /** The course's fonts as @font-face rules for compositions (url("../fonts/…")), from Studio's add_font. */
  fontFaces?: string;
  fontFamilies?: string[];
  plan?: CoursePlan;
  frame?: CourseFrame;
  sample?: CourseSample;
  /** The team's notes on the frame / the sample, while the master session works on them. */
  notes?: { frame?: string; sample?: string };
  /** Rounds of fixes the master session's final check sent to the lessons (one at most). */
  checkRounds?: number;
  /**
   * Courses are produced one at a time (owner, 2026-12-01): this course's lessons wait to be designed until this
   * earlier course is finished. Its master's frame and sample, and its voices, are made meanwhile.
   */
  queuedBehind?: { id: string; title: string };
  /**
   * Previews first (owner, 2026-12-02): no lesson of any course is designed while a course in production still has its
   * frame and 3-second sample to make, so the team reviews every course's preview in one sitting and then leaves the
   * PC to make them all. This is a course whose preview isn't made yet.
   */
  previewsFirst?: { id: string; title: string };
  /** Google Flow credits booked so far for realistic scenes (picks.realScenes.budget is the limit). */
  flowCredits?: { spent: number };
  tasks?: CourseTask[];
  createdAt: string;
  updatedAt: string;
}

/** Courses started together: one Start, one dashboard. */
export interface Batch {
  id: string;
  title: string;
  courseIds: string[];
  createdAt: string;
}

export interface CourseSummary {
  id: string;
  batchId: string;
  title: string;
  status: CourseStatus;
  language: CourseLanguage;
  lessons: {
    n: number;
    code: string;
    title: string;
    state: LessonState;
    note?: string;
    videoFile?: string;
    /** The joined narration's length, once there is one to listen to. */
    voiceSec?: number;
    /** What the team asked for when it sent the narration back ("Record it again"), until the new one is made. */
    voiceRedo?: string;
    /** When the narration was last made (a new recording gets a new time, so the app plays the new one). */
    voiceAt?: string;
  }[];
  picks: CoursePicks;
  look?: { id: string; name: string };
  voice?: CourseVoice;
  /** Tasks done / all, for an honest progress count. */
  progress?: { done: number; total: number };
  /** The frame and sample approvals (courses started before them have none). */
  checkpoints?: CourseCheckpoint[];
  updatedAt: string;
}

/** One Claude session of a course, as the app shows it. */
export interface SessionView {
  name: string;
  courseId: string;
  role: SessionRole;
  lesson?: number;
  /** running: a Claude process works now; queued: it has work and waits for a free place; resting: nothing to do now; done. */
  state: "running" | "queued" | "resting" | "done";
  /** The step it is on (running), or about to start (queued). */
  task?: string;
  since?: string;
}

/** The New batch screen's request (POST /api/batches). */
export interface NewBatchRequest {
  title?: string;
  courses: {
    folder: string;
    title: string;
    /** The lesson order the team confirmed: script file paths (voice-over files for a voice-over course), first lesson first. */
    lessonFiles: string[];
    /** Scripts (default: the voice-overs are made) or the team's voice-overs (no scripts). */
    source?: CourseSource;
    /** The team's own voice-overs (voice "own"): lesson script file → its voice-over file. */
    voiceFiles?: Record<string, string>;
    /** Per-course picks; without them the batch's picks are used. */
    picks?: CoursePicks;
  }[];
  picks?: CoursePicks;
}

/** What the course page shows beside the course itself: who works on it now, what happened, and the choices made. */
export interface CourseActivity {
  /** Claude workers holding a task of this course right now. */
  working: { worker: string; task: string; lesson?: number; since?: string }[];
  /** Newest first, in plain words. */
  activity: { at: string; text: string; lesson?: number }[];
  /** The creative choices the workers recorded (flow_work_decide), newest first. */
  decisions: { at: string; topic: string; choice: string; reason: string; lesson?: number }[];
  /** The course's sessions (its master and one per lesson) and the frame and sample approvals. */
  sessions?: SessionView[];
  checkpoints?: CourseCheckpoint[];
}

/**
 * The installed app's own updates (desktop app only): new versions are downloaded quietly from GitHub, then the team
 * chooses when to restart. "unavailable": not the installed app (a dev run), so there is nothing to update.
 */
export interface AppUpdate {
  state: "unavailable" | "idle" | "checking" | "downloading" | "ready" | "error";
  /** The running version. */
  current?: string;
  /** The new version, while downloading or once ready. */
  version?: string;
  percent?: number;
  message?: string;
  checkedAt?: string;
}

/** A saved primary + secondary pair ("Soft Skills"). */
export interface SavedTheme {
  name: string;
  primary: string;
  secondary: string;
}
