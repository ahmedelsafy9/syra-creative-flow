// The master session's two checkpoints with the team (docs/04-course-sessions.md §3): the course frame (stills of
// lesson 1's intro and outro) and a 3-second sample of lesson 1. The team approves each, or sends it back with notes;
// no lesson is designed before both are approved. Used on the Courses screen and on a course's own page.

import { useState } from "react";
import { Check, Clapperboard, RotateCcw } from "lucide-react";
import type { CourseCheckpoint } from "@syra-flow/shared";
import { bulk } from "../data/bulk.ts";

const TEXT = {
  frame: {
    title: "The course frame is ready for you",
    d: "Lesson 1's intro and outro, as every lesson will open and close. Nothing of the lessons is designed until you approve it and the sample.",
    ok: "Looks right",
    okDone: "The frame is approved: the master session makes the 3-second sample next.",
    placeholder: "What should change? e.g. the title bigger, a calmer background, the logo smaller\nمثلاً: العنوان أكبر والخلفية أهدى",
    waiting: "The master session is reworking the frame with your notes",
  },
  sample: {
    title: "The 3-second sample is ready for you",
    d: "A real moment of lesson 1, made the way every lesson will be. Once you say this is the course, every lesson session starts designing.",
    ok: "This is the course",
    okDone: "Approved: the lesson sessions design every lesson now.",
    placeholder: "What should change? e.g. slower motion, more of the second colour, bolder type\nمثلاً: الحركة أهدى واللون التاني يبان أكتر",
    waiting: "The master session is reworking the sample with your notes",
  },
} as const;

export function CheckpointBox({ courseId, title, checkpoints, onDone, notify }: { courseId: string; title: string; checkpoints?: CourseCheckpoint[]; onDone: () => Promise<void>; notify: (m: string) => void }) {
  const [note, setNote] = useState<{ which: "frame" | "sample"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = (checkpoints ?? []).filter((x) => x.state === "ready");
  const reworking = (checkpoints ?? []).filter((x) => x.state === "waiting" && x.note);
  if (!ready.length && !reworking.length) return null;
  const answer = async (which: "frame" | "sample", a: { ok: true } | { redo: string }) => {
    setBusy(true);
    try {
      await bulk.answerCheckpoint(courseId, which, a);
      notify("ok" in a ? `${title}: ${TEXT[which].okDone}` : `${title}: the master session works your notes in, then shows you again.`);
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
      {ready.map((cp) => (
        <div key={cp.kind} className="cp">
          <div className="lb-head">
            <Clapperboard aria-hidden />
            <span>
              <b>{TEXT[cp.kind].title}</b>
              <span className="d">{TEXT[cp.kind].d}</span>
            </span>
          </div>
          {cp.kind === "frame" && cp.stills ? (
            <div className="cp-stills">
              {Array.from({ length: cp.stills }, (_, i) => (
                <a key={i} href={bulk.frameStillUrl(courseId, i + 1, cp.at)} target="_blank" rel="noreferrer">
                  <img src={bulk.frameStillUrl(courseId, i + 1, cp.at)} alt={i === 0 ? "Lesson 1's intro" : "Lesson 1's outro"} loading="lazy" />
                  <span className="d">{i === 0 ? "Intro" : "Outro"}</span>
                </a>
              ))}
            </div>
          ) : null}
          {cp.kind === "sample" && cp.video ? <video className="cp-video" src={bulk.sampleUrl(courseId, cp.at)} controls loop playsInline preload="metadata" /> : null}
          {note?.which === cp.kind ? (
            <form
              className="lb-redo"
              onSubmit={(e) => {
                e.preventDefault();
                if (note.text.trim()) void answer(cp.kind, { redo: note.text.trim() });
              }}
            >
              <textarea autoFocus dir="auto" rows={3} maxLength={1500} value={note.text} onChange={(e) => setNote({ which: cp.kind, text: e.target.value })} placeholder={TEXT[cp.kind].placeholder} aria-label={`What to change in the ${cp.kind === "frame" ? "course frame" : "sample"}`} />
              <span className="lb-actions">
                <button type="button" className="btn quiet small" onClick={() => setNote(null)} disabled={busy}>
                  Cancel
                </button>
                <button type="submit" className="btn small" disabled={busy || !note.text.trim()}>
                  <RotateCcw /> Send back with these notes
                </button>
              </span>
            </form>
          ) : (
            <span className="lb-actions">
              <button type="button" className="btn quiet small" disabled={busy} onClick={() => setNote({ which: cp.kind, text: "" })}>
                <RotateCcw /> Change something
              </button>
              <button type="button" className="btn primary small" disabled={busy} onClick={() => void answer(cp.kind, { ok: true })}>
                <Check /> {TEXT[cp.kind].ok}
              </button>
            </span>
          )}
        </div>
      ))}
      {reworking.map((cp) => (
        <p key={cp.kind} className="lb-asked" dir="auto">
          {TEXT[cp.kind].waiting}: “{cp.note}”
        </p>
      ))}
    </div>
  );
}
