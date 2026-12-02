// The master session's preview for the team (docs/04-course-sessions.md §3): the course frame (stills of lesson 1's
// intro and outro) and a 3-second sample of lesson 1, made one after the other and reviewed together (owner,
// 2026-12-02: the team approves every course's preview in one sitting, then leaves the PC to make them all). The team
// approves it, or sends it back with notes; no lesson is designed before it is approved. Used on the Courses screen
// and on a course's own page.

import { useState } from "react";
import { Check, Clapperboard, RotateCcw } from "lucide-react";
import type { CourseCheckpoint } from "@syra-flow/shared";
import { bulk } from "../data/bulk.ts";

export function CheckpointBox({ courseId, title, checkpoints, onDone, notify }: { courseId: string; title: string; checkpoints?: CourseCheckpoint[]; onDone: () => Promise<void>; notify: (m: string) => void }) {
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = (checkpoints ?? []).filter((x) => x.state === "ready");
  const reworking = (checkpoints ?? []).filter((x) => x.state === "waiting" && x.note);
  if (!ready.length && !reworking.length) return null;
  const frame = ready.find((x) => x.kind === "frame");
  const sample = ready.find((x) => x.kind === "sample");
  const answer = async (a: { ok: true } | { redo: string }) => {
    setBusy(true);
    try {
      await bulk.answerCheckpoint(courseId, "course", a);
      notify("ok" in a ? `${title}: approved. Its lessons are made as soon as it's their turn.` : `${title}: the master session works your notes in, then shows you again.`);
      setNote(null);
      await onDone();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="listen-box checkpoint-box">
      {ready.length > 0 && (
        <div className="cp">
          <div className="lb-head">
            <Clapperboard aria-hidden />
            <span>
              <b>{frame && sample ? "The course's frame and sample are ready for you" : frame ? "The course frame is ready for you" : "The 3-second sample is ready for you"}</b>
              <span className="d">Lesson 1's intro and outro, as every lesson opens and closes, and a real 3-second moment made the way every lesson will be. Nothing of the lessons is designed until you approve it.</span>
            </span>
          </div>
          {frame?.stills ? (
            <div className="cp-stills">
              {Array.from({ length: frame.stills }, (_, i) => (
                <a key={i} href={bulk.frameStillUrl(courseId, i + 1, frame.at)} target="_blank" rel="noreferrer">
                  <img src={bulk.frameStillUrl(courseId, i + 1, frame.at)} alt={i === 0 ? "Lesson 1's intro" : "Lesson 1's outro"} loading="lazy" />
                  <span className="d">{i === 0 ? "Intro" : "Outro"}</span>
                </a>
              ))}
            </div>
          ) : null}
          {sample?.video ? <video className="cp-video" src={bulk.sampleUrl(courseId, sample.at)} controls loop playsInline preload="metadata" /> : null}
          {note !== null ? (
            <form
              className="lb-redo"
              onSubmit={(e) => {
                e.preventDefault();
                if (note.trim()) void answer({ redo: note.trim() });
              }}
            >
              <textarea autoFocus dir="auto" rows={3} maxLength={1500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={"What should change? e.g. the title bigger, slower motion, more of the second colour\nمثلاً: العنوان أكبر والحركة أهدى"} aria-label="What to change in the course's frame or sample" />
              <span className="lb-actions">
                <button type="button" className="btn quiet small" onClick={() => setNote(null)} disabled={busy}>
                  Cancel
                </button>
                <button type="submit" className="btn small" disabled={busy || !note.trim()}>
                  <RotateCcw /> Send back with these notes
                </button>
              </span>
            </form>
          ) : (
            <span className="lb-actions">
              <button type="button" className="btn quiet small" disabled={busy} onClick={() => setNote("")}>
                <RotateCcw /> Change something
              </button>
              <button type="button" className="btn primary small" disabled={busy} onClick={() => void answer({ ok: true })}>
                <Check /> This is the course
              </button>
            </span>
          )}
        </div>
      )}
      {reworking.map((cp) => (
        <p key={cp.kind} className="lb-asked" dir="auto">
          The master session is reworking the {cp.kind === "frame" ? "frame and sample" : "sample"} with your notes: “{cp.note}”
        </p>
      ))}
    </div>
  );
}
