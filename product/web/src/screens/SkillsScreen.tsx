import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { FilePlus2, PenLine, Trash2 } from "lucide-react";
import { Dialog, useToast } from "../components/bits.tsx";
import { useMeta, useSource } from "../data/hooks.ts";
import type { SkillOption, SkillUseKey } from "../data/source.ts";

interface SkillsView {
  skills: SkillOption[];
  claudeSkillsDir: string;
  addedDir: string;
  problems: { folder: string; problem: string }[];
  /** What the installed app put into the agent's skills folder at its last start (the skills it ships). */
  setup?: { installed: string[]; updated: string[]; kept: string[]; problems: string[] } | null;
}

export const USE_LABEL: Record<SkillUseKey, string> = {
  whole: "The whole video",
  story: "Writing and planning",
  look: "Look and voice",
  scenes: "Building scenes",
  review: "Checking quality",
};
const USE_KEYS = Object.keys(USE_LABEL) as SkillUseKey[];

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, init);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? "That didn't work. Try again.");
  return body as T;
}

const changed = () => dispatchEvent(new Event("syra:skills-changed"));

/** What is being added, waiting for the person to say when the agent should use it. */
type Pending = { kind: "file"; file: File };

export function SkillsScreen() {
  const source = useSource();
  const { options } = useMeta();
  const live = source.kind === "live";
  const [view, setView] = useState<SkillsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [writing, setWriting] = useState(false);
  const [editingUse, setEditingUse] = useState<SkillOption | null>(null);
  const [removing, setRemoving] = useState<SkillOption | null>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, notify] = useToast();
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!live) {
      setView({ skills: options.skills, claudeSkillsDir: "~/.claude/skills", addedDir: "", problems: [] });
      return;
    }
    try {
      setView(await api<SkillsView>("/api/skills"));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [live, options.skills]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(what: () => Promise<unknown>, done: string) {
    if (!live) return notify("This is the prototype: skills can be added in the live app.");
    setBusy(true);
    try {
      await what();
      notify(done);
      changed();
      await load();
      return true;
    } catch (e) {
      notify((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function addPending(use: SkillUseKey[]) {
    if (!pending) return;
    const p = pending;
    const ok = await act(
      () => api(`/api/skills/upload?use=${use.join(",")}`, { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent(p.file.name) }, body: p.file }),
      "Skill added. Tick it when you prepare a video.",
    );
    if (ok) setPending(null);
  }

  function pickFile(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    if (!/\.(md|zip|skill)$/i.test(f.name)) return notify("Add a SKILL.md file, or a .zip or .skill file with a skill folder inside.");
    setPending({ kind: "file", file: f });
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    pickFile(e.dataTransfer.files);
  }

  async function toggleDefault(k: SkillOption) {
    if (!view) return;
    const next = view.skills.map((x) => (x.id === k.id ? { ...x, on: !k.on } : x));
    setView({ ...view, skills: next });
    await act(
      () => api(`/api/skills/${encodeURIComponent(k.id)}/default`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on: !k.on }) }),
      k.on ? `${k.title} is no longer chosen for every video.` : `${k.title} is now chosen for every new video.`,
    );
  }

  if (error) {
    return (
      <main className="settings">
        <h1>Skills</h1>
        <p className="lede">{error}</p>
      </main>
    );
  }
  if (!view) return <main className="settings"><p className="lede">Loading…</p></main>;

  const added = view.skills.filter((k) => k.source === "added");
  const claude = view.skills.filter((k) => k.source === "claude");
  const builtIn = view.skills.filter((k) => k.source === "built-in");

  const row = (k: SkillOption) => (
    <li key={k.id}>
      <span>
        <span className="t">{k.title}</span>
        <span className="d" style={{ display: "block" }} dir="auto">
          {k.description}
        </span>
        <span className="uses">
          {k.always ? (
            <span className="chip">Always used</span>
          ) : (
            k.use.map((u) => (
              <span className="chip" key={u}>
                {USE_LABEL[u]}
              </span>
            ))
          )}
          {k.source === "added" && (
            <button type="button" className="linkish" onClick={() => setEditingUse(k)}>
              Change
            </button>
          )}
        </span>
      </span>
      <span className="skill-actions">
        {!k.always && (
          <label className="switch-label">
            <span>Every video</span>
            <button type="button" role="switch" className="switch" aria-checked={k.on} aria-label={`Use ${k.title} in every new video`} disabled={busy} onClick={() => void toggleDefault(k)} />
          </label>
        )}
        {k.source === "added" && (
          <button type="button" className="btn quiet small" aria-label={`Remove ${k.title}`} onClick={() => setRemoving(k)}>
            <Trash2 />
          </button>
        )}
      </span>
    </li>
  );

  return (
    <main className="settings">
      <h1>Skills</h1>
      <p className="lede">Skills are the know-how your agent follows while it directs: a style of writing, a way of animating, your brand's rules. Add your own here, then choose which ones each video uses when you prepare it.</p>
      {view.setup && (view.setup.installed.length > 0 || view.setup.updated.length > 0 || view.setup.problems.length > 0) && (
        <div className="notice setup-notice">
          {view.setup.installed.length > 0 && <p>SYRA Creative Flow installed {view.setup.installed.length} skill{view.setup.installed.length === 1 ? "" : "s"} into your agent's skills folder: {view.setup.installed.join(", ")}.</p>}
          {view.setup.updated.length > 0 && <p>Updated to the newest version: {view.setup.updated.join(", ")}.</p>}
          {view.setup.problems.map((p) => (
            <p key={p} className="bad">{p}</p>
          ))}
        </div>
      )}
      {!live && <div className="notice">This is the prototype (simulation): skills can't be added here.</div>}

      <section>
        <div>
          <h2>Add a skill</h2>
          <p className="sub">For a skill that isn't in your agent's skills folder. New skills start unticked: you tick them on the start screen when a video needs them.</p>
        </div>
        <div className="add-ways">
          <button type="button" className={`dropzone big${over ? " over" : ""}`} onClick={() => fileInput.current?.click()} onDragOver={(e) => (e.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={onDrop}>
            <FilePlus2 size={20} />
            <span>
              <b>Upload a skill</b>
              <span className="d">A SKILL.md file, or a .zip or .skill package. Drop it here or click.</span>
            </span>
          </button>
          <input ref={fileInput} type="file" accept=".md,.zip,.skill" hidden onChange={(e) => (pickFile(e.target.files), (e.target.value = ""))} />
          <button type="button" className="dropzone big" onClick={() => (live ? setWriting(true) : notify("This is the prototype: skills can be written in the live app."))}>
            <PenLine size={20} />
            <span>
              <b>Write a skill</b>
              <span className="d">Give it a name, say when to use it, and write the instructions.</span>
            </span>
          </button>
        </div>
      </section>

      <section>
        <div>
          <h2>Your agent's skills</h2>
          <p className="sub">
            Every skill in your agent's skills folder on this PC (<span dir="ltr">{view.claudeSkillsDir}</span>), read as it is: a skill you install there shows here by itself. Tick the ones a video needs on the start screen.
          </p>
        </div>
        <div>{claude.length ? <ul className="skills">{claude.map(row)}</ul> : <p className="help">No agent skills found on this PC yet.</p>}</div>
      </section>

      <section>
        <div>
          <h2>Added in the app</h2>
          <p className="sub">Skills you uploaded or wrote here. "Every video" ticks one for every new video; you can still untick it for one video.</p>
        </div>
        <div>{added.length ? <ul className="skills">{added.map(row)}</ul> : <p className="help">None yet. Add one above.</p>}</div>
      </section>

      <section>
        <div>
          <h2>Built in</h2>
          <p className="sub">The skills that come with SYRA Creative Flow. They're always used, so the start screen doesn't list them; switch one off here to leave it out.</p>
        </div>
        <div>
          <ul className="skills">{builtIn.map(row)}</ul>
          {view.problems.map((p) => (
            <p key={p.folder} className="help" style={{ color: "var(--fail)" }}>
              {p.folder}: {p.problem}
            </p>
          ))}
        </div>
      </section>

      {pending && (
        <UseDialog
          title={`When should the agent use ${pending.file.name}?`}
          initial={["whole"]}
          action="Add skill"
          busy={busy}
          onClose={() => setPending(null)}
          onDone={(use) => void addPending(use)}
        />
      )}
      {editingUse && (
        <UseDialog
          title={`When should the agent use ${editingUse.title}?`}
          initial={editingUse.use}
          action="Save"
          busy={busy}
          onClose={() => setEditingUse(null)}
          onDone={(use) =>
            void act(() => api(`/api/skills/${encodeURIComponent(editingUse.id)}/use`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ use }) }), "Saved.").then((ok) => ok && setEditingUse(null))
          }
        />
      )}
      {removing && (
        <Dialog title={`Remove ${removing.title}?`} onClose={() => setRemoving(null)}>
          <p>Videos you prepare from now on can't use it. Videos already made keep what they used. You can add it again any time.</p>
          <div className="row-actions">
            <button type="button" className="btn quiet" onClick={() => setRemoving(null)}>
              Keep it
            </button>
            <button type="button" className="btn primary" disabled={busy} onClick={() => void act(() => api(`/api/skills/${encodeURIComponent(removing.id)}`, { method: "DELETE" }), `Removed ${removing.title}.`).then(() => setRemoving(null))}>
              Remove
            </button>
          </div>
        </Dialog>
      )}
      {writing && <WriteDialog busy={busy} onClose={() => setWriting(false)} onDone={(b) => void act(() => api("/api/skills", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from: "write", ...b }) }), `Added ${b.title}. Choose it when you prepare a video.`).then((ok) => ok && setWriting(false))} />}
      {toast}
    </main>
  );
}

function UsePicker({ value, onChange }: { value: SkillUseKey[]; onChange: (v: SkillUseKey[]) => void }) {
  const toggle = (k: SkillUseKey) => {
    if (k === "whole") return onChange(["whole"]);
    const rest = value.filter((x) => x !== "whole");
    const next = rest.includes(k) ? rest.filter((x) => x !== k) : [...rest, k];
    onChange(next.length ? next : ["whole"]);
  };
  return (
    <div className="use-picker" role="group" aria-label="When the agent uses it">
      {USE_KEYS.map((k) => (
        <label key={k} className={value.includes(k) ? "on" : ""}>
          <input type="checkbox" checked={value.includes(k)} onChange={() => toggle(k)} />
          <span>
            <span className="t">{USE_LABEL[k]}</span>
            <span className="d">{k === "whole" ? "The agent reads it at the start and follows it throughout" : k === "story" ? "Reading the script and planning the video" : k === "look" ? "Choosing the look and the voice, recording" : k === "scenes" ? "Planning and building every scene" : "The final check before you watch"}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

function UseDialog({ title, initial, action, busy, onClose, onDone }: { title: string; initial: SkillUseKey[]; action: string; busy: boolean; onClose: () => void; onDone: (use: SkillUseKey[]) => void }) {
  const [use, setUse] = useState<SkillUseKey[]>(initial.length ? initial : ["whole"]);
  return (
    <Dialog title={title} onClose={onClose}>
      <p>The agent gets it at these steps.</p>
      <UsePicker value={use} onChange={setUse} />
      <div className="row-actions" style={{ marginTop: 18 }}>
        <button type="button" className="btn quiet" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn primary" disabled={busy} onClick={() => onDone(use)}>
          {action}
        </button>
      </div>
    </Dialog>
  );
}

function WriteDialog({ busy, onClose, onDone }: { busy: boolean; onClose: () => void; onDone: (b: { title: string; description: string; instructions: string; use: SkillUseKey[] }) => void }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [use, setUse] = useState<SkillUseKey[]>(["whole"]);
  const ready = title.trim().length >= 2 && description.trim().length >= 10 && instructions.trim().length >= 20;
  return (
    <Dialog title="Write a skill" onClose={onClose}>
      <div className="write-skill">
        <div className="field">
          <label htmlFor="sk-title">Name</label>
          <input id="sk-title" dir="auto" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Our brand's tone" autoFocus />
        </div>
        <div className="field">
          <label htmlFor="sk-desc">When should the agent use it?</label>
          <input id="sk-desc" dir="auto" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="For every script we make for our clinic's page" />
        </div>
        <div className="field">
          <label htmlFor="sk-body">Instructions</label>
          <textarea id="sk-body" className="note-field" dir="auto" rows={8} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder={"Write what the agent should do, as you'd tell a new team member.\nFor example: speak like a friendly Egyptian doctor, keep sentences short, end with our slogan."} />
        </div>
        <div className="field">
          <label>The agent uses it for</label>
          <UsePicker value={use} onChange={setUse} />
        </div>
      </div>
      <div className="row-actions" style={{ marginTop: 6 }}>
        <button type="button" className="btn quiet" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn primary" disabled={busy || !ready} onClick={() => onDone({ title, description, instructions, use })}>
          Add skill
        </button>
      </div>
    </Dialog>
  );
}
