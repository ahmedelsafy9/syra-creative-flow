// "Waiting for an agent" for courses (owner, 2026-12-02): like a prepared single video's card, one sentence to paste
// into any agent connected to SYRA Creative Flow, once for every course in production: the agent takes the courses'
// free sessions one after another (flow_courses), every course's frame and sample first, then the lessons. Shown while
// a course has work that no session runs.

import { Hand } from "lucide-react";

/** The one sentence for every course in production. */
export const COURSES_LINE = "Make my SYRA Creative Flow courses";

export function CourseAgentCard({ waiting, running, appSessions, notify }: { waiting: number; running: number; appSessions?: number; notify: (m: string) => void }) {
  if (!waiting) return null;
  return (
    <section className="needs calm" aria-live="polite">
      <div className="needs-top">
        <Hand />
        <div>
          <h2>{running ? `${waiting} session${waiting === 1 ? "" : "s"} waiting for an agent` : "Waiting for an agent"}</h2>
          <p>Open your agent (with SYRA Creative Flow connected) and say, once for all your courses:</p>
          <p dir="auto" style={{ fontWeight: 600, color: "var(--ink)", marginTop: 6 }}>
            {COURSES_LINE}
          </p>
          <p className="hint" style={{ marginTop: 6 }}>
            The agent makes every course's frame and 3-second sample first, for you to approve here in one go, then the lessons, course by course, until all are done. Say it in more chats to go faster: each one takes different work.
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
}
