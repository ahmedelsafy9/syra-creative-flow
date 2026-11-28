// The voices waiting for the team in a course (docs/03-bulk-production.md §11): play each, then "Sounds good" or
// "Record it again" with a note. Used on the Courses screen and on a course's own page.

import { useState } from "react";
import { Check, Headphones, RotateCcw } from "lucide-react";
import type { CourseSummary } from "@syra-flow/shared";
import { bulk } from "../data/bulk.ts";
import { TrackPlayer } from "./bits.tsx";

/**
 * The narrations waiting for the team: play each, then "Sounds good" (the lesson goes on into SYRA Studio) or
 * "Record it again" with what to change. Lessons being recorded again show the team's note.
 */
export function ListenBox({ course: c, onDone, notify }: { course: CourseSummary; onDone: () => Promise<void>; notify: (m: string) => void }) {
  const [redo, setRedo] = useState<{ n: number; note: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = c.lessons.filter((l) => l.state === "listen");
  const again = c.lessons.filter((l) => l.voiceRedo && l.state !== "listen");
  if (!ready.length && !again.length) return null;
  const run = async (what: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await what();
      notify(done);
      setRedo(null);
      await onDone();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="listen-box">
      {ready.length > 0 && (
        <div className="lb-head">
          <Headphones aria-hidden />
          <span>
            <b>
              {ready.length} voice{ready.length === 1 ? "" : "s"} ready to listen to
            </b>
            <span className="d">Each lesson goes into SYRA Studio for its scenes once you say its voice sounds good.</span>
          </span>
          {ready.length > 1 && (
            <button type="button" className="btn small" disabled={busy} onClick={() => void run(() => bulk.approveVoice(c.id), `${c.title}: ${ready.length} lessons go on into SYRA Studio.`)}>
              <Check /> All {ready.length} sound good
            </button>
          )}
        </div>
      )}
      <ul>
        {ready.map((l) => (
          <li key={l.n} className="lb-lesson">
            <span className="lb-title" dir="auto">
              {l.code} {l.title}
            </span>
            <TrackPlayer url={bulk.voiceUrl(c.id, l.n, l.voiceAt)} title={`${l.code} voice`} durationSec={l.voiceSec} onNotice={notify} />
            {redo?.n === l.n ? (
              <form
                className="lb-redo"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (redo.note.trim()) void run(() => bulk.redoVoice(c.id, l.n, redo.note.trim()), `${l.code} will be recorded again.`);
                }}
              >
                <textarea autoFocus dir="auto" rows={2} maxLength={1000} value={redo.note} onChange={(e) => setRedo({ n: l.n, note: e.target.value })} placeholder={"What should change? e.g. slower, warmer, say \"SYRA\" as one word\nمثلاً: أبطأ شوية ونبرة أدفى"} aria-label={`What to change in ${l.code}'s voice`} />
                <span className="lb-actions">
                  <button type="button" className="btn quiet small" onClick={() => setRedo(null)} disabled={busy}>
                    Cancel
                  </button>
                  <button type="submit" className="btn small" disabled={busy || !redo.note.trim()}>
                    <RotateCcw /> Record it again
                  </button>
                </span>
              </form>
            ) : (
              <span className="lb-actions">
                <button type="button" className="btn quiet small" disabled={busy} onClick={() => setRedo({ n: l.n, note: "" })}>
                  <RotateCcw /> Record it again
                </button>
                <button type="button" className="btn primary small" disabled={busy} onClick={() => void run(() => bulk.approveVoice(c.id, l.n), `${l.code} goes on into SYRA Studio.`)}>
                  <Check /> Sounds good
                </button>
              </span>
            )}
            {l.voiceRedo && (
              <span className="lb-asked" dir="auto">
                You asked: “{l.voiceRedo}”
              </span>
            )}
          </li>
        ))}
        {again.map((l) => (
          <li key={l.n} className="lb-lesson again" dir="auto">
            <span className="lb-title">
              {l.code} {l.title}
            </span>
            <span className="d">Being recorded again: “{l.voiceRedo}”</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
