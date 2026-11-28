import { useState } from "react";
import { ChevronDown, MonitorPlay, RefreshCw, RotateCcw } from "lucide-react";
import { asset, elapsed, stageViews, type Command, type Production, type StageView } from "@syra-flow/shared";
import { AudioClip, Bar, STAGE_LABEL, StageIcon, TaskIcon } from "./bits.tsx";

export function StageList({ p, send, notify }: { p: Production; send: (c: Command) => void; notify: (m: string) => void }) {
  const views = stageViews(p);
  const [open, setOpen] = useState<string | null>(null);

  if (!views.length) {
    return (
      <section className="panel" aria-labelledby="stages-h">
        <div className="panel-h">
          <h2 id="stages-h">Production</h2>
        </div>
        <div className="panel-b" style={{ color: "var(--mute)" }}>
          The stages appear here as soon as the Director has read the script.
        </div>
      </section>
    );
  }

  const done = views.filter((v) => v.state === "completed").length;
  return (
    <section className="panel" aria-labelledby="stages-h">
      <div className="panel-h">
        <h2 id="stages-h">Production</h2>
        <span className="aside">
          {done} of {views.length} stages done
        </span>
      </div>
      <ol className="stages">
        {views.map((v, i) => {
          const isOpen = open === v.stage.id;
          return (
            <li className="stage" key={v.stage.id} data-open={isOpen}>
              <button type="button" className="stage-row" aria-expanded={isOpen} aria-controls={`sd-${v.stage.id}`} onClick={() => setOpen(isOpen ? null : v.stage.id)}>
                <StageIcon state={v.state} n={i + 1} />
                <span>
                  <span className="title">{v.stage.title}</span>
                  <span className="line" dir="auto" style={{ display: "block" }}>
                    {v.line}
                  </span>
                  {(v.state === "running" || (v.state === "needs_review" && v.fraction != null)) && <Bar fraction={v.fraction} label={`${v.stage.title} progress`} />}
                </span>
                <span className="when">
                  {v.state !== "not_started" && v.state !== "completed" && <span className={`state-label ${v.state}`}>{STAGE_LABEL[v.state]}</span>}
                  {v.state === "completed" && <span>{elapsed(v.startedAt, v.endedAt)}</span>}
                  <ChevronDown className="chev" aria-hidden />
                </span>
              </button>
              {isOpen && <StageDetail id={`sd-${v.stage.id}`} p={p} v={v} send={send} notify={notify} />}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function StageDetail({ id, p, v, send, notify }: { id: string; p: Production; v: StageView; send: (c: Command) => void; notify: (m: string) => void }) {
  const outputs = v.tasks.flatMap((t) => t.output?.assetIds ?? []).map((a) => asset(p, a)).filter((a) => !!a);
  const frames = outputs.filter((a) => a.kind === "frame" || a.kind === "image");
  const voices = outputs.filter((a) => a.kind === "voice");
  const failed = v.tasks.find((t) => t.status === "failed");
  const lastTask = [...v.tasks].reverse().find((t) => t.status === "completed");
  const why = v.tasks[0]?.why;
  const multi = v.tasks.length > 1;
  const tall = p.input.aspect === "9:16";

  return (
    <div className="stage-detail" id={id}>
      {why && <p className="why">{why}</p>}

      {multi && (
        <ul className="tasks">
          {v.tasks.map((t) => (
            <li key={t.id}>
              <TaskIcon status={t.status} />
              <span>
                {t.title}
                {t.progress?.label && t.status === "running" && <span className="tm"> · {t.progress.label}</span>}
                {t.status === "stale" && <span className="tm"> · will be redone</span>}
              </span>
              <span className="ts">{t.status === "completed" ? elapsed(t.startedAt, t.endedAt) : ""}</span>
            </li>
          ))}
        </ul>
      )}

      {v.stage.kind === "understand" && p.analysis && (
        <div>
          <p style={{ margin: "0 0 6px" }}>{p.analysis.summary}</p>
          <ul style={{ margin: 0, paddingInlineStart: 18, color: "var(--ink-2)", fontSize: 14 }}>
            {p.analysis.keyPoints.map((k) => (
              <li key={k}>{k}</li>
            ))}
          </ul>
        </div>
      )}

      {v.stage.kind === "scenes" && p.scenes.length > 0 && (
        <ol style={{ margin: 0, paddingInlineStart: 20, display: "grid", gap: 6, fontSize: 14 }}>
          {p.scenes.map((s) => (
            <li key={s.id}>
              <b style={{ fontWeight: 500 }}>{s.title}</b>{" "}
              <span style={{ color: "var(--mute)" }}>
                {s.startSec.toFixed(1)}–{s.endSec.toFixed(1)} s
              </span>
              <div dir="rtl" style={{ color: "var(--ink-2)", fontSize: 13.5 }}>
                {s.line}
              </div>
            </li>
          ))}
        </ol>
      )}

      {v.stage.kind === "quality" && p.quality && p.quality.findings.length > 0 && (
        <ul className="findings">
          {p.quality.findings.map((f, i) => (
            <li key={i}>
              <span>
                {f.where ? `${f.where}: ` : ""}
                {f.message}
              </span>
              {f.fixed && <span className="fx">fixed</span>}
            </li>
          ))}
        </ul>
      )}

      {voices.map((a) => (
        <AudioClip key={a.id} url={a.url} title={a.title} durationSec={a.durationSec} simulated={a.simulated} onNotice={notify} />
      ))}
      {frames.length > 0 && (
        <div className="outputs">
          {frames.map((a) => (
            <img key={a.id} className={tall && a.kind === "frame" ? "tall" : undefined} src={a.url} alt={a.title} />
          ))}
        </div>
      )}

      {failed && (
        <div className="errorbox" role="alert">
          <b>{failed.attempts.at(-1)?.error?.message}</b>
          <p>{failed.attempts.at(-1)?.error?.hint ?? `Tried ${failed.attempts.length} ${failed.attempts.length === 1 ? "time" : "times"}.`}</p>
        </div>
      )}

      <div className="row-actions">
        {failed?.attempts.at(-1)?.error?.retryable && p.status !== "cancelled" && (
          <button type="button" className="btn primary small" onClick={() => send({ type: "retry_task", taskId: failed.id })}>
            <RotateCcw /> Try again
          </button>
        )}
        {v.state === "completed" && lastTask && ["voice", "scenes", "build", "direction"].includes(v.stage.kind) && p.status !== "cancelled" && (
          <button type="button" className="btn small" onClick={() => send({ type: "regenerate_task", taskId: lastTask.id })}>
            <RefreshCw /> Redo this step
          </button>
        )}
        {(v.stage.kind === "build" || v.stage.kind === "preview") && p.studio.projectDir && (
          <button type="button" className="btn small" onClick={() => send({ type: "open_in_studio" })}>
            <MonitorPlay /> Open in SYRA Studio
          </button>
        )}
      </div>
    </div>
  );
}
