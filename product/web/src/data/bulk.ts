// Bulk production's calls to the Flow Server (docs/03-bulk-production.md). Live only: the simulation has no courses.

import type { Batch, Course, CourseActivity, CourseScan, CourseSummary, NewBatchRequest, SavedTheme, VoiceScan } from "@syra-flow/shared";

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `The Flow Server answered ${res.status}.`);
  return body as T;
}

const post = <T>(path: string, body: unknown) => api<T>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export interface BulkOptions {
  themes: SavedTheme[];
  /** True in the desktop app: a native folder picker is there. */
  canPickFolders: boolean;
  coursesFolder: string;
}

export interface WorkersView {
  max: number;
  running: { name: string; since: string; task?: string; course?: string }[];
  waiting: number;
  problem?: string;
}

export interface CoursesView {
  batches: Batch[];
  courses: CourseSummary[];
  workers?: WorkersView;
  studio?: "ok" | "waiting";
}

const command = (id: string, what: "pause" | "resume" | "retry") => post<{ ok?: true; retried?: number }>(`/api/courses/${encodeURIComponent(id)}/${what}`, {});

export const bulk = {
  command,
  setWorkers: (max: number) => post<WorkersView>("/api/workers", { max }),
  videoUrl: (courseId: string, n: number) => `/api/courses/${encodeURIComponent(courseId)}/video/${n}`,
  /** A lesson's narration; `version` (when it was made) makes a new recording play instead of the old one. */
  voiceUrl: (courseId: string, n: number, version?: string) => `/api/courses/${encodeURIComponent(courseId)}/voice/${n}${version ? `?v=${encodeURIComponent(version)}` : ""}`,
  /** "Sounds good" for one lesson, or for every lesson of the course waiting to be listened to. */
  approveVoice: (courseId: string, n?: number) => post<{ approved: number }>(`/api/courses/${encodeURIComponent(courseId)}/voice${n ? `/${n}` : ""}`, { ok: true }),
  /** "Record it again", with what to change. */
  redoVoice: (courseId: string, n: number, note: string) => post<{ ok: true }>(`/api/courses/${encodeURIComponent(courseId)}/voice/${n}`, { redo: note }),
  options: () => api<BulkOptions>("/api/bulk"),
  pickFolders: () => post<{ folders: string[] }>("/api/pick-folders", {}).then((r) => r.folders),
  scan: (folders: string[]) => post<{ courses: CourseScan[] }>("/api/courses/scan", { folders }).then((r) => r.courses),
  /** A folder of the team's own voice-overs, matched to a course's lessons. */
  scanVoices: (folder: string, lessons: { file: string; title: string }[]) => post<VoiceScan>("/api/courses/scan-voices", { folder, lessons }),
  createBatch: (req: NewBatchRequest) => post<{ batch: Batch }>("/api/batches", req).then((r) => r.batch),
  courses: () => api<CoursesView>("/api/courses"),
  course: (id: string) => api<Course>(`/api/courses/${encodeURIComponent(id)}`),
  /** The course page's live side: who works on it now, what happened, the choices made. */
  activity: (id: string) => api<CourseActivity>(`/api/courses/${encodeURIComponent(id)}/activity`),
  openInStudio: (id: string) => post<{ ok: true }>(`/api/courses/${encodeURIComponent(id)}/open-in-studio`, {}),
  saveTheme: (t: SavedTheme) => post<SavedTheme>("/api/themes", t),
  removeTheme: (name: string) => api<{ ok: true }>(`/api/themes/${encodeURIComponent(name)}`, { method: "DELETE" }),
};
