import { useState } from "react";
import { Pencil } from "lucide-react";
import type { Command, Production } from "@syra-flow/shared";
import { useMeta } from "../data/hooks.ts";
import { TrackPlayer } from "./bits.tsx";

const ASPECT_NAME = { "16:9": "Landscape 16:9", "9:16": "Vertical 9:16", "1:1": "Square 1:1" } as const;

export function BriefPanel({ p, send, notify }: { p: Production; send: (c: Command) => void; notify: (m: string) => void }) {
  const [openScript, setOpenScript] = useState(false);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const finished = p.status === "completed" || p.status === "cancelled";
  const { options } = useMeta();
  // The voice-over the person uploaded on the start screen: it is the narration.
  const own = p.assets.find((a) => a.kind === "voice" && a.source === "You" && a.title === "Your recording");
  const skillTitles = (p.input.skills ?? [])
    .map((id) => options.skills.find((k) => k.id === id))
    .filter((k) => k && !k.always && k.source !== "built-in")
    .map((k) => k!.title);

  const save = () => {
    if (!text.trim()) return;
    send({ type: "change_instructions", text: text.trim() });
    notify("Sent to the Director. It applies to work that isn't finished yet.");
    setText("");
    setEditing(false);
  };

  return (
    <aside className="panel brief" aria-labelledby="brief-h">
      <div className="panel-h">
        <h2 id="brief-h">Your brief</h2>
      </div>
      <div className="panel-b">
        <div>
          <div className={`script${openScript ? " open" : ""}`} dir="auto">
            {p.input.script}
          </div>
          <button type="button" className="btn quiet small" style={{ marginTop: 6, paddingInline: 0 }} onClick={() => setOpenScript(!openScript)}>
            {openScript ? "Show less" : "Show the whole script"}
          </button>
        </div>
        {own && (
          <div className="own-voice-brief">
            <TrackPlayer url={own.url} title="Your recording" durationSec={own.durationSec} onNotice={notify} />
          </div>
        )}
        <div>
          <dl className="facts">
            <dt>Format</dt>
            <dd>{ASPECT_NAME[p.input.aspect]}</dd>
            <dt>Look</dt>
            <dd>{p.direction?.look.name ?? (p.input.style ? p.input.style : "Director chooses")}</dd>
            <dt>Voice</dt>
            <dd>{p.direction?.voice.voiceName ?? (p.input.voice === "own" ? "Your own recording" : p.input.voice === "fish" ? "Fish Audio" : p.input.voice === "ai-studio" ? "Google AI Studio" : "Director chooses")}</dd>
            {p.input.realScenes && (
              <>
                <dt>Realistic scenes</dt>
                <dd>
                  Google Flow · {p.flowCredits?.spent ?? 0} of {p.input.realScenes.budget} credits used
                </dd>
              </>
            )}
            <dt>Checks</dt>
            <dd>{p.input.approvals === "guided" ? "At the key moments" : "Only if stuck"}</dd>
            {skillTitles.length > 0 && (
              <>
                <dt>Skills</dt>
                <dd>{skillTitles.join(", ")}</dd>
              </>
            )}
            {p.input.directionPrompt && (
              <>
                <dt>Direction</dt>
                <dd dir="auto">{p.input.directionPrompt}</dd>
              </>
            )}
            {p.input.instructions && (
              <>
                <dt>Notes</dt>
                <dd dir="auto">{p.input.instructions}</dd>
              </>
            )}
          </dl>
          {!finished &&
            (editing ? (
              <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
                <textarea className="note-field" dir="auto" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="What should the Director do differently?" />
                <div className="row-actions">
                  <button type="button" className="btn primary small" disabled={!text.trim()} onClick={save}>
                    Send to the Director
                  </button>
                  <button type="button" className="btn quiet small" onClick={() => setEditing(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" className="btn small" style={{ marginTop: 14 }} onClick={() => setEditing(true)}>
                <Pencil /> Change instructions
              </button>
            ))}
        </div>
      </div>
    </aside>
  );
}
