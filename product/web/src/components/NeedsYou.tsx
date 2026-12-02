import { useState } from "react";
import { Hand, Headphones, MonitorPlay, Pause, PlugZap, RotateCcw, TriangleAlert } from "lucide-react";
import { asset, openApproval, type Command, type Production } from "@syra-flow/shared";
import { AudioClip, TrackPlayer } from "./bits.tsx";

/**
 * The one place the production asks for the person. At most one band shows, the most urgent first:
 * Studio closed → a question from the Director → a failed step that needs Retry → paused.
 */
export function NeedsYou({ p, send, notify }: { p: Production; send: (c: Command) => void; notify: (m: string) => void }) {
  const approval = openApproval(p);
  const [note, setNote] = useState("");
  const [noting, setNoting] = useState<string | null>(null);

  if (p.status === "completed" || p.status === "cancelled") return null;

  if (p.status === "draft") {
    const line = `Make my SYRA Creative Flow production “${p.title}”`;
    return (
      <section className="needs calm" aria-live="polite">
        <div className="needs-top">
          <Hand />
          <div>
            <h2>Waiting for an agent</h2>
            <p>Open your agent (with SYRA Creative Flow connected) and say:</p>
            <p dir="auto" style={{ fontWeight: 600, color: "var(--ink)", marginTop: 6 }}>{line}</p>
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

  if (p.studio.connection === "not_running" || p.studio.connection === "needs_update") {
    return (
      <section className="needs bad" aria-live="polite">
        <div className="needs-top">
          <PlugZap />
          <div>
            <h2>{p.studio.connection === "needs_update" ? "SYRA Studio needs an update" : "SYRA Studio isn't open"}</h2>
            <p>Steps that build in Studio are waiting. Everything done so far is kept, and the production carries on by itself once Studio is back.</p>
          </div>
        </div>
        <div className="opts">
          <button type="button" className="btn primary" onClick={() => send({ type: "open_in_studio" })}>
            Open SYRA Studio
          </button>
        </div>
      </section>
    );
  }

  if (approval) {
    const assets = approval.assetIds.map((id) => asset(p, id)).filter((a) => !!a);
    const images = assets.filter((a) => a.kind === "image" || a.kind === "frame");
    const voices = assets.filter((a) => a.kind === "voice");
    const tall = p.input.aspect === "9:16";
    // "change" (and "redo" for the voice) needs words; every other option sends whatever note was typed (optional).
    const wantsWords = (id: string) => id === "change" || id === "redo";
    const choose = (id: string) => {
      if (wantsWords(id) && noting !== id) return setNoting(id);
      if (wantsWords(id) && !note.trim()) return;
      send({ type: "resolve_approval", approvalId: approval.id, choice: id, note: note.trim() || undefined });
      setNote("");
      setNoting(null);
    };
    return (
      <section className="needs" aria-live="polite">
        <div className="needs-top">
          {approval.kind === "preview" ? <MonitorPlay /> : approval.kind === "voice" ? <Headphones /> : <Hand />}
          <div>
            <h2>{approval.question}</h2>
            <p>{approval.why}</p>
          </div>
        </div>
        {approval.kind === "voice" && voices.length > 0 && (
          <div className="voice-review">
            {voices.map((a) => (
              <TrackPlayer key={a.id} url={a.url} title={a.title} durationSec={a.durationSec} onNotice={notify} />
            ))}
            <p className="hint">Play it to the end: everything in the video is timed to this voice.</p>
          </div>
        )}
        {approval.kind !== "voice" && (images.length > 0 || voices.length > 0) && (
          <div className="assets">
            {images.slice(0, 6).map((a) => (
              <img key={a.id} src={a.url} alt={a.title} style={tall && a.kind === "frame" ? { aspectRatio: "9 / 16", height: 96 } : undefined} />
            ))}
            {voices.map((a) => (
              <AudioClip key={a.id} url={a.url} title={a.title} durationSec={a.durationSec} simulated={a.simulated} onNotice={notify} />
            ))}
          </div>
        )}
        {approval.kind === "preview" && (
          <div className="opts">
            <button type="button" className="btn" onClick={() => send({ type: "open_in_studio" })}>
              <MonitorPlay /> Open in SYRA Studio
            </button>
          </div>
        )}
        {noting && (
          <textarea
            className="note-field"
            dir="auto"
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              noting === "change"
                ? "What should change? For example: make scene 3 slower, the headline is too long"
                : noting === "redo"
                  ? "What should change in the voice? For example: slower, warmer, a different voice, say this word differently"
                  : "Anything the Director should keep in mind? (optional)"
            }
          />
        )}
        <div className="opts">
          {approval.options
            .filter((o) => !noting || !wantsWords(noting) || o.id === noting)
            .map((o) => (
              <button
                key={o.id}
                type="button"
                className={`btn${o.recommended || noting === o.id ? " violet" : ""}`}
                onClick={() => choose(o.id)}
                disabled={noting === o.id && wantsWords(o.id) && !note.trim()}
              >
                {noting === o.id && wantsWords(o.id) ? "Send to the Director" : o.label}
              </button>
            ))}
          {approval.allowNote && !noting && (
            <button type="button" className="btn quiet" onClick={() => setNoting("note")}>
              Add a note
            </button>
          )}
          {noting && (
            <button type="button" className="btn quiet" onClick={() => (setNoting(null), setNote(""))}>
              {wantsWords(noting) ? "Back" : "Remove note"}
            </button>
          )}
        </div>
      </section>
    );
  }

  const failed = p.plan?.tasks.find((t) => t.status === "failed" && t.attempts.at(-1)?.error?.retryable);
  // Only once the engine has given up on its own retries and is waiting for the person.
  if (failed && p.status === "waiting_for_user") {
    const err = failed.attempts.at(-1)!.error!;
    return (
      <section className="needs bad" aria-live="polite">
        <div className="needs-top">
          <TriangleAlert />
          <div>
            <h2>{err.message}</h2>
            <p>
              {failed.title} stopped after {failed.attempts.length} tries. {err.hint ?? "Nothing else is lost. Try this step again."}
            </p>
          </div>
        </div>
        <div className="opts">
          <button type="button" className="btn primary" onClick={() => send({ type: "retry_task", taskId: failed.id })}>
            <RotateCcw /> Try again
          </button>
          <a className="btn quiet" href="#/settings">
            Voice settings
          </a>
        </div>
      </section>
    );
  }

  if (p.status === "paused") {
    // A pause the person didn't ask for carries its reason; "the rest arrives in the next build" can't be resumed.
    const final = !!p.pauseReason && /next build|every planned step/i.test(p.pauseReason);
    return (
      <section className="needs calm" aria-live="polite">
        <div className="needs-top">
          <Pause />
          <div>
            <h2>{final ? "This is as far as this version goes" : "Paused"}</h2>
            <p>{p.pauseReason ?? "Nothing new starts until you resume. A step already running in SYRA Studio finishes first."}</p>
          </div>
        </div>
        <div className="opts">
          {!final && (
            <button type="button" className="btn primary" onClick={() => send({ type: "resume" })}>
              Resume
            </button>
          )}
          {p.studio.projectDir && (
            <button type="button" className="btn" onClick={() => send({ type: "open_in_studio" })}>
              Open in SYRA Studio
            </button>
          )}
        </div>
      </section>
    );
  }
  return null;
}
