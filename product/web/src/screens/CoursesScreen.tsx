// Bulk production (docs/03-bulk-production.md §4): the New batch screen and the courses made so far.
// Folders of scripts in; one style, one voice and one theme per course (or for all); Start.

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, FolderOpen, FolderPlus, Layers, TriangleAlert, X } from "lucide-react";
import type { Batch, CourseLanguage, CourseScan, CourseSummary, LessonState, NewBatchRequest, SavedTheme, SavedVoice } from "@syra-flow/shared";
import { useToast } from "../components/bits.tsx";
import { EMPTY_PICKS, PicksEditor, picksProblems, type PicksDraft } from "../components/PicksEditor.tsx";
import { bulk, type BulkOptions } from "../data/bulk.ts";
import { timeAgo, useMeta, useSource } from "../data/hooks.ts";

/** A scanned course as the team is shaping it. */
interface Draft {
  key: string;
  scan: CourseScan;
  title: string;
  /** Lesson files in the confirmed order. */
  order: string[];
  /** Lessons left out. */
  skipped: Set<string>;
  /** Own picks, used when "same for every course" is off. */
  picks: PicksDraft;
  showLessons: boolean;
}

const LANGUAGE: Record<CourseLanguage, string> = { ar: "Arabic", en: "English", mixed: "Arabic and English" };
const STATE_LABEL: Record<LessonState, string> = {
  waiting: "Waiting",
  voice: "Voice",
  designing: "Designing",
  in_studio: "In SYRA Studio",
  rendering: "Rendering",
  done: "Done",
  needs_you: "Needs you",
};

export function CoursesScreen() {
  const source = useSource();
  const { status, options } = useMeta();
  const [opts, setOpts] = useState<BulkOptions | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [path, setPath] = useState("");
  const [same, setSame] = useState(true);
  const [picks, setPicks] = useState<PicksDraft>(EMPTY_PICKS);
  const [batchTitle, setBatchTitle] = useState("");
  const [busy, setBusy] = useState<"scan" | "start" | null>(null);
  const [made, setMade] = useState<{ batches: Batch[]; courses: CourseSummary[] }>({ batches: [], courses: [] });
  const [toast, notify] = useToast();
  const keySeq = useRef(0);

  const live = source.kind === "live";
  const refresh = useCallback(async () => {
    if (!live) return;
    try {
      setOpts(await bulk.options());
      setMade(await bulk.courses());
    } catch (e) {
      notify((e as Error).message);
    }
  }, [live, notify]);
  useEffect(() => void refresh(), [refresh]);
  // While courses run, keep their progress current (the dashboard with a live stream is the next build step).
  const anyRunning = made.courses.some((c) => c.status === "running" || c.status === "queued");
  useEffect(() => {
    if (!anyRunning) return;
    const t = setInterval(() => void bulk.courses().then(setMade).catch(() => {}), 5_000);
    return () => clearInterval(t);
  }, [anyRunning]);

  if (!live) {
    return (
      <main className="start bulk">
        <h1>Make whole courses</h1>
        <p className="lede">Bulk production works with the live app: open SYRA Creative Flow from the Start menu.</p>
      </main>
    );
  }

  async function addFolders(folders: string[]) {
    const fresh = folders.map((f) => f.trim().replace(/^"(.*)"$/, "$1")).filter(Boolean);
    if (!fresh.length) return;
    setBusy("scan");
    try {
      const scans = await bulk.scan(fresh);
      const known = new Set(drafts.map((d) => d.scan.folder.toLowerCase()));
      const added: Draft[] = [];
      const problems: string[] = [];
      for (const s of scans) {
        if (s.errors.length && !s.lessons.length) problems.push(s.errors[0]!);
        else if (!known.has(s.folder.toLowerCase())) {
          known.add(s.folder.toLowerCase());
          added.push({ key: `c${++keySeq.current}`, scan: s, title: s.title, order: s.lessons.map((l) => l.file), skipped: new Set(), picks: { ...picks }, showLessons: false });
        }
      }
      setDrafts((d) => [...d, ...added]);
      setPath("");
      if (problems.length) notify(problems.join(" "));
      else if (!added.length) notify("Those folders are already in the list.");
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function chooseFolders() {
    try {
      await addFolders(await bulk.pickFolders());
    } catch (e) {
      notify((e as Error).message);
    }
  }

  const update = (key: string, change: (d: Draft) => Draft) => setDrafts((all) => all.map((d) => (d.key === key ? change(d) : d)));

  const lessonCount = drafts.reduce((n, d) => n + d.order.filter((f) => !d.skipped.has(f)).length, 0);
  const words = drafts.reduce((n, d) => n + d.scan.lessons.filter((l) => !d.skipped.has(l.file)).reduce((m, l) => m + l.words, 0), 0);
  const blockers = [
    ...(drafts.length ? [] : ["add a course folder"]),
    ...(same ? picksProblems(picks) : drafts.flatMap((d) => picksProblems(d.picks).map((p) => `${d.title}: ${p}`))),
    ...drafts.filter((d) => !d.title.trim()).map(() => "give every course a title"),
    ...drafts.filter((d) => d.order.every((f) => d.skipped.has(f))).map((d) => `${d.title}: keep at least one lesson`),
  ];

  async function start() {
    if (blockers.length || busy) return;
    setBusy("start");
    const toPicks = (p: PicksDraft) => ({ ...p, directionPrompt: p.directionPrompt?.trim() || undefined });
    const req: NewBatchRequest = {
      title: batchTitle.trim() || undefined,
      courses: drafts.map((d) => ({ folder: d.scan.folder, title: d.title.trim(), lessonFiles: d.order.filter((f) => !d.skipped.has(f)), ...(same ? {} : { picks: toPicks(d.picks) }) })),
      ...(same ? { picks: toPicks(picks) } : {}),
    };
    try {
      const batch = await bulk.createBatch(req);
      notify(`${batch.title}: ${batch.courseIds.length} course${batch.courseIds.length === 1 ? "" : "s"} saved and queued.`);
      setDrafts([]);
      setBatchTitle("");
      await refresh();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const pickerProps = {
    looks: options.looks,
    voices: opts?.voices ?? [],
    themes: opts?.themes ?? [],
    studioOpen: status.studio === "connected",
    onAddVoice: async (v: { name: string; fish: string; note?: string }): Promise<SavedVoice> => {
      const saved = await bulk.addVoice(v);
      await refresh();
      return saved;
    },
    onRemoveVoice: async (id: string) => {
      await bulk.removeVoice(id);
      await refresh();
    },
    onSaveTheme: async (t: SavedTheme) => {
      await bulk.saveTheme(t);
      await refresh();
    },
    onRemoveTheme: async (name: string) => {
      await bulk.removeTheme(name);
      await refresh();
    },
  };

  return (
    <main className="start bulk">
      <h1>Make whole courses</h1>
      <p className="lede">
        Give each course a folder of lesson scripts (and its overview, if there is one). Choose one style, one voice and two colours. SYRA Creative Flow makes every lesson's voice and video, several courses at once.
      </p>

      <section className="bulk-step" aria-labelledby="step-folders">
        <h2 id="step-folders">
          <span className="n">1</span> Course folders
        </h2>
        <div className="folder-add">
          {opts?.canPickFolders && (
            <button type="button" className="btn" onClick={() => void chooseFolders()} disabled={busy === "scan"}>
              <FolderOpen /> Choose folders
            </button>
          )}
          <form
            className="path-form"
            onSubmit={(e) => {
              e.preventDefault();
              void addFolders(path.split(/\r?\n/));
            }}
          >
            <input value={path} onChange={(e) => setPath(e.target.value)} placeholder={opts?.canPickFolders ? "…or paste a folder path" : "Paste a course folder's path, e.g. D:\\Courses\\Public Speaking"} spellCheck={false} dir="ltr" aria-label="Folder path" />
            <button type="submit" className="btn" disabled={!path.trim() || busy === "scan"}>
              <FolderPlus /> {busy === "scan" ? "Reading…" : "Add"}
            </button>
          </form>
        </div>
        <p className="hint">A folder of scripts is one course. A folder of course folders adds them all. Scripts can be .txt, .md or .docx; your files are only read, never changed.</p>

        {drafts.length > 0 && (
          <ul className="course-drafts">
            {drafts.map((d) => {
              const kept = d.order.filter((f) => !d.skipped.has(f));
              const byFile = new Map(d.scan.lessons.map((l) => [l.file, l]));
              const warnCount = d.scan.warnings.length + d.scan.lessons.reduce((n, l) => n + l.warnings.length, 0);
              return (
                <li key={d.key} className="course-draft">
                  <div className="cd-head">
                    <input className="cd-title" value={d.title} onChange={(e) => update(d.key, (x) => ({ ...x, title: e.target.value }))} aria-label="Course title" dir="auto" maxLength={120} />
                    <button type="button" className="btn quiet small" aria-label={`Remove ${d.title}`} onClick={() => setDrafts((all) => all.filter((x) => x.key !== d.key))}>
                      <X />
                    </button>
                  </div>
                  <div className="cd-meta">
                    <span>
                      {kept.length} lesson{kept.length === 1 ? "" : "s"}
                    </span>
                    <span>{LANGUAGE[d.scan.language]}</span>
                    <span>{d.scan.overview ? "Overview found" : "No overview"}</span>
                    {warnCount > 0 && (
                      <span className="warn">
                        <TriangleAlert /> {warnCount} to check
                      </span>
                    )}
                    <span className="path" dir="ltr">
                      {d.scan.folder}
                    </span>
                  </div>
                  {d.scan.warnings.length > 0 && (
                    <ul className="cd-warnings">
                      {d.scan.warnings.map((w) => (
                        <li key={w} dir="auto">
                          {w}
                        </li>
                      ))}
                    </ul>
                  )}
                  <button type="button" className="cd-toggle" aria-expanded={d.showLessons} onClick={() => update(d.key, (x) => ({ ...x, showLessons: !x.showLessons }))}>
                    {d.showLessons ? <ChevronDown /> : <ChevronRight />} Lessons and their order
                  </button>
                  {d.showLessons && (
                    <ol className="cd-lessons">
                      {d.order.map((f, i) => {
                        const l = byFile.get(f)!;
                        const off = d.skipped.has(f);
                        return (
                          <li key={f} className={off ? "off" : ""}>
                            <label className="keep">
                              <input
                                type="checkbox"
                                checked={!off}
                                onChange={() =>
                                  update(d.key, (x) => {
                                    const s = new Set(x.skipped);
                                    if (s.has(f)) s.delete(f);
                                    else s.add(f);
                                    return { ...x, skipped: s };
                                  })
                                }
                                aria-label={`Use ${l.title}`}
                              />
                            </label>
                            <span className="t" dir="auto">
                              {l.title}
                            </span>
                            <span className="m">
                              {l.words.toLocaleString("en")} words{l.warnings.length ? ` · ${l.warnings.join(" ")}` : ""}
                            </span>
                            <span className="moves">
                              <button type="button" className="icon-btn" aria-label="Move up" disabled={i === 0} onClick={() => update(d.key, (x) => ({ ...x, order: move(x.order, i, -1) }))}>
                                <ArrowUp />
                              </button>
                              <button type="button" className="icon-btn" aria-label="Move down" disabled={i === d.order.length - 1} onClick={() => update(d.key, (x) => ({ ...x, order: move(x.order, i, 1) }))}>
                                <ArrowDown />
                              </button>
                            </span>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                  {!same && (
                    <div className="cd-picks">
                      <PicksEditor value={d.picks} onChange={(p) => update(d.key, (x) => ({ ...x, picks: p }))} {...pickerProps} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="bulk-step" aria-labelledby="step-picks">
        <h2 id="step-picks">
          <span className="n">2</span> Style, voice and theme
        </h2>
        <label className="same-toggle">
          <input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} />
          <span>The same for every course</span>
        </label>
        {same ? <PicksEditor value={picks} onChange={setPicks} {...pickerProps} /> : <p className="hint">Each course above has its own style, voice and theme.</p>}
      </section>

      <section className="bulk-step" aria-labelledby="step-start">
        <h2 id="step-start">
          <span className="n">3</span> Start
        </h2>
        <div className="bulk-summary">
          <span>
            <b>{drafts.length}</b> course{drafts.length === 1 ? "" : "s"}
          </span>
          <span>
            <b>{lessonCount}</b> lesson{lessonCount === 1 ? "" : "s"}
          </span>
          <span>
            <b>{words.toLocaleString("en")}</b> words of narration
          </span>
        </div>
        {drafts.length > 1 && <input className="batch-title" value={batchTitle} onChange={(e) => setBatchTitle(e.target.value)} placeholder="Name this batch (optional)" maxLength={100} dir="auto" />}
        <div className="start-go">
          <button type="button" className="btn primary big" disabled={!!blockers.length || !!busy} onClick={() => void start()}>
            <Layers /> {busy === "start" ? "Saving…" : `Start ${drafts.length > 1 ? `${drafts.length} courses` : "the course"}`}
          </button>
          <span className="hint">{blockers.length ? `To start: ${blockers.slice(0, 3).join(", ")}.` : "Starting approves making every lesson's voice with Fish Audio."}</span>
        </div>
      </section>

      {made.courses.length > 0 && (
        <section className="recent made-courses" aria-labelledby="made-h">
          <h2 id="made-h">Courses</h2>
          {made.batches.map((b) => {
            const courses = made.courses.filter((c) => c.batchId === b.id);
            if (!courses.length) return null;
            return (
              <div className="batch" key={b.id}>
                <h3 dir="auto">
                  {b.title} <span className="m">{timeAgo(b.createdAt)}</span>
                </h3>
                <ul>
                  {courses.map((c) => (
                    <li key={c.id} className="made-course">
                      <span className="t" dir="auto">
                        {c.title}
                      </span>
                      <span className="m">
                        {c.lessons.length} lessons · {c.picks.lookName ?? c.picks.lookId} · {c.picks.voiceName ?? c.picks.voiceId}
                        <i className="dot" style={{ background: c.picks.theme.primary }} />
                        <i className="dot" style={{ background: c.picks.theme.secondary }} />
                      </span>
                      <span className={`course-status ${c.status}`}>{c.status === "queued" ? "Queued" : c.status === "running" ? "Running" : c.status === "paused" ? "Paused" : c.status === "done" ? "Done" : "Failed"}</span>
                      <span className="tiles" aria-label="Lessons">
                        {c.lessons.map((l) => (
                          <i key={l.n} className={`tile ${l.state}`} title={`${l.code} ${l.title}: ${STATE_LABEL[l.state]}${l.note ? ` · ${l.note}` : ""}`} />
                        ))}
                        {c.progress && (
                          <span className="steps">
                            {c.lessons.filter((l) => l.state === "done").length} of {c.lessons.length} lessons done · {c.progress.done} of {c.progress.total} steps
                          </span>
                        )}
                      </span>
                      {c.lessons
                        .filter((l) => l.state === "needs_you" || l.note)
                        .map((l) => (
                          <span key={l.n} className={`lesson-note${l.state === "needs_you" ? " bad" : ""}`} dir="auto">
                            {l.code} {l.title}: {l.note ?? STATE_LABEL[l.state]}
                          </span>
                        ))}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          <p className="hint">Courses start as soon as they are saved; Claude workers do the creative steps. For now workers are started by hand; the app will start them itself (next build step).</p>
        </section>
      )}
      {toast}
    </main>
  );
}

function move<T>(list: T[], i: number, by: number): T[] {
  const next = [...list];
  const [item] = next.splice(i, 1);
  next.splice(i + by, 0, item!);
  return next;
}
