// A course's choices: the same as a single production on the start screen (look, voice, format, skills, direction),
// plus the course theme of two colours (docs/03-bulk-production.md §1). Used once for every course of a batch, or
// once per course.

import { useEffect, useState } from "react";
import { Check, ChevronDown, FolderDown, FolderOpen, Headphones, Wand2, X } from "lucide-react";
import { normalizeHex, themeHints, type CoursePicks, type SavedTheme } from "@syra-flow/shared";
import type { LookOption, SkillOption, VoiceOption } from "../data/source.ts";
import { Dialog } from "./bits.tsx";
import { LookPicker } from "./LookPicker.tsx";
import { RealScenesField } from "./RealScenesField.tsx";

export type PicksDraft = CoursePicks;

export const EMPTY_PICKS: PicksDraft = { lookId: "auto", voice: "auto", aspect: "16:9", theme: { primary: "#F0468E", secondary: "#5CC8C2" }, listenFirst: true };

/** What still stops these picks from being used, in plain words; empty when they are complete. */
export function picksProblems(p: PicksDraft): string[] {
  return !normalizeHex(p.theme.primary) || !normalizeHex(p.theme.secondary) ? ["fix the theme's colour codes"] : [];
}

const ASPECTS: CoursePicks["aspect"][] = ["16:9", "9:16", "1:1"];

export function PicksEditor({
  value,
  onChange,
  looks,
  voices,
  skills,
  themes,
  onSaveTheme,
  onRemoveTheme,
  onPickFolder,
  allowOwnVoice,
  ownVoiceOnly,
}: {
  value: PicksDraft;
  onChange: (next: PicksDraft) => void;
  looks: LookOption[];
  /** The start screen's voice choices (Fish Audio, Google AI Studio). */
  voices: VoiceOption[];
  skills: SkillOption[];
  themes: SavedTheme[];
  onSaveTheme: (t: SavedTheme) => Promise<void>;
  onRemoveTheme: (name: string) => Promise<void>;
  /** The desktop app's folder picker (absent in a browser: the path is pasted). */
  onPickFolder?: () => Promise<string | undefined>;
  /** Courses can use the team's own voice-overs from a folder instead of making voices. */
  allowOwnVoice?: boolean;
  /** A voice-over course: the voice is the team's own recordings; nothing to choose or listen to. */
  ownVoiceOnly?: boolean;
}) {
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState<"voice" | "skills" | null>(null);
  const [savingTheme, setSavingTheme] = useState(false);
  const look = looks.find((l) => l.id === value.lookId);
  const hints = themeHints(value.theme);
  const set = (patch: Partial<PicksDraft>) => onChange({ ...value, ...patch });
  const setColour = (key: "primary" | "secondary", c: string) => set({ theme: { primary: value.theme.primary, secondary: value.theme.secondary, [key]: c } });

  // As on the start screen: the team's own skills can be ticked; the built-in ones always come as set in Skills.
  const pickable = skills.filter((k) => !k.always && k.source !== "built-in");
  const chosen = value.skills ?? pickable.filter((k) => k.on).map((k) => k.id);
  const toggleSkill = (id: string) => set({ skills: chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id] });
  const chosenSkills = pickable.filter((k) => chosen.includes(k.id));
  const voiceChoices = [
    { id: "auto", name: "Director chooses", description: "A voice that suits the course" },
    ...voices,
    ...(allowOwnVoice ? [{ id: "own", name: "Upload our own voice-overs", description: "One file per lesson from a folder on this PC: nothing is recorded" }] : []),
  ];
  const voiceName = voiceChoices.find((v) => v.id === value.voice)?.name ?? "Director chooses";

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !(e.target as HTMLElement).closest(".choice") && setOpen(null);
    addEventListener("mousedown", close);
    return () => removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div className="picks">
      <div className="choices">
        <div className="choice">
          <button type="button" aria-haspopup="dialog" onClick={() => setPicking(true)}>
            <span className="k">Look</span>
            <span className="v">
              {value.lookId === "auto" ? "Director chooses" : (look?.name ?? value.lookName ?? value.lookId)} <ChevronDown />
            </span>
          </button>
        </div>

        {ownVoiceOnly ? (
          <div className="choice">
            <div className="fixed-choice">
              <span className="k">Voice</span>
              <span className="v">Your voice-overs</span>
            </div>
          </div>
        ) : (
        <div className="choice">
          <button type="button" aria-haspopup="listbox" aria-expanded={open === "voice"} onClick={() => setOpen(open === "voice" ? null : "voice")}>
            <span className="k">Voice</span>
            <span className="v">
              {voiceName} <ChevronDown />
            </span>
          </button>
          {open === "voice" && (
            <div className="popover" role="listbox" aria-label="Voice">
              {voiceChoices.map((v) => (
                <button key={v.id} type="button" role="option" aria-checked={value.voice === v.id} onClick={() => (set({ voice: v.id as PicksDraft["voice"], ...(v.id === "own" ? { listenFirst: false } : {}) }), setOpen(null))}>
                  <span>
                    <span className="t">{v.name}</span>
                    <span className="d" style={{ display: "block" }}>
                      {v.description}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        )}

        <div className="choice">
          <div className="segmented" role="radiogroup" aria-label="Format">
            {ASPECTS.map((a) => (
              <button key={a} type="button" role="radio" aria-checked={value.aspect === a} onClick={() => set({ aspect: a })}>
                <span className="shape" aria-hidden style={{ width: a === "9:16" ? 10 : a === "1:1" ? 14 : 20, height: a === "9:16" ? 17 : a === "1:1" ? 14 : 12 }} />
                {a}
              </button>
            ))}
          </div>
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

      {pickable.length > 0 && (
        <div className="choice skill-pick">
          <button type="button" aria-haspopup="true" aria-expanded={open === "skills"} onClick={() => setOpen(open === "skills" ? null : "skills")}>
            <span className="k">Skills</span>
            <span className="chips">
              {chosenSkills.length ? chosenSkills.map((k) => <span className="chip" key={k.id}>{k.title}</span>) : <span className="none">None: tick a skill for these courses</span>}
            </span>
            <ChevronDown />
          </button>
          {open === "skills" && (
            <div className="popover" role="group" aria-label="Skills">
              {(["claude", "added"] as const).map((src) => {
                const list = pickable.filter((k) => k.source === src);
                if (!list.length) return null;
                return (
                  <div key={src}>
                    <h3>{src === "claude" ? "Your agent's skills" : "Added in the app"}</h3>
                    {list.map((k) => (
                      <button key={k.id} type="button" role="checkbox" aria-checked={chosen.includes(k.id)} onClick={() => toggleSkill(k.id)}>
                        <span className="box" aria-hidden>
                          {chosen.includes(k.id) && <Check />}
                        </span>
                        <span>
                          <span className="t">{k.title}</span>
                          <span className="d" style={{ display: "block" }} dir="auto">
                            {k.description}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                );
              })}
              <div className="foot">
                <a href="#/skills">Add or manage skills</a>
                <button type="button" className="btn small" style={{ width: "auto", display: "inline-flex" }} onClick={() => setOpen(null)}>
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      )}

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
          placeholder={"Tell the Director the feel you want: mood, pace, audience, music, references.\nمثلاً: إحساس دافي وهادي، لجمهور موظفين جداد"}
        />
      </div>

      <RealScenesField value={value.realScenes} onChange={(r) => set({ realScenes: r })} what="this course (all its lessons)" />

      <SaveFolderField value={value.saveFolder} onChange={(f) => set({ saveFolder: f })} onPick={onPickFolder} what="voices and videos" />

      {!ownVoiceOnly && (
      <label className="listen-first">
        <input type="checkbox" checked={value.listenFirst !== false} onChange={(e) => set({ listenFirst: e.target.checked })} />
        <span>
          <span className="t">
            <Headphones aria-hidden /> Let me listen to each lesson's voice first
          </span>
          <span className="d">Nothing of a lesson goes into SYRA Studio until you say its voice sounds good.</span>
        </span>
      </label>
      )}

      {picking && <LookPicker looks={looks} value={value.lookId} onChoose={(id) => set({ lookId: id, lookName: id === "auto" ? undefined : looks.find((l) => l.id === id)?.name })} onClose={() => setPicking(false)} />}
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

export function SaveFolderField({ value, onChange, onPick, what }: { value?: string; onChange: (v: string | undefined) => void; onPick?: () => Promise<string | undefined>; what: string }) {
  return (
    <div className="save-folder">
      <label>
        <FolderDown aria-hidden /> Save {what} to <span className="opt-tag">optional</span>
      </label>
      <span className="sf-row">
        <input dir="ltr" value={value ?? ""} placeholder="A folder on this PC, e.g. D:\Courses\Output" onChange={(e) => onChange(e.target.value.trim() ? e.target.value : undefined)} spellCheck={false} aria-label={`Folder to save ${what} to`} />
        {onPick && (
          <button type="button" className="btn small" onClick={() => void onPick().then((f) => f && onChange(f))}>
            <FolderOpen /> Choose folder
          </button>
        )}
      </span>
      <span className="hint">Saved there by themselves as soon as each one is made: nobody needs to click Save, even overnight.</span>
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
