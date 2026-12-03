// A course's sentences for the team's own agents (owner, 2026-12-01): like a single video's "Copy the sentence", one
// line per session (the master and each lesson) to paste into any agent connected to SYRA Creative Flow. The app
// starts no session of its own for a session an agent is working on.

import { useState } from "react";
import { Bot, Copy } from "lucide-react";
import { agentSentence } from "../data/bulk.ts";

export function AgentSentences({ courseId, title, lessons, notify }: { courseId: string; title: string; lessons: { n: number; title: string }[]; notify: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const copy = (line: string, who: string) =>
    navigator.clipboard.writeText(line).then(
      () => notify(`Copied ${who}'s sentence. Paste it in your agent.`),
      () => notify("Couldn't copy: select the line and copy it."),
    );
  const rows = [{ who: "The course session", line: agentSentence(courseId, title) }, ...lessons.map((l) => ({ who: `L${String(l.n).padStart(2, "0")}`, line: agentSentence(courseId, title, l) }))];
  return (
    <div className="agent-lines">
      <button type="button" className="btn quiet small" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Bot /> {open ? "Hide the sentences per session" : "A sentence per session"}
      </button>
      {open && (
        <>
          <p className="help">Paste a line into any agent connected to SYRA Creative Flow (Settings shows how to connect one). Start with the course session; each lesson can go to its own agent. (The one sentence above does all this for you.) The app starts no session of its own for one an agent is working on.</p>
          <ul>
            {rows.map((r) => (
              <li key={r.who}>
                <span className="who">{r.who}</span>
                <span className="line" dir="auto">
                  {r.line}
                </span>
                <button type="button" className="btn small" onClick={() => void copy(r.line, r.who === "The course session" ? "the course session" : r.who)}>
                  <Copy /> Copy
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
