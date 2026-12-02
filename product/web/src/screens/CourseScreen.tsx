// A course's own page (docs/03-bulk-production.md §4.4), built like a production's page: what needs you at the top;
// the course and the team's choices on the left; the Claude workers, the course plan and every lesson in the middle;
// the finished videos on the right. It refreshes itself while the course runs.

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ChevronDown, CircleCheck, Film, MonitorPlay, Pause, Play, RotateCcw, TriangleAlert } from "lucide-react";
import { parseSession, type Course, type CourseActivity, type CourseLesson, type CourseSummary, type CourseTask, type LessonState, type StageState, type TaskStatus } from "@syra-flow/shared";
import { DirectorMark, StageIcon, TaskIcon, TrackPlayer, useToast } from "../components/bits.tsx";
import { AgentSentences } from "../components/AgentSentences.tsx";
import { CourseAgentCard } from "../components/CourseAgentCard.tsx";
import { CheckpointBox } from "../components/CheckpointBox.tsx";
import { ListenBox } from "../components/ListenBox.tsx";
import { bulk } from "../data/bulk.ts";
import { timeAgo, useMeta, useSource } from "../data/hooks.ts";

const ASPECT_NAME = { "16:9": "Landscape 16:9", "9:16": "Vertical 9:16", "1:1": "Square 1:1" } as const;
const LANGUAGE = { ar: "Arabic", en: "English", mixed: "Arabic and English" } as const;
const STATUS = { queued: "Queued", running: "Running", paused: "Paused", done: "Done", failed: "Stopped" } as const;
const LESSON: Record<LessonState, { label: string; icon: StageState }> = {
  waiting: { label: "Waiting", icon: "not_started" },
  voice: { label: "Making the voice", icon: "running" },
  listen: { label: "Ready for you to listen", icon: "waiting_for_approval" },
  designing: { label: "Designing scenes", icon: "running" },
  in_studio: { label: "In SYRA Studio", icon: "running" },
  rendering: { label: "Rendering", icon: "running" },
  done: { label: "Done", icon: "completed" },
  needs_you: { label: "Needs you", icon: "failed" },
};
const TASK_STATUS: Record<CourseTask["status"], TaskStatus> = { waiting: "pending", ready: "queued", leased: "running", running: "running", done: "completed", failed: "failed" };

/** The lesson as the listening panel and the list read it (the same shape as on the Courses screen). */
function summaryOf(c: Course): CourseSummary {
  return {
    id: c.id,
    batchId: c.batchId,
    title: c.title,
    status: c.status,
    language: c.language,
    picks: c.picks,
    updatedAt: c.updatedAt,
    lessons: c.lessons.map((l) => {
      const voiceAt = c.tasks?.find((t) => t.kind === "voice_join" && t.lesson === l.n)?.doneAt;
      return {
        n: l.n,
        code: l.code,
        title: l.title,
        state: l.state,
        ...(l.note ? { note: l.note } : {}),
        ...(l.videoFile ? { videoFile: l.videoFile } : {}),
        ...(l.voiceFile && l.voiceSec ? { voiceSec: l.voiceSec } : {}),
        ...(l.voiceRedo ? { voiceRedo: l.voiceRedo } : {}),
        ...(l.voiceFile && voiceAt ? { voiceAt } : {}),
      };
    }),
  };
}

/** A session's short name: "Master session", "L03 session", or another agent by its name. */
function sessionName(worker: string): string {
  const p = parseSession(worker);
  return !p ? `An agent (${worker})` : p.role === "master" ? "Master session" : `L${String(p.lesson).padStart(2, "0")} session`;
}

const mins = (sec?: number) => (sec ? (sec < 60 ? `${Math.round(sec)} s` : `${Math.floor(sec / 60)} min ${String(Math.round(sec % 60)).padStart(2, "0")} s`) : "");

export function CourseScreen({ id }: { id: string }) {
  const source = useSource();
  const { options } = useMeta();
  const [course, setCourse] = useState<Course | null>(null);
  const [act, setAct] = useState<CourseActivity | null>(null);
  const [missing, setMissing] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [watch, setWatch] = useState<number | null>(null);
  const [showDecisions, setShowDecisions] = useState(false);
  const [toast, notify] = useToast();

  const refresh = useCallback(async () => {
    try {
      const [c, a] = await Promise.all([bulk.course(id), bulk.activity(id)]);
      setCourse(c);
      setAct(a);
    } catch {
      setMissing(true);
    }
  }, [id]);
  useEffect(() => void refresh(), [refresh]);
  const live = course?.status === "running" || course?.status === "queued";
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => void refresh(), 4_000);
    return () => clearInterval(t);
  }, [live, refresh]);

  if (source.kind !== "live" || missing) {
    return (
      <main className="start">
        <h1>This course isn't here</h1>
        <p className="lede">There is no course with this address on this PC.</p>
        <a className="btn primary" href="#/courses">
          All courses
        </a>
      </main>
    );
  }
  if (!course || !act) {
    return (
      <main className="start">
        <p className="lede">Opening the course…</p>
      </main>
    );
  }

  const c = course;
  const summary = summaryOf(c);
  const done = c.lessons.filter((l) => l.state === "done");
  const stuck = c.lessons.filter((l) => l.state === "needs_you");
  const listening = c.lessons.filter((l) => l.state === "listen");
  const tasks = c.tasks ?? [];
  const stepsDone = tasks.filter((t) => t.status === "done").length;
  const sessions = act.sessions ?? [];
  const running = sessions.filter((s) => s.state === "running");
  const approvals = (act.checkpoints ?? []).filter((x) => x.state === "ready");
  const shown = c.lessons.find((l) => l.n === watch && l.videoFile) ?? done.at(-1);
  const skillTitles = (c.picks.skills ?? []).map((k) => options.skills.find((x) => x.id === k)?.title ?? k);
  const shape = c.picks.aspect === "9:16" ? " tall" : c.picks.aspect === "1:1" ? " square" : "";

  const run = async (what: () => Promise<unknown>, message?: string) => {
    try {
      await what();
      if (message) notify(message);
      await refresh();
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const headline =
    c.status === "done" ? "The course is finished"
    : c.status === "paused" ? "Paused"
    : approvals.length ? `The ${approvals[0]!.kind === "frame" ? "course frame" : "sample"} is waiting for you`
    : c.previewsFirst && !running.length ? (c.previewsFirst.id === c.id ? "Waiting for its frame and sample" : `Waiting for every course's preview (next: “${c.previewsFirst.title}”)`)
    : c.queuedBehind && !running.length ? `Next in line, after “${c.queuedBehind.title}”`
    : listening.length ? `${listening.length} voice${listening.length === 1 ? "" : "s"} waiting for you`
    : running.length ? `${running.length} agent session${running.length === 1 ? "" : "s"} working on this course`
    : stuck.length ? "Waiting for you"
    : "Between steps";

  return (
    <main className="prod course-page">
      <div className="prod-head">
        <a className="btn quiet small" href="#/courses" aria-label="All courses">
          <ArrowLeft />
        </a>
        <h1 dir="auto">{c.title}</h1>
        <span className={`pill ${c.status === "running" ? "running" : c.status === "paused" ? "paused" : c.status === "done" ? "completed" : c.status === "failed" ? "failed" : "queued"}`}>
          <span className="dot" aria-hidden />
          {STATUS[c.status]}
        </span>
        <div className="actions">
          {live && (
            <button type="button" className="btn small" onClick={() => void run(() => bulk.command(c.id, "pause"), "Paused: work in hand finishes, nothing new starts.")}>
              <Pause /> Pause
            </button>
          )}
          {c.status === "paused" && (
            <button type="button" className="btn small" onClick={() => void run(() => bulk.command(c.id, "resume"))}>
              <Play /> Resume
            </button>
          )}
          {c.studio?.projectId && (
            <button type="button" className="btn small quiet" onClick={() => void run(() => bulk.openInStudio(c.id), "Opened in SYRA Studio.")}>
              <MonitorPlay /> Open in SYRA Studio
            </button>
          )}
        </div>
      </div>

      {stuck.length > 0 && (
        <section className="needs course-stuck" role="alert">
          <TriangleAlert aria-hidden />
          <div>
            <b>
              {stuck.length} lesson{stuck.length === 1 ? "" : "s"} stopped
            </b>
            {stuck.map((l) => (
              <p key={l.n} dir="auto">
                {l.code} {l.title}: {l.note ?? "a step failed"}
              </p>
            ))}
          </div>
          <button type="button" className="btn primary small" onClick={() => void run(async () => notify((await bulk.command(c.id, "retry")).retried ? "Trying those steps again." : "Nothing to try again."))}>
            <RotateCcw /> Try again
          </button>
        </section>
      )}
      {(c.status === "running" || c.status === "queued") && <CourseAgentCard waiting={sessions.filter((s) => s.state === "queued").length} running={running.length} notify={notify} />}
      <CheckpointBox courseId={c.id} title={c.title} checkpoints={act.checkpoints} onDone={refresh} notify={notify} />
      <ListenBox course={summary} onDone={refresh} notify={notify} />

      <div className="prod-grid">
        <aside className="panel brief" aria-labelledby="course-h">
          <div className="panel-h">
            <h2 id="course-h">Your course</h2>
          </div>
          <div className="panel-b">
            <dl className="facts">
              <dt>Lessons</dt>
              <dd>
                {c.lessons.length} · {LANGUAGE[c.language]}
              </dd>
              <dt>Overview</dt>
              <dd>{c.overview ? `${c.overview.words.toLocaleString("en")} words` : "None"}</dd>
              <dt>Format</dt>
              <dd>{ASPECT_NAME[c.picks.aspect]}</dd>
              <dt>Look</dt>
              <dd>{c.look?.name ?? (c.picks.lookId === "auto" ? "Director chooses" : (c.picks.lookName ?? c.picks.lookId))}</dd>
              <dt>Voice</dt>
              <dd>{c.voice?.provider === "own" || c.picks.voice === "own" ? "Your own voice-overs" : c.voice ? `${c.voice.name} · ${c.voice.provider === "fish" ? "Fish Audio" : "Google AI Studio"}` : c.picks.voice === "auto" ? "Director chooses" : c.picks.voice === "fish" ? "Fish Audio" : "Google AI Studio"}</dd>
              <dt>Colours</dt>
              <dd className="colours">
                <i style={{ background: c.picks.theme.primary }} /> {c.picks.theme.primary} <i style={{ background: c.picks.theme.secondary }} /> {c.picks.theme.secondary}
                {c.picks.theme.name ? ` · ${c.picks.theme.name}` : ""}
              </dd>
              {skillTitles.length > 0 && (
                <>
                  <dt>Skills</dt>
                  <dd>{skillTitles.join(", ")}</dd>
                </>
              )}
              {c.picks.directionPrompt && (
                <>
                  <dt>Direction</dt>
                  <dd dir="auto">{c.picks.directionPrompt}</dd>
                </>
              )}
              {c.picks.realScenes && (
                <>
                  <dt>Realistic scenes</dt>
                  <dd>
                    Google Flow · {c.flowCredits?.spent ?? 0} of {c.picks.realScenes.budget} credits used
                  </dd>
                </>
              )}
              {c.picks.saveFolder && (
                <>
                  <dt>Saved to</dt>
                  <dd dir="ltr">{c.picks.saveFolder}</dd>
                </>
              )}
              <dt>Voices</dt>
              <dd>{c.picks.listenFirst === false ? "Go on without listening" : "You listen to each first"}</dd>
              <dt>Started</dt>
              <dd>{timeAgo(c.createdAt)}</dd>
            </dl>
            <div className="studio-line">
              <span>Scripts from</span>
              <code dir="ltr">{c.folder}</code>
            </div>
          </div>
        </aside>

        <div className="col">
          <section className="director" aria-labelledby="crew-h">
            <div className="director-top">
              <DirectorMark live={running.length > 0 && c.status === "running"} />
              <div>
                <div className="who">Course sessions · agents</div>
                <h2 className="headline" id="crew-h">
                  {headline}
                </h2>
              </div>
            </div>
            <p className={`activity${act.working.length ? " live" : ""}`} aria-live="polite">
              <span className="caret" aria-hidden />
              <span key={act.activity[0]?.at ?? "none"} data-k dir="auto">
                {act.activity[0]?.text ?? "Getting ready"}
              </span>
            </p>
            {act.working.length > 0 && (
              <ul className="crew">
                {act.working.map((w) => (
                  <li key={w.worker}>
                    <b>{sessionName(w.worker)}</b> <span dir="auto">{w.task}</span>
                    {w.since && <span className="m"> · since {timeAgo(w.since)}</span>}
                  </li>
                ))}
              </ul>
            )}
            {sessions.length > 0 && (
              <ul className="session-list" aria-label="This course's agent sessions">
                {sessions.map((s) => (
                  <li key={s.name} className={s.state} title={`${s.role === "master" ? "The master session: plan, voice, frame, sample, final check" : `Lesson ${s.lesson}'s session`} · ${{ running: "working now", queued: "has work, waiting for a free place", resting: "nothing to do now", done: "finished" }[s.state]}${s.task ? ` · ${s.task}` : ""}`}>
                    <i aria-hidden /> {s.role === "master" ? "Master" : `L${String(s.lesson).padStart(2, "0")}`}
                    <span className="sr-only"> {s.state}</span>
                  </li>
                ))}
              </ul>
            )}
            {c.status !== "done" && <AgentSentences courseId={c.id} title={c.title} lessons={c.lessons} notify={notify} />}
            {c.plan && (
              <div className="direction-card plan-card">
                <div>
                  <div className="name">The course plan</div>
                  <p className="why" dir="auto">
                    {c.plan.arc}
                  </p>
                  {c.plan.devices.length > 0 && (
                    <div className="chips">
                      {c.plan.devices.map((d) => (
                        <span className="chip" key={d.name} title={`${d.principle} · ${d.example}`}>
                          {d.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
            {act.decisions.length > 0 && (
              <div className="director-more">
                <span>
                  {stepsDone} of {tasks.length} steps done
                </span>
                <button type="button" aria-expanded={showDecisions} onClick={() => setShowDecisions(!showDecisions)}>
                  {showDecisions ? "Hide decisions" : `${act.decisions.length} ${act.decisions.length === 1 ? "decision" : "decisions"}`}
                </button>
              </div>
            )}
            {showDecisions && (
              <ul className="decisions">
                {act.decisions.map((x, i) => (
                  <li key={i} dir="auto">
                    {x.lesson ? <span className="lcode">L{String(x.lesson).padStart(2, "0")} </span> : null}
                    <b>{x.topic}:</b> {x.choice} <span>· {x.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel" aria-labelledby="lessons-h">
            <div className="panel-h">
              <h2 id="lessons-h">Lessons</h2>
              <span className="aside">
                {done.length} of {c.lessons.length} done
              </span>
            </div>
            <ol className="stages">
              {c.lessons.map((l) => {
                const isOpen = open === l.n;
                return (
                  <li className="stage" key={l.n} data-open={isOpen}>
                    <button type="button" className="stage-row" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : l.n)}>
                      <StageIcon state={LESSON[l.state].icon} n={l.n} />
                      <span>
                        <span className="title" dir="auto">
                          {l.code} {l.title}
                        </span>
                        <span className="line" style={{ display: "block" }}>
                          {lessonLine(c, l)}
                        </span>
                      </span>
                      <span className="when">
                        <span className={`state-label ${l.state}`}>{LESSON[l.state].label}</span>
                        <ChevronDown className="chev" aria-hidden />
                      </span>
                    </button>
                    {isOpen && <LessonDetail c={c} l={l} summary={summary} onWatch={() => setWatch(l.n)} notify={notify} />}
                  </li>
                );
              })}
            </ol>
          </section>
        </div>

        <div className="col video-col">
          <section className="panel" aria-labelledby="videos-h">
            <div className="panel-h">
              <h2 id="videos-h">Your videos</h2>
              <span className="aside">
                {done.length} of {c.lessons.length}
              </span>
            </div>
            <div className="panel-b">
              {shown?.videoFile ? (
                <>
                  <div className={`screen${shape}`}>
                    <video key={shown.n} src={bulk.videoUrl(c.id, shown.n)} controls preload="metadata" />
                  </div>
                  <p className="now-playing" dir="auto">
                    <CircleCheck aria-hidden /> {shown.code} {shown.title}
                    {shown.totalSec ? ` · ${mins(shown.totalSec)}` : ""}
                  </p>
                </>
              ) : (
                <div className={`screen${shape}`}>
                  <div className="empty">
                    <Film aria-hidden />
                    Each lesson plays here as soon as SYRA Studio has rendered it.
                  </div>
                </div>
              )}
              <div className="strip lesson-strip" aria-label="Lessons">
                {c.lessons.map((l) =>
                  l.videoFile ? (
                    <button key={l.n} type="button" className={`cell done${shown?.n === l.n ? " on" : ""}`} title={`${l.code} ${l.title}: play`} onClick={() => setWatch(l.n)}>
                      {l.n}
                    </button>
                  ) : (
                    <span key={l.n} className={`cell ${l.state}`} title={`${l.code} ${l.title}: ${LESSON[l.state].label}`}>
                      {l.n}
                    </span>
                  ),
                )}
              </div>
              {c.studio?.dir && (
                <div className="studio-line">
                  <span>Project</span>
                  <code dir="ltr">{c.studio.dir}</code>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {act.activity.length > 1 && (
        <section className="panel course-log" aria-labelledby="log-h">
          <div className="panel-h">
            <h2 id="log-h">What happened</h2>
          </div>
          <ul>
            {act.activity.slice(0, 25).map((a, i) => (
              <li key={i} dir="auto">
                <span className="m">{timeAgo(a.at)}</span> {a.text}
              </li>
            ))}
          </ul>
        </section>
      )}
      {toast}
    </main>
  );
}

/** One plain line under a lesson's title: what it is doing, or what it has. */
function lessonLine(c: Course, l: CourseLesson): string {
  const scenes = l.scenes ?? [];
  const built = scenes.filter((s) => s.file).length;
  const parts: string[] = [`${l.words.toLocaleString("en")} words`];
  if (l.voiceSec) parts.push(`voice ${mins(l.voiceSec)}`);
  if (scenes.length) parts.push(`${built} of ${scenes.length} scenes built`);
  if (l.totalSec && l.state === "done") parts.push(`video ${mins(l.totalSec)}`);
  if (l.voiceRedo && l.state === "voice") parts.push(`recording again: “${l.voiceRedo}”`);
  const working = (c.tasks ?? []).find((t) => t.lesson === l.n && t.status === "leased");
  if (working) parts.push(`now: ${working.title.replace(/^L\d\d: /, "")}`);
  return parts.join(" · ");
}

function LessonDetail({ c, l, summary, onWatch, notify }: { c: Course; l: CourseLesson; summary: CourseSummary; onWatch: () => void; notify: (m: string) => void }) {
  const steps = (c.tasks ?? []).filter((t) => t.lesson === l.n && t.kind !== "scene_build");
  const voiceAt = summary.lessons.find((x) => x.n === l.n)?.voiceAt;
  return (
    <div className="stage-detail">
      {l.note && (
        <div className="errorbox" role="alert">
          <b dir="auto">{l.note}</b>
        </div>
      )}
      <ul className="tasks">
        {steps.map((t) => (
          <li key={t.id}>
            <TaskIcon status={TASK_STATUS[t.status]} />
            <span>
              {t.title.replace(/^L\d\d: /, "")}
              {t.status === "leased" && t.lease && <span className="tm"> · {sessionName(t.lease.worker)}</span>}
              {t.kind === "voice_listen" && t.status === "ready" && <span className="tm"> · waiting for you</span>}
            </span>
            <span className="ts">{t.doneAt ? timeAgo(t.doneAt) : ""}</span>
          </li>
        ))}
      </ul>
      {(l.scenes ?? []).length > 0 && (
        <ol className="scene-list">
          {l.scenes!.map((s) => (
            <li key={s.n}>
              {s.clip && <span className={`clip-tag${s.clipSkipped ? " off" : ""}`} title={s.clipSkipped ? `Planned as realistic, made as motion graphics: ${s.clipSkipped}` : s.clip}>{s.clipSkipped ? "motion graphics instead" : s.clipMedia ? "realistic" : "realistic (to make)"}</span>}
              <b>{s.idea}</b>{" "}
              <span className="m">
                {s.start.toFixed(1)}–{s.end.toFixed(1)} s{s.file ? "" : " · not built yet"}
                {s.redo ? ` · being redone: ${s.redo}` : ""}
              </span>
              <div className="says" dir="auto">
                {s.says}
              </div>
            </li>
          ))}
        </ol>
      )}
      {l.voiceFile && l.voiceSec ? <TrackPlayer url={bulk.voiceUrl(c.id, l.n, voiceAt)} title={`${l.code} voice`} durationSec={l.voiceSec} onNotice={notify} /> : null}
      {l.videoFile && (
        <div className="row-actions">
          <button type="button" className="btn small" onClick={onWatch}>
            <Play /> Watch this lesson
          </button>
        </div>
      )}
    </div>
  );
}
