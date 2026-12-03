// The one sentence for every course (owner, 2026-12-03): shown as soon as courses are started, for the team to paste
// into one chat of any agent connected to SYRA Creative Flow (Claude, Antigravity, Codex…). That chat leads all the
// courses: it starts one sub-session per course (flow_courses), and each course session starts its lessons'
// sub-sessions. Shown while any course is in production.

import { forwardRef } from "react";
import { Hand } from "lucide-react";
import { COURSES_SENTENCE } from "@syra-flow/shared";

/** The one sentence for every course in production. */
export const COURSES_LINE = COURSES_SENTENCE;

export const CourseAgentCard = forwardRef<HTMLElement, { waiting: number; running: number; appSessions?: number; flash?: boolean; notify: (m: string) => void }>(function CourseAgentCard({ waiting, running, appSessions, flash, notify }, ref) {
  const title = running ? `${running} agent session${running === 1 ? "" : "s"} working${waiting ? ` · ${waiting} waiting for an agent` : ""}` : "Give your courses to an agent";
  return (
    <section ref={ref} className={`needs calm${flash ? " flash" : ""}`} aria-live="polite">
      <div className="needs-top">
        <Hand />
        <div>
          <h2>{title}</h2>
          <p>Open one chat in your agent (Claude, Antigravity, Codex… with SYRA Creative Flow connected) and say, once for all your courses:</p>
          <p dir="auto" style={{ fontWeight: 600, color: "var(--ink)", marginTop: 6 }}>
            {COURSES_LINE}
          </p>
          <p className="hint" style={{ marginTop: 6 }}>
            That chat leads all your courses: it starts one session per course, and each course session (plan, voice, frame, final check) starts a session per lesson. The courses are made one after another until all are done.
            {appSessions ? ` The app's own sessions take this work too while “Sessions at once” is above 0.` : ""}
          </p>
        </div>
      </div>
      <div className="opts">
        <button type="button" className="btn primary" onClick={() => navigator.clipboard.writeText(COURSES_LINE).then(() => notify("Copied. Paste it in your agent."), () => notify("Couldn't copy: select the line and copy it."))}>
          Copy the sentence
        </button>
        <a className="btn quiet" href="#/settings">
          Connecting an agent
        </a>
      </div>
    </section>
  );
});
