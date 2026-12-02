import { useEffect, useRef, useState, type DragEvent } from "react";
import { Check, ChevronDown, ImagePlus, Mic, Upload, Wand2, X } from "lucide-react";
import type { ApprovalMode, Aspect, RealScenes } from "@syra-flow/shared";
import { formatDuration } from "@syra-flow/shared";
import { StatusPill, useToast } from "../components/bits.tsx";
import { LookPicker } from "../components/LookPicker.tsx";
import { SaveFolderField } from "../components/PicksEditor.tsx";
import { RealScenesField } from "../components/RealScenesField.tsx";
import { bulk } from "../data/bulk.ts";
import { go, timeAgo, useMeta, useProductions, useSource } from "../data/hooks.ts";

/** Calm Egyptian Arabic narration with pauses runs at roughly 1.6 words a second. */
function spokenSeconds(text: string): number {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  return words / 1.6;
}

type Ref = { name: string; url: string; file: File };

/** The person's own voice-over, chosen on this screen: it is uploaded with the production and becomes the narration. */
type Recording = { name: string; url: string; file: File };
const RECORDING = /\.(wav|mp3|m4a)$/i;
const MB = (n: number) => `${(n / 1_000_000).toFixed(n < 10_000_000 ? 1 : 0)} MB`;

export function StartScreen() {
  const source = useSource();
  const { status, options } = useMeta();
  const recent = useProductions();
  const [script, setScript] = useState("");
  const [aspect, setAspect] = useState<Aspect>("16:9");
  const [look, setLook] = useState<string>("auto");
  const [voice, setVoice] = useState<string>("auto");
  const [approvals, setApprovals] = useState<ApprovalMode>("guided");
  const [direction, setDirection] = useState("");
  const [refs, setRefs] = useState<Ref[]>([]);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [saveFolder, setSaveFolder] = useState<string | undefined>();
  const [realScenes, setRealScenes] = useState<RealScenes | undefined>();
  /** The desktop app has a native folder picker; in a browser the path is pasted. */
  const [canPick, setCanPick] = useState(false);
  const [open, setOpen] = useState<"voice" | "approvals" | "skills" | null>(null);
  const [pickingLook, setPickingLook] = useState(false);
  /** The skills ticked for this video; null until the person changes them (then the "every video" ones count). */
  const [picked, setPicked] = useState<string[] | null>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, notify] = useToast();
  const scriptFile = useRef<HTMLInputElement>(null);
  const refFile = useRef<HTMLInputElement>(null);
  const voiceFile = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (source.kind === "live") void bulk.options().then((o) => setCanPick(o.canPickFolders)).catch(() => {});
  }, [source.kind]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest(".choice")) setOpen(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    addEventListener("mousedown", close);
    addEventListener("keydown", esc);
    return () => {
      removeEventListener("mousedown", close);
      removeEventListener("keydown", esc);
    };
  }, [open]);

  // Only the person's own skills (their Claude skills, or ones added in the app) are offered; the built-in ones always
  // come along as set in the Skills screen.
  const pickable = options.skills.filter((k) => !k.always && k.source !== "built-in");
  const builtIns = options.skills.filter((k) => k.source === "built-in" && k.on).map((k) => k.id);
  const defaults = pickable.filter((k) => k.on).map((k) => k.id);
  const chosen = picked ?? defaults;
  const toggleSkill = (id: string) =>
    setPicked((prev) => {
      const cur = prev ?? defaults;
      return cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    });
  const chosenSkills = pickable.filter((k) => chosen.includes(k.id));

  const seconds = spokenSeconds(script);
  const words = script.trim() ? script.trim().split(/\s+/).length : 0;
  const lookName = look === "auto" ? "Director chooses" : options.looks.find((l) => l.id === look)?.name;
  const voiceName = voice === "auto" ? "Director chooses" : voice === "own" ? "My own recording" : options.voices.find((v) => v.id === voice)?.name;

  async function readScript(file: File) {
    if (!/\.(txt|md)$/i.test(file.name) || file.size > 200_000) {
      notify("Scripts can be .txt or .md files up to 200 KB.");
      return;
    }
    setScript(await file.text());
  }

  function addRefs(files: FileList | null) {
    if (!files) return;
    const ok = [...files].filter((f) => /^image\//.test(f.type)).slice(0, 8 - refs.length);
    if (ok.length < files.length) notify("References can be images, up to 8.");
    setRefs((r) => [...r, ...ok.map((f) => ({ name: f.name, url: URL.createObjectURL(f), file: f }))]);
  }

  function chooseRecording(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    if (!RECORDING.test(f.name) || f.size > 500_000_000) {
      notify("Your voice-over can be a WAV, MP3 or M4A file, up to 500 MB.");
      return;
    }
    if (recording) URL.revokeObjectURL(recording.url);
    setRecording({ name: f.name, url: URL.createObjectURL(f), file: f });
    setVoice("own");
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    addRefs(e.dataTransfer.files);
  }

  async function start() {
    if (!script.trim() || busy) return;
    setBusy(true);
    try {
      const referenceAssetIds = source.upload ? await Promise.all(refs.map((r) => source.upload!(r.file))) : [];
      const voiceUploadId = voice === "own" && recording && source.upload ? await source.upload(recording.file) : undefined;
      const id = await source.create({
        script: script.trim(),
        aspect,
        style: look === "auto" ? undefined : look,
        voice: voice === "auto" ? undefined : voice,
        directionPrompt: direction.trim() || undefined,
        referenceAssetIds,
        ...(voiceUploadId ? { voiceUploadId } : {}),
        ...(saveFolder?.trim() ? { saveFolder: saveFolder.trim() } : {}),
        ...(realScenes ? { realScenes } : {}),
        approvals,
        ...(options.skills.length ? { skills: [...builtIns, ...chosen] } : {}),
      });
      go(`/p/${encodeURIComponent(id)}`);
    } catch (e) {
      notify((e as Error).message || "The production didn't start. Try again.");
      setBusy(false);
    }
  }

  // A production can be prepared any time; Claude picks it up when the person hands it over.
  const ready = !status.offline;
  const notReady = status.offline ? "The Flow Server isn't running. Open SYRA Creative Flow from the Start menu (or run npm run dev in the product folder)." : null;

  return (
    <main className="start">
      <h1>Give your agent your script. It directs the whole video.</h1>
      <p className="lede">
        {source.kind === "live"
          ? "Paste the script in your agent and say “make this video with SYRA Creative Flow”, or prepare it here and hand it over in one sentence. The agent plans the look, voice and scenes and builds them in SYRA Studio, where you can watch and change anything. You follow it all here."
          : "It plans the look, voice and scenes, builds them in SYRA Studio where you can watch and change anything, and asks only when your answer matters."}
      </p>

      <div className="composer">
        <label htmlFor="script" className="sr-only">
          Script
        </label>
        <textarea
          id="script"
          dir="auto"
          value={script}
          onChange={(e) => setScript(e.target.value)}
          placeholder={"اكتب السكريبت هنا… أو الصقه\nWrite or paste your script here"}
        />
        <div className="composer-foot">
          <span className="count" aria-live="polite">
            {words ? `${words} words · about ${formatDuration(seconds)} spoken` : "Arabic, English or both"}
          </span>
          <input ref={scriptFile} type="file" accept=".txt,.md" hidden onChange={(e) => e.target.files?.[0] && void readScript(e.target.files[0])} />
          <button type="button" className="btn quiet small" onClick={() => scriptFile.current?.click()}>
            <Upload /> Upload script
          </button>
          {options.sampleScripts.map((s) => (
            <button key={s.label} type="button" className="btn quiet small" onClick={() => setScript(s.script)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="direction-field">
        <label htmlFor="direction">
          <Wand2 aria-hidden /> Direction for this video <span className="opt-tag">optional</span>
        </label>
        <textarea
          id="direction"
          dir="auto"
          rows={3}
          value={direction}
          maxLength={4000}
          onChange={(e) => setDirection(e.target.value)}
          placeholder={"Tell the Director the feel you want: mood, pace, audience, colours, music, references.\nمثلاً: إحساس دافي وهادي، لجمهور شباب مصري، ألوان البراند، من غير مزيكا، إيقاع سريع زي فيديوهات الشرح القصيرة"}
        />
        <span className="hint">The Director reads this before it plans, and follows it when it chooses the look, the voice and every scene.</span>
      </div>

      <div className="choices">
        <div className="choice">
          <button type="button" aria-haspopup="dialog" onClick={() => setPickingLook(true)}>
            <span className="k">Look</span>
            <span className="v">
              {lookName} <ChevronDown />
            </span>
          </button>
        </div>

        <div className="choice">
          <button type="button" aria-haspopup="listbox" aria-expanded={open === "voice"} onClick={() => setOpen(open === "voice" ? null : "voice")}>
            <span className="k">Voice</span>
            <span className="v">
              {voiceName} <ChevronDown />
            </span>
          </button>
          {open === "voice" && (
            <div className="popover" role="listbox" aria-label="Voice">
              {[{ id: "auto", name: "Director chooses", description: "A voice that suits the script" }, ...options.voices, { id: "own", name: "My own recording", description: "Upload your voice-over (WAV, MP3 or M4A): it becomes the narration" }].map((v) => (
                <button
                  key={v.id}
                  type="button"
                  role="option"
                  aria-checked={voice === v.id}
                  onClick={() => {
                    if (v.id === "own" && source.kind !== "live") notify("Using your own recording works with the live app.");
                    else {
                      setVoice(v.id);
                      // Choosing your own recording asks for the file at once (it can be changed below).
                      if (v.id === "own" && !recording) voiceFile.current?.click();
                    }
                    setOpen(null);
                  }}
                >
                  <span>
                    <span className="t">{v.name}</span>
                    <span className="d" style={{ display: "block" }}>{v.description}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="choice">
          <div className="segmented" role="radiogroup" aria-label="Format">
            {(["16:9", "9:16", "1:1"] as Aspect[]).map((a) => (
              <button key={a} type="button" role="radio" aria-checked={aspect === a} onClick={() => setAspect(a)}>
                <span className="shape" aria-hidden style={{ width: a === "9:16" ? 10 : a === "1:1" ? 14 : 20, height: a === "9:16" ? 17 : a === "1:1" ? 14 : 12 }} />
                {a}
              </button>
            ))}
          </div>
        </div>

        <div className="choice">
          <button type="button" aria-haspopup="listbox" aria-expanded={open === "approvals"} onClick={() => setOpen(open === "approvals" ? null : "approvals")}>
            <span className="k">Check with me</span>
            <span className="v">
              {approvals === "guided" ? "Key moments" : "Only if stuck"} <ChevronDown />
            </span>
          </button>
          {open === "approvals" && (
            <div className="popover" role="listbox" aria-label="When to check with me">
              <button type="button" role="option" aria-checked={approvals === "guided"} onClick={() => (setApprovals("guided"), setOpen(null))}>
                <span>
                  <span className="t">At the key moments</span>
                  <span className="d" style={{ display: "block" }}>Approve the look and voice, and preview before the final render</span>
                </span>
              </button>
              <button type="button" role="option" aria-checked={approvals === "autopilot"} onClick={() => (setApprovals("autopilot"), setOpen(null))}>
                <span>
                  <span className="t">Only if stuck</span>
                  <span className="d" style={{ display: "block" }}>The Director decides everything and still stops before rendering</span>
                </span>
              </button>
            </div>
          )}
        </div>
      </div>

      <input ref={voiceFile} type="file" accept=".wav,.mp3,.m4a,audio/wav,audio/mpeg,audio/mp4,audio/x-m4a" hidden onChange={(e) => (chooseRecording(e.target.files), (e.target.value = ""))} />
      {voice === "own" && (
        <div className="own-voice">
          <Mic aria-hidden />
          {recording ? (
            <>
              <span className="ov-name" dir="auto">
                <b>{recording.name}</b>
                <span>{MB(recording.file.size)} · your voice-over is the narration, as it is</span>
              </span>
              <audio src={recording.url} controls preload="metadata" aria-label="Listen to your voice-over" />
              <span className="ov-actions">
                <button type="button" className="btn quiet small" onClick={() => voiceFile.current?.click()}>
                  Change
                </button>
                <button
                  type="button"
                  className="btn quiet small"
                  aria-label="Remove the voice-over"
                  onClick={() => {
                    URL.revokeObjectURL(recording.url);
                    setRecording(null);
                  }}
                >
                  <X />
                </button>
              </span>
            </>
          ) : (
            <>
              <span className="ov-name">
                <b>Your voice-over</b>
                <span>WAV, MP3 or M4A. Or leave it for now: the agent asks you for it when it's time.</span>
              </span>
              <button type="button" className="btn small" onClick={() => voiceFile.current?.click()}>
                <Upload /> Choose the file
              </button>
            </>
          )}
        </div>
      )}

      {pickable.length > 0 && (
        <div className="choice skill-pick">
          <button type="button" aria-haspopup="true" aria-expanded={open === "skills"} onClick={() => setOpen(open === "skills" ? null : "skills")}>
            <span className="k">Skills</span>
            <span className="chips">
              {chosenSkills.length ? chosenSkills.map((k) => <span className="chip" key={k.id}>{k.title}</span>) : <span className="none">None: tick a skill for this video</span>}
            </span>
            <ChevronDown />
          </button>
          {open === "skills" && (
            <div className="popover" role="group" aria-label="Skills for this video">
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
                <span>
                  {picked && (
                    <button type="button" className="btn quiet small" style={{ width: "auto" }} onClick={() => setPicked(null)}>
                      Reset
                    </button>
                  )}
                  <button type="button" className="btn small" style={{ width: "auto", display: "inline-flex" }} onClick={() => setOpen(null)}>
                    Done
                  </button>
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      <RealScenesField value={realScenes} onChange={setRealScenes} />

      {source.kind === "live" && <SaveFolderField value={saveFolder} onChange={setSaveFolder} onPick={canPick ? async () => (await bulk.pickFolders())[0] : undefined} what="the narration and the video" />}

      <div className="extras">
        <div className="refs">
          {refs.map((r, i) => (
            <div className="ref" key={r.url}>
              <img src={r.url} alt={r.name} />
              <button type="button" aria-label={`Remove ${r.name}`} onClick={() => setRefs((x) => x.filter((_, j) => j !== i))}>
                <X />
              </button>
            </div>
          ))}
          {refs.length < 8 && (
            <button
              type="button"
              className={`dropzone${over ? " over" : ""}`}
              onClick={() => refFile.current?.click()}
              onDragOver={(e) => (e.preventDefault(), setOver(true))}
              onDragLeave={() => setOver(false)}
              onDrop={onDrop}
            >
              <ImagePlus size={18} /> Add reference images
            </button>
          )}
          <input ref={refFile} type="file" accept="image/*" multiple hidden onChange={(e) => addRefs(e.target.files)} />
        </div>
      </div>

      <div className="start-go">
        <button type="button" className="btn primary big" disabled={!script.trim() || busy || !ready} onClick={() => void start()}>
          {busy && recording && voice === "own" ? "Uploading your voice-over…" : source.kind === "live" ? "Prepare for your agent" : "Start production"}
        </button>
        {source.kind === "live" && (
          <a className="btn quiet" href="#/courses">
            Making a whole course? Start from a folder of scripts
          </a>
        )}
        <span className="hint">
          {notReady ??
            (!script.trim()
              ? "Add a script to start."
              : source.kind === "live"
                ? status.director === "ready"
                  ? "Then tell your agent to make it. You can pause, change or stop at any time."
                  : "No agent has connected yet: Settings has the one-time setup."
                : "You can pause, change or stop at any time.")}
        </span>
      </div>

      {recent.length > 0 && (
        <section className="recent" aria-labelledby="recent-h">
          <h2 id="recent-h">Recent productions</h2>
          <ul>
            {recent.map((r) => (
              <li key={r.id}>
                <a href={`#/p/${encodeURIComponent(r.id)}`}>
                  <span className="thumb" style={r.thumbnailUrl ? { backgroundImage: `url("${r.thumbnailUrl}")` } : undefined} />
                  <span dir="auto">
                    <span className="t" style={{ display: "block" }}>
                      {r.title}
                    </span>
                    <span className="m" dir="ltr" style={{ display: "inline-block" }}>
                      {timeAgo(r.updatedAt)}
                      {r.durationSec ? ` · ${formatDuration(r.durationSec)}` : ""}
                    </span>
                  </span>
                  <StatusPill status={r.status} />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="syslinks" aria-label="System status">
        {status.offline && (
          <span>
            <i className="bad" /> Flow Server not running
          </span>
        )}
        <span>
          <i className={status.studio === "connected" ? "ok" : "bad"} /> SYRA Studio {status.studio === "connected" ? `connected (${status.studioVersion})` : status.studio === "needs_update" ? "needs an update" : status.studio === "unknown" ? "checking…" : "not open"}
        </span>
        <span>
          <i className={status.director === "ready" ? "ok" : "bad"} /> {source.kind === "live" ? (status.director === "ready" ? "Agent connected" : "No agent connected yet") : "Director ready"}
        </span>
        <span>
          <i className="ok" /> Voice: {status.voiceProvider ?? "Director chooses"}
        </span>
        {source.kind === "simulation" && <span>Running on a simulated production. No files are created and nothing is sent anywhere.</span>}
      </div>
      {pickingLook && <LookPicker looks={options.looks} value={look} onChoose={setLook} onClose={() => setPickingLook(false)} />}
      {toast}
    </main>
  );
}
