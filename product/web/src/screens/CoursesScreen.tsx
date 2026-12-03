// Bulk production (docs/03-bulk-production.md §4): the New batch screen and the courses made so far.
// Folders of scripts in; one style, one voice and one theme per course (or for all); Start.

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, CopyCheck, FolderOpen, FolderPlus, Headphones, Layers, RotateCcw, TriangleAlert, X } from "lucide-react";
import type { CourseLanguage, CourseScan, CourseSource, CourseSummary, LessonState, NewBatchRequest, SavedTheme } from "@syra-flow/shared";
import { useToast } from "../components/bits.tsx";
import { CourseAgentCard } from "../components/CourseAgentCard.tsx";
import { ListenBox } from "../components/ListenBox.tsx";
import { EMPTY_PICKS, PicksEditor, picksProblems, type PicksDraft } from "../components/PicksEditor.tsx";
import { bulk, type BulkOptions, type CoursesView } from "../data/bulk.ts";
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
  /** The course's own choices: look, voice, format, colours, skills, direction, listening first. */
  picks: PicksDraft;
  showLessons: boolean;
}

/** "4 min 05 s" from seconds. */
const mins = (sec: number) => (sec < 60 ? `${Math.round(sec)} s` : `${Math.floor(sec / 60)} min ${String(Math.round(sec % 60)).padStart(2, "0")} s`);

const LANGUAGE: Record<CourseLanguage, string> = { ar: "Arabic", en: "English", mixed: "Arabic and English" };
const STATE_LABEL: Record<LessonState, string> = {
  waiting: "Waiting",
  voice: "Voice",
  listen: "Ready to listen",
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
  const [batchTitle, setBatchTitle] = useState("");
  const [busy, setBusy] = useState<"scan" | "start" | null>(null);
  /** What the team gives (owner, 2026-12-02): scripts, and the app makes the voice-overs; or voice-overs, no scripts. */
  const [given, setGiven] = useState<CourseSource>("scripts");
  const vo = given === "voiceovers";
  const [made, setMade] = useState<CoursesView>({ batches: [], courses: [] });
  const [toast, notify] = useToast();
  const keySeq = useRef(0);
  /** The one sentence's card: brought into view as soon as courses are started (owner, 2026-12-03). */
  const agentCard = useRef<HTMLElement>(null);
  const [justStarted, setJustStarted] = useState(false);
  /** A finished lesson playing inside its course's row. */
  const [playing, setPlaying] = useState<{ courseId: string; n: number } | null>(null);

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

  async function act(courseId: string, what: "pause" | "resume" | "retry") {
    try {
      const r = await bulk.command(courseId, what);
      if (what === "retry") notify(r.retried ? `${r.retried} step${r.retried === 1 ? "" : "s"} will be tried again.` : "Nothing to try again.");
      await refresh();
    } catch (e) {
      notify((e as Error).message);
    }
  }

  async function addFolders(folders: string[]) {
    const fresh = folders.map((f) => f.trim().replace(/^"(.*)"$/, "$1")).filter(Boolean);
    if (!fresh.length) return;
    setBusy("scan");
    try {
      const scans = await bulk.scan(fresh, given);
      const known = new Set(drafts.map((d) => d.scan.folder.toLowerCase()));
      // A new course starts with the previous course's choices; the team changes what differs.
      const start = drafts.at(-1)?.picks ?? EMPTY_PICKS;
      const added: Draft[] = [];
      const problems: string[] = [];
      for (const s of scans) {
        if (s.errors.length && !s.lessons.length) problems.push(s.errors[0]!);
        else if (!known.has(s.folder.toLowerCase())) {
          known.add(s.folder.toLowerCase());
          added.push({
            key: `c${++keySeq.current}`,
            scan: s,
            title: s.title,
            order: s.lessons.map((l) => l.file),
            skipped: new Set(),
            // Voice-overs: the voice is the team's own and there is nothing to listen to. Scripts: the app makes the voice.
            picks: { ...start, theme: { ...start.theme }, ...(vo ? { voice: "own" as const, listenFirst: false } : start.voice === "own" ? { voice: "auto" as const, listenFirst: true } : {}) },
            showLessons: false,
          });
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
  const seconds = drafts.reduce((n, d) => n + d.scan.lessons.filter((l) => !d.skipped.has(l.file)).reduce((m, l) => m + (l.durationSec ?? 0), 0), 0);
  const blockers = [
    ...(drafts.length ? [] : ["add a course folder"]),
    ...drafts.flatMap((d) => picksProblems(d.picks).map((p) => `${d.title}: ${p}`)),
    ...drafts.filter((d) => !d.title.trim()).map(() => "give every course a title"),
    ...drafts.filter((d) => d.order.every((f) => d.skipped.has(f))).map((d) => `${d.title}: keep at least one lesson`),
  ];

  async function start() {
    if (blockers.length || busy) return;
    setBusy("start");
    const toPicks = (p: PicksDraft) => ({ ...p, directionPrompt: p.directionPrompt?.trim() || undefined });
    const req: NewBatchRequest = {
      title: batchTitle.trim() || undefined,
      courses: drafts.map((d) => {
        const lessonFiles = d.order.filter((f) => !d.skipped.has(f));
        const fromVoices = d.scan.source === "voiceovers";
        return { folder: d.scan.folder, title: d.title.trim(), lessonFiles, source: fromVoices ? "voiceovers" : "scripts", picks: fromVoices ? { ...toPicks(d.picks), voice: "own" as const, listenFirst: false } : toPicks(d.picks) };
      }),
    };
    try {
      const batch = await bulk.createBatch(req);
      notify(`${batch.title}: ${batch.courseIds.length} course${batch.courseIds.length === 1 ? "" : "s"} saved and queued.`);
      setDrafts([]);
      setBatchTitle("");
      await refresh();
      setJustStarted(true);
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // After Start: the sentence for the agent is the next thing to do, so it comes into view.
  useEffect(() => {
    if (!justStarted || !agentCard.current) return;
    agentCard.current.scrollIntoView({ behavior: "smooth", block: "center" });
    const t = setTimeout(() => setJustStarted(false), 2_500);
    return () => clearTimeout(t);
  }, [justStarted, made]);

  const pickerProps = {
    // The start screen's own choices: looks from SYRA Studio's library, its voice options and the skills.
    looks: options.looks,
    voices: options.voices,
    skills: options.skills,
    themes: opts?.themes ?? [],
    onSaveTheme: async (t: SavedTheme) => {
      await bulk.saveTheme(t);
      await refresh();
    },
    onRemoveTheme: async (name: string) => {
      await bulk.removeTheme(name);
      await refresh();
    },
    onPickFolder: opts?.canPickFolders ? async () => (await bulk.pickFolders())[0] : undefined,
  };

  return (
    <main className="start bulk">
      <h1>Make whole courses</h1>
      <p className="lede">
        Bulk production of the same video as on the start screen: give each course a folder of its lesson scripts or of its voice-overs, make the same choices (look, format, skills, direction) and pick the course's two colours. SYRA Creative Flow makes every lesson's video, several courses at once.
      </p>

      <div className="source-choice" role="radiogroup" aria-label="What you give for each course">
        {([
          { id: "scripts", t: "Scripts", d: "A script per lesson (and an overview, if there is one). SYRA Creative Flow makes every lesson's voice-over." },
          { id: "voiceovers", t: "Voice-overs", d: "A recorded voice-over per lesson. No scripts needed: each lesson's words come from its recording." },
        ] as const).map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={given === o.id}
            className={given === o.id ? "on" : ""}
            onClick={() => {
              if (given === o.id) return;
              if (drafts.length) notify(`The course list was cleared: it was read as ${given === "scripts" ? "scripts" : "voice-overs"}. Add the folders again.`);
              setDrafts([]);
              setGiven(o.id);
            }}
          >
            <span className="t">{o.t}</span>
            <span className="d">{o.d}</span>
          </button>
        ))}
      </div>

      <section className="bulk-step" aria-labelledby="step-folders">
        <h2 id="step-folders">
          <span className="n">1</span> Courses and their choices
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
        <p className="hint">{vo ? "A folder of voice-overs is one course, each file one lesson, in the order of their numbers or names. A folder of course folders adds them all. Voice-overs can be .wav, .mp3 or .m4a; an overview beside them is read too. Your files are only read, never changed." : "A folder of scripts is one course. A folder of course folders adds them all. Scripts can be .txt, .md or .docx; your files are only read, never changed."} Each course then gets its own look from SYRA Studio's styles, its two colours, skills and direction.</p>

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
                    {d.scan.source === "voiceovers" ? <span>Voice-overs{d.scan.lessons.some((l) => l.durationSec) ? ` · ${mins(d.scan.lessons.filter((l) => !d.skipped.has(l.file)).reduce((m, l) => m + (l.durationSec ?? 0), 0))}` : ""}</span> : <span>{LANGUAGE[d.scan.language]}</span>}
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
                              {d.scan.source === "voiceovers" ? <span className="vo-file">{l.file.split(/[\\/]/).pop()}{l.durationSec ? ` · ${mins(l.durationSec)}` : ""}</span> : `${l.words.toLocaleString("en")} words`}
                              {l.warnings.length ? ` · ${l.warnings.join(" ")}` : ""}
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
                  <div className="cd-picks">
                    <div className="cd-picks-head">
                      <span>{d.scan.source === "voiceovers" ? "Look" : "Look, voice"}, colours, skills and direction for <b dir="auto">{d.title || "this course"}</b></span>
                      {drafts.length > 1 && (
                        <button
                          type="button"
                          className="btn quiet small"
                          onClick={() => {
                            setDrafts((all) => all.map((x) => (x.key === d.key ? x : { ...x, picks: { ...d.picks, theme: { ...d.picks.theme } } })));
                            notify(`Every course now has ${d.title || "this course"}'s choices.`);
                          }}
                        >
                          <CopyCheck /> Use for every course
                        </button>
                      )}
                    </div>
                    <PicksEditor value={d.picks} onChange={(p) => update(d.key, (x) => ({ ...x, picks: p }))} {...pickerProps} ownVoiceOnly={d.scan.source === "voiceovers"} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="bulk-step" aria-labelledby="step-start">
        <h2 id="step-start">
          <span className="n">2</span> Start
        </h2>
        <div className="bulk-summary">
          <span>
            <b>{drafts.length}</b> course{drafts.length === 1 ? "" : "s"}
          </span>
          <span>
            <b>{lessonCount}</b> lesson{lessonCount === 1 ? "" : "s"}
          </span>
          {vo ? (
            <span>
              <b>{seconds ? mins(seconds) : "—"}</b> of voice-over
            </span>
          ) : (
            <span>
              <b>{words.toLocaleString("en")}</b> words of narration
            </span>
          )}
        </div>
        {drafts.length > 1 && <input className="batch-title" value={batchTitle} onChange={(e) => setBatchTitle(e.target.value)} placeholder="Name this batch (optional)" maxLength={100} dir="auto" />}
        <div className="start-go">
          <button type="button" className="btn primary big" disabled={!!blockers.length || !!busy} onClick={() => void start()}>
            <Layers /> {busy === "start" ? "Saving…" : `Start ${drafts.length > 1 ? `${drafts.length} courses` : "the course"}`}
          </button>
          <span className="hint">{blockers.length ? `To start: ${blockers.slice(0, 3).join(", ")}.` : vo ? "Starting uses your voice-overs as they are: each one is transcribed, the course is planned from all of them, and every lesson's video is made." : drafts.length && drafts.every((d) => d.picks.voice === "own") ? "Starting uses your voice-overs as they are and makes every lesson's video." : drafts.some((d) => d.picks.voice !== "own" && d.picks.listenFirst !== false) ? "Starting makes the voices your courses need. You listen to each one here before its scenes are built in SYRA Studio." : "Starting makes the voices your courses need, and every video, without stopping."}</span>
        </div>
      </section>

      {made.courses.length > 0 && (
        <section className="recent made-courses" aria-labelledby="made-h">
          <h2 id="made-h">Courses</h2>
          {made.workers && anyRunning && (
            <CourseAgentCard
              ref={agentCard}
              flash={justStarted}
              waiting={(made.workers.sessions ?? []).filter((s) => s.state === "queued").length}
              running={(made.workers.sessions ?? []).filter((s) => s.state === "running").length}
              appSessions={made.workers.max}
              notify={notify}
            />
          )}
          {made.workers && (
            <div className="workers-line">
              <span>
                <i className={made.workers.running.length ? "live" : ""} /> {made.workers.running.length ? `${made.workers.running.length} agent session${made.workers.running.length === 1 ? "" : "s"} working` : "No agent session running"}
                {made.workers.waiting > 0 && ` · ${made.workers.waiting} waiting for a free place`}
                {made.studio === "waiting" && " · waiting for SYRA Studio: open it"}
              </span>
              <label className="max-workers" title="Sessions the app starts by itself with Claude Code, besides your agent chat. 0: only your agent chat runs the courses, from the one sentence.">
                The app's own sessions
                <select value={made.workers.auto ? "auto" : String(made.workers.max)} onChange={(e) => void bulk.setWorkers(e.target.value === "auto" ? "auto" : Number(e.target.value)).then(() => refresh()).catch((x: Error) => notify(x.message))}>
                  <option value="auto">{made.workers.auto ? `Automatic (${made.workers.max}, from this PC's memory)` : "Automatic (from this PC's memory)"}</option>
                  {[0, 2, 4, 6, 8, 10, 13, 16, 20, 26, 32, 40, 52, 65].map((n) => (
                    <option key={n} value={n}>
                      {n === 0 ? "None (my agent chat leads)" : n === 65 ? "65 (5 courses × 13, all at once)" : n}
                    </option>
                  ))}
                </select>
              </label>
              {made.workers.running.some((w) => w.task) && (
                <ul className="worker-tasks">
                  {made.workers.running.map((w) => (
                    <li key={w.name} dir="auto">
                      {w.task ? `${w.course}: ${w.task}` : "Starting…"}
                    </li>
                  ))}
                </ul>
              )}
              {made.workers.problem && <p className="lesson-note bad">{made.workers.problem}</p>}
            </div>
          )}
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
                        <a href={`#/c/${encodeURIComponent(c.id)}`}>{c.title}</a>
                      </span>
                      <span className="m">
                        {c.lessons.length} lesson{c.lessons.length === 1 ? "" : "s"} · {c.picks.aspect} · {lookLabel(c)} · {voiceLabel(c)}
                        <i className="dot" style={{ background: c.picks.theme.primary }} />
                        <i className="dot" style={{ background: c.picks.theme.secondary }} />
                      </span>
                      <span className="course-side">
                        <span className={`course-status ${c.status}`}>{c.status === "queued" ? "Queued" : c.status === "running" ? "Running" : c.status === "paused" ? "Paused" : c.status === "done" ? "Done" : "Failed"}</span>
                        {(c.status === "running" || c.status === "queued") && (
                          <button type="button" className="btn quiet small" onClick={() => void act(c.id, "pause")}>
                            Pause
                          </button>
                        )}
                        {c.status === "paused" && (
                          <button type="button" className="btn quiet small" onClick={() => void act(c.id, "resume")}>
                            Resume
                          </button>
                        )}
                        {c.lessons.some((l) => l.state === "needs_you") && (
                          <button type="button" className="btn small" onClick={() => void act(c.id, "retry")}>
                            Try again
                          </button>
                        )}
                        <a className="btn small quiet" href={`#/c/${encodeURIComponent(c.id)}`}>
                          Open <ChevronRight />
                        </a>
                      </span>
                      <span className="tiles" aria-label="Lessons">
                        {c.lessons.map((l) =>
                          l.state === "done" ? (
                            <button
                              key={l.n}
                              type="button"
                              className={`tile done${playing?.courseId === c.id && playing.n === l.n ? " on" : ""}`}
                              title={`${l.code} ${l.title}: done, play the video here`}
                              aria-label={`Play ${l.code} ${l.title}`}
                              onClick={() => setPlaying(playing?.courseId === c.id && playing.n === l.n ? null : { courseId: c.id, n: l.n })}
                            />
                          ) : (
                            <i key={l.n} className={`tile ${l.state}`} title={`${l.code} ${l.title}: ${STATE_LABEL[l.state]}${l.note ? ` · ${l.note}` : ""}`} />
                          ),
                        )}
                        {c.progress && (
                          <span className="steps">
                            {c.lessons.filter((l) => l.state === "done").length} of {c.lessons.length} lessons done · {c.progress.done} of {c.progress.total} steps
                          </span>
                        )}
                      </span>
                      {playing?.courseId === c.id && c.lessons.some((l) => l.n === playing.n && l.state === "done") && (
                        <span className="course-play">
                          <video key={playing.n} src={bulk.videoUrl(c.id, playing.n)} controls autoPlay preload="metadata" className={c.picks.aspect === "9:16" ? "tall" : c.picks.aspect === "1:1" ? "square" : ""} />
                          <span className="now" dir="auto">
                            {(() => {
                              const l = c.lessons.find((x) => x.n === playing.n)!;
                              return `${l.code} ${l.title}`;
                            })()}
                            <button type="button" className="btn quiet small" onClick={() => setPlaying(null)}>
                              Close
                            </button>
                          </span>
                        </span>
                      )}
                      <ListenBox course={c} onDone={refresh} notify={notify} />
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
          <p className="hint">Courses start as soon as they are saved. Give the one sentence to one agent chat: it leads every course, starting a session per course (plan, voice, frame, final check), and each course session starts a session per lesson. The courses are made one after another, without you. SYRA Studio uses one window per course and renders one video at a time. A green square plays the finished lesson here.</p>
        </section>
      )}
      {toast}
    </main>
  );
}

/** The look in use: the team's pick, the one the Director chose, or still to be chosen. */
function lookLabel(c: CourseSummary): string {
  return c.look?.name ?? (c.picks.lookId === "auto" ? "look: Director chooses" : (c.picks.lookName ?? c.picks.lookId));
}

function voiceLabel(c: CourseSummary): string {
  if (c.voice?.provider === "own" || c.picks.voice === "own") return "your own voice-overs";
  if (c.voice) return `${c.voice.name} (${c.voice.provider === "fish" ? "Fish Audio" : "Google AI Studio"})`;
  return c.picks.voice === "fish" ? "Fish Audio" : c.picks.voice === "ai-studio" ? "Google AI Studio" : "voice: Director chooses";
}

function move<T>(list: T[], i: number, by: number): T[] {
  const next = [...list];
  const [item] = next.splice(i, 1);
  next.splice(i + by, 0, item!);
  return next;
}
