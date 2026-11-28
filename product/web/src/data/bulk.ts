// Bulk production's calls to the Flow Server (docs/03-bulk-production.md). Live only: the simulation has no courses.

import type { Batch, Course, CourseScan, CourseSummary, NewBatchRequest, SavedTheme, SavedVoice } from "@syra-flow/shared";

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `The Flow Server answered ${res.status}.`);
  return body as T;
}

const post = <T>(path: string, body: unknown) => api<T>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export interface BulkOptions {
  voices: SavedVoice[];
  themes: SavedTheme[];
  /** True in the desktop app: a native folder picker is there. */
  canPickFolders: boolean;
  coursesFolder: string;
}

export const bulk = {
  options: () => api<BulkOptions>("/api/bulk"),
  pickFolders: () => post<{ folders: string[] }>("/api/pick-folders", {}).then((r) => r.folders),
  scan: (folders: string[]) => post<{ courses: CourseScan[] }>("/api/courses/scan", { folders }).then((r) => r.courses),
  createBatch: (req: NewBatchRequest) => post<{ batch: Batch }>("/api/batches", req).then((r) => r.batch),
  courses: () => api<{ batches: Batch[]; courses: CourseSummary[] }>("/api/courses"),
  course: (id: string) => api<Course>(`/api/courses/${encodeURIComponent(id)}`),
  addVoice: (v: { name: string; fish: string; note?: string }) => post<SavedVoice>("/api/voices", v),
  removeVoice: (id: string) => api<{ ok: true }>(`/api/voices/${encodeURIComponent(id)}`, { method: "DELETE" }),
  saveTheme: (t: SavedTheme) => post<SavedTheme>("/api/themes", t),
  removeTheme: (name: string) => api<{ ok: true }>(`/api/themes/${encodeURIComponent(name)}`, { method: "DELETE" }),
};
