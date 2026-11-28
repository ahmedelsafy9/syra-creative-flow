// Bulk production (docs/03-bulk-production.md): courses made from folders of scripts, several at a time.
// A course holds its lessons and the team's picks (style, voice, theme). Each lesson later runs as a production.

/** A primary + a secondary colour: the course's theme (§3.7). Hex, "#RRGGBB". */
export interface ThemeChoice {
  primary: string;
  secondary: string;
  /** A saved theme's name, when it came from one. */
  name?: string;
}

/** What the team picks for a course (or for every course of a batch). */
export interface CoursePicks {
  /** A look from SYRA Studio's style library. */
  lookId: string;
  lookName?: string;
  /** A voice from the voice list (Settings → voices). */
  voiceId: string;
  voiceName?: string;
  theme: ThemeChoice;
  /** Optional direction for every lesson of the course. */
  directionPrompt?: string;
  /** The team's own skills for every lesson. */
  skills?: string[];
}

export type CourseLanguage = "ar" | "en" | "mixed";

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
}

/** A course folder as the server read it, before anything is made. */
export interface CourseScan {
  folder: string;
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
export type LessonState = "waiting" | "voice" | "designing" | "in_studio" | "rendering" | "done" | "needs_you";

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
  words: number;
  language: CourseLanguage;
  state: LessonState;
  /** The finished video (full path), once rendered. */
  videoFile?: string;
  note?: string;
  /** Voice parts downloaded from Fish, in order (course-relative paths). */
  voiceParts?: string[];
  /** The joined narration (course-relative path) and its length. */
  voiceFile?: string;
  voiceSec?: number;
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
  | "course_frame"
  | "lesson_voice"
  | "voice_join"
  | "lesson_transcribe"
  | "lesson_scenes"
  | "scene_build"
  | "lesson_assemble"
  | "lesson_review"
  | "lesson_render";

export type CourseTaskStatus = "waiting" | "ready" | "leased" | "running" | "done" | "failed";

export interface CourseTask {
  id: string;
  kind: CourseTaskKind;
  /** Who does it: a Claude worker (creative) or the Flow server itself (mechanical). */
  by: "claude" | "server";
  title: string;
  lesson?: number;
  scene?: number;
  deps: string[];
  status: CourseTaskStatus;
  attempts: number;
  lease?: { worker: string; token: string; until: string };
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
}

export interface Course {
  id: string;
  batchId: string;
  title: string;
  /** The team's folder (read only). */
  folder: string;
  language: CourseLanguage;
  overview?: { file: string; words: number; textFile: string };
  lessons: CourseLesson[];
  picks: CoursePicks;
  status: CourseStatus;
  /** The course's SYRA Studio project (one per course, §3.6). */
  studio?: { projectId?: string; dir?: string; logoMedia?: string };
  /** The picked look's DESIGN.md (course-relative path), saved at setup. */
  lookFile?: string;
  /** The course's fonts as @font-face rules for compositions (url("../fonts/…")), from Studio's add_font. */
  fontFaces?: string;
  fontFamilies?: string[];
  plan?: CoursePlan;
  frame?: CourseFrame;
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
  lessons: { n: number; code: string; title: string; state: LessonState; note?: string; videoFile?: string }[];
  picks: CoursePicks;
  /** Tasks done / all, for an honest progress count. */
  progress?: { done: number; total: number };
  updatedAt: string;
}

/** The New batch screen's request (POST /api/batches). */
export interface NewBatchRequest {
  title?: string;
  courses: {
    folder: string;
    title: string;
    /** The lesson order the team confirmed: script file paths, first lesson first. Lessons left out are skipped. */
    lessonFiles: string[];
    /** Per-course picks; without them the batch's picks are used. */
    picks?: CoursePicks;
  }[];
  picks?: CoursePicks;
}

/** A voice in the voice list (Settings). */
export interface SavedVoice {
  id: string;
  name: string;
  /** Fish Audio's voice id (from search_voices, or a fish.audio link). */
  fishVoiceId: string;
  /** One line of delivery direction ("warm, calm, a teacher's pace"). */
  note?: string;
}

/** A saved primary + secondary pair ("Soft Skills"). */
export interface SavedTheme {
  name: string;
  primary: string;
  secondary: string;
}
