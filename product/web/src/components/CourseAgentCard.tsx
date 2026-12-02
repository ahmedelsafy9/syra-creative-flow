// "Waiting for an agent" for courses (owner, 2026-12-02): like a prepared single video's card, one sentence to paste
// into any agent connected to SYRA Creative Flow, and that agent takes the course's free sessions one after another
// (flow_courses). Shown while a course has work that no session runs.

import { Hand } from "lucide-react";

/** The sentence for one course, or (no title) for every course in production. */
export const courseLine = (title?: string) => (title ? `Make my SYRA Creative Flow course “${title}”` : "Make my SYRA Creative Flow courses");

export function CourseAgentCard({ title, waiting, running, appSessions, notify }: { title?: string; waiting: number; running: number; appSessions?: number; notify: (m: string) => void }) {
  if (!waiting) return null;
  const line = courseLine(title);
  return (
    <section className="needs calm" aria-live="polite">
      <div className="needs-top">
        <Hand />
        <div>
          <h2>{running ? `${waiting} session${waiting === 1 ? "" : "s"} waiting for an agent` : "Waiting for an agent"}</h2>
          <p>Open your agent (with SYRA Creative Flow connected) and say:</p>
          <p dir="auto" style={{ fontWeight: 600, color: "var(--ink)", marginTop: 6 }}>
            {line}
          </p>
          <p className="hint" style={{ marginTop: 6 }}>
            The agent takes the {title ? "course's" : "courses'"} sessions one after another. Say it in more chats to go faster: each one takes a different session.
            {appSessions ? ` The app's own sessions take this work too while “Sessions at once” is above 0.` : ""}
          </p>
        </div>
      </div>
      <div className="opts">
        <button type="button" className="btn primary" onClick={() => navigator.clipboard.writeText(line).then(() => notify("Copied. Paste it in your agent."), () => notify("Couldn't copy: select the line and copy it."))}>
          Copy the sentence
        </button>
        <a className="btn quiet" href="#/settings">
          Connecting an agent
        </a>
      </div>
    </section>
  );
}
