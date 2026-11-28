// The three choices a course needs (docs/03-bulk-production.md §1): a style, a voice, a theme of two colours, plus an
// optional direction. Used once for every course of a batch, or once per course.

import { useEffect, useState } from "react";
import { Check, ChevronDown, Plus, Trash2, Wand2, X } from "lucide-react";
import { normalizeHex, themeHints, type CoursePicks, type SavedTheme, type SavedVoice } from "@syra-flow/shared";
import type { LookOption } from "../data/source.ts";
import { Dialog } from "./bits.tsx";
import { LookPicker } from "./LookPicker.tsx";

export type PicksDraft = Omit<CoursePicks, "lookId" | "voiceId"> & { lookId: string; voiceId: string };

export const EMPTY_PICKS: PicksDraft = { lookId: "", voiceId: "", theme: { primary: "#F0468E", secondary: "#5CC8C2" } };

/** What still stops these picks from being used, in plain words; empty when they are complete. */
export function picksProblems(p: PicksDraft): string[] {
  const out: string[] = [];
  if (!p.lookId) out.push("choose a style");
  if (!p.voiceId) out.push("choose a voice");
  if (!normalizeHex(p.theme.primary) || !normalizeHex(p.theme.secondary)) out.push("fix the theme's colour codes");
  return out;
}

export function PicksEditor({
  value,
  onChange,
  looks,
  voices,
  themes,
  studioOpen,
  onAddVoice,
  onRemoveVoice,
  onSaveTheme,
  onRemoveTheme,
}: {
  value: PicksDraft;
  onChange: (next: PicksDraft) => void;
  looks: LookOption[];
  voices: SavedVoice[];
  themes: SavedTheme[];
  studioOpen: boolean;
  onAddVoice: (v: { name: string; fish: string; note?: string }) => Promise<SavedVoice>;
  onRemoveVoice: (id: string) => Promise<void>;
  onSaveTheme: (t: SavedTheme) => Promise<void>;
  onRemoveTheme: (name: string) => Promise<void>;
}) {
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState<"voice" | null>(null);
  const [addingVoice, setAddingVoice] = useState(false);
  const [savingTheme, setSavingTheme] = useState(false);
  const look = looks.find((l) => l.id === value.lookId);
  const voice = voices.find((v) => v.id === value.voiceId);
  const hints = themeHints(value.theme);
  const set = (patch: Partial<PicksDraft>) => onChange({ ...value, ...patch });
  const setColour = (key: "primary" | "secondary", c: string) => set({ theme: { primary: value.theme.primary, secondary: value.theme.secondary, [key]: c } });

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !(e.target as HTMLElement).closest(".choice") && setOpen(null);
    addEventListener("mousedown", close);
    return () => removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div className="picks">
      <div className="choices three">
        <div className="choice">
          <button type="button" aria-haspopup="dialog" onClick={() => setPicking(true)} disabled={!looks.length}>
            <span className="k">Style</span>
            <span className="v">
              {look ? look.name : looks.length ? "Choose a style" : studioOpen ? "Loading styles…" : "Open SYRA Studio to see the styles"} <ChevronDown />
            </span>
          </button>
        </div>

        <div className="choice">
          <button type="button" aria-haspopup="listbox" aria-expanded={open === "voice"} onClick={() => setOpen(open === "voice" ? null : "voice")}>
            <span className="k">Voice</span>
            <span className="v">
              {voice ? voice.name : voices.length ? "Choose a voice" : "Add a voice first"} <ChevronDown />
            </span>
          </button>
          {open === "voice" && (
            <div className="popover" role="listbox" aria-label="Voice">
              {voices.map((v) => (
                <div className="voice-row" key={v.id}>
                  <button type="button" role="option" aria-checked={value.voiceId === v.id} onClick={() => (set({ voiceId: v.id, voiceName: v.name }), setOpen(null))}>
                    <span>
                      <span className="t">{v.name}</span>
                      <span className="d" style={{ display: "block" }} dir="auto">
                        {v.note || "Fish Audio voice"}
                      </span>
                    </span>
                  </button>
                  <button type="button" className="icon-btn" aria-label={`Remove ${v.name} from the list`} onClick={() => void onRemoveVoice(v.id).then(() => value.voiceId === v.id && set({ voiceId: "" }))}>
                    <Trash2 />
                  </button>
                </div>
              ))}
              <button type="button" onClick={() => (setAddingVoice(true), setOpen(null))}>
                <Plus /> <span className="t">Add a voice</span>
              </button>
            </div>
          )}
        </div>

        <div className="choice theme-choice">
          <div className="theme-box">
            <span className="k">Theme</span>
            <div className="swatches">
              <ColourField label="Primary" value={value.theme.primary} onChange={(c) => setColour("primary", c)} />
              <ColourField label="Secondary" value={value.theme.secondary} onChange={(c) => setColour("secondary", c)} />
            </div>
          </div>
        </div>
      </div>

      <div className="theme-extra">
        {themes.length > 0 && (
          <div className="saved-themes" role="group" aria-label="Saved themes">
            {themes.map((t) => (
              <span className={`theme-chip${value.theme.name === t.name ? " on" : ""}`} key={t.name}>
                <button type="button" onClick={() => set({ theme: { primary: t.primary, secondary: t.secondary, name: t.name } })}>
                  <i style={{ background: t.primary }} />
                  <i style={{ background: t.secondary }} />
                  {t.name}
                </button>
                <button type="button" className="x" aria-label={`Delete the theme ${t.name}`} onClick={() => void onRemoveTheme(t.name)}>
                  <X />
                </button>
              </span>
            ))}
          </div>
        )}
        <button type="button" className="btn quiet small" onClick={() => setSavingTheme(true)} disabled={!normalizeHex(value.theme.primary) || !normalizeHex(value.theme.secondary)}>
          Save these colours as a theme
        </button>
      </div>
      <ThemePreview primary={value.theme.primary} secondary={value.theme.secondary} lookName={look?.name} thumbnailUrl={look?.thumbnailUrl} />
      {hints.length > 0 && (
        <ul className="theme-hints">
          {hints.map((h) => (
            <li key={h.text}>{h.text}</li>
          ))}
        </ul>
      )}

      <div className="direction-field">
        <label>
          <Wand2 aria-hidden /> Direction for every lesson <span className="opt-tag">optional</span>
        </label>
        <textarea
          dir="auto"
          rows={2}
          maxLength={4000}
          value={value.directionPrompt ?? ""}
          onChange={(e) => set({ directionPrompt: e.target.value })}
          placeholder={"Mood, pace, audience. مثلاً: هادي وواضح، لجمهور موظفين جداد"}
        />
      </div>

      {picking && <LookPicker looks={looks} value={value.lookId} onChoose={(id) => set({ lookId: id, lookName: looks.find((l) => l.id === id)?.name })} onClose={() => setPicking(false)} />}
      {addingVoice && (
        <AddVoiceDialog
          onClose={() => setAddingVoice(false)}
          onAdd={async (v) => {
            const saved = await onAddVoice(v);
            set({ voiceId: saved.id, voiceName: saved.name });
            setAddingVoice(false);
          }}
        />
      )}
      {savingTheme && (
        <SaveThemeDialog
          onClose={() => setSavingTheme(false)}
          onSave={async (name) => {
            await onSaveTheme({ name, primary: normalizeHex(value.theme.primary)!, secondary: normalizeHex(value.theme.secondary)! });
            set({ theme: { ...value.theme, name } });
            setSavingTheme(false);
          }}
        />
      )}
    </div>
  );
}

function ColourField({ label, value, onChange }: { label: string; value: string; onChange: (c: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const hex = normalizeHex(text);
  return (
    <label className="colour-field">
      <input type="color" aria-label={`${label} colour`} value={normalizeHex(value) ?? "#000000"} onChange={(e) => onChange(e.target.value.toUpperCase())} />
      <span>
        <span className="k">{label}</span>
        <input
          className={hex ? "" : "bad"}
          value={text}
          spellCheck={false}
          maxLength={7}
          aria-label={`${label} colour code`}
          onChange={(e) => {
            setText(e.target.value);
            const h = normalizeHex(e.target.value);
            if (h) onChange(h);
          }}
          onBlur={() => !hex && setText(value)}
        />
      </span>
    </label>
  );
}

/** How the two colours sit together: a title in the primary, support shapes in the secondary, on dark and light. */
function ThemePreview({ primary, secondary, lookName, thumbnailUrl }: { primary: string; secondary: string; lookName?: string; thumbnailUrl?: string }) {
  const p = normalizeHex(primary) ?? "#888888";
  const s = normalizeHex(secondary) ?? "#888888";
  return (
    <div className="theme-preview" aria-hidden>
      {thumbnailUrl && (
        <figure className="tp-look">
          <img src={thumbnailUrl} alt="" />
          <figcaption>{lookName}</figcaption>
        </figure>
      )}
      {(["dark", "light"] as const).map((g) => (
        <div key={g} className={`tp-frame ${g}`}>
          <span className="tp-kicker" style={{ color: p }}>
            Lesson 3 of 12
          </span>
          <span className="tp-title" style={{ color: g === "dark" ? "#fff" : "#141019" }}>
            Speak so the <span style={{ color: p }}>back row</span> hears you
          </span>
          <span className="tp-bars">
            <i style={{ background: s, height: "40%" }} />
            <i style={{ background: s, height: "70%", opacity: 0.75 }} />
            <i style={{ background: p, height: "100%" }} />
          </span>
          <span className="tp-dot" style={{ background: s }} />
        </div>
      ))}
    </div>
  );
}

function AddVoiceDialog({ onAdd, onClose }: { onAdd: (v: { name: string; fish: string; note?: string }) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState("");
  const [fish, setFish] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title="Add a voice" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          onAdd({ name: name.trim(), fish: fish.trim(), note: note.trim() || undefined }).catch((x: Error) => (setError(x.message), setBusy(false)));
        }}
      >
        <label>
          <span>Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Fatima · warm teacher" required maxLength={60} dir="auto" />
        </label>
        <label>
          <span>Fish Audio voice link or id</span>
          <input value={fish} onChange={(e) => setFish(e.target.value)} placeholder="https://fish.audio/m/…" required spellCheck={false} />
        </label>
        <label>
          <span>
            How it should sound <span className="opt-tag">optional</span>
          </span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Calm, clear, a teacher's pace" maxLength={200} dir="auto" />
        </label>
        <p className="hint">Find voices on fish.audio and copy the page's link. Every lesson of a course uses the same voice.</p>
        {error && <p className="form-error">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy || !name.trim() || !fish.trim()}>
            <Check /> Add voice
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function SaveThemeDialog({ onSave, onClose }: { onSave: (name: string) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  return (
    <Dialog title="Save as a theme" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(name.trim()).catch((x: Error) => setError(x.message));
        }}
      >
        <label>
          <span>Theme name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Soft Skills" required maxLength={60} dir="auto" autoFocus />
        </label>
        <p className="hint">Saved themes come back in one click, so every course of a category gets the same colours.</p>
        {error && <p className="form-error">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={!name.trim()}>
            <Check /> Save theme
          </button>
        </div>
      </form>
    </Dialog>
  );
}
