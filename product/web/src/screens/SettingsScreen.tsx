import { useEffect, useState } from "react";
import { Copy } from "lucide-react";
import { useToast } from "../components/bits.tsx";
import { timeAgo, useMeta, useSource } from "../data/hooks.ts";

interface SettingsView {
  settings: { productionsFolder: string; approvals: "guided" | "autopilot"; voiceRoute: "fish" | "ai-studio" | "own"; disabledSkills: string[] };
  connectCommand: string;
  /** Codex and Antigravity: on this PC, and connected to this app now (owner, 2026-12-03). */
  agents?: { agent: "codex" | "antigravity"; installed: boolean; connected: boolean; files: string[] }[];
  directorSeenAt: string | null;
  skills: { id: string; title: string; description: string; category: string; version: string; on: boolean }[];
  skillProblems: { folder: string; problem: string }[];
  /** What the installed app set up in Claude Code at its last start (absent in development runs). */
  setup?: { at: string; claude?: { claude: "found" | "missing"; flow: string; googleFlow: string; problems: string[] } } | null;
}

/** In the prototype (simulation) Settings shows the same page with sample data and saves nothing. */
const SAMPLE: SettingsView = {
  settings: { productionsFolder: "C:\\SYRA\\Productions", approvals: "guided", voiceRoute: "fish", disabledSkills: [] },
  connectCommand: 'claude mcp add --scope user --transport http syra-creative-flow http://127.0.0.1:4310/mcp --header "Authorization: Bearer …"',
  directorSeenAt: null,
  skills: [],
  skillProblems: [],
};

/** What the app's start-up setup did for each of the agent's connections, in plain words. */
const CONNECT: Record<string, string> = { added: "connected", updated: "reconnected", ok: "connected", left: "connected (your own setup)", skipped: "not shipped", failed: "couldn't be connected" };

const AGENTS: Record<"codex" | "antigravity", { name: string; restart: string }> = {
  codex: { name: "Codex", restart: "Restart Codex (the app or the terminal) to use it." },
  antigravity: { name: "Antigravity", restart: "Restart Antigravity, or refresh its MCP servers, to use it." },
};

const HELPERS = [
  { name: "SYRA Studio", what: "Builds, previews and renders the video. Its own MCP server; open SYRA Studio first." },
  { name: "Fish Audio connector", what: "Narration voices, on your Fish Audio plan. Add it in your agent's connectors (MCP servers)." },
  { name: "Google Flow (google-flow MCP)", what: "Stills and clips when a scene needs them, on your Flow credits, in its own Chrome window." },
  { name: "Your agent's browser tools", what: "Anything that has no MCP, such as Google AI Studio's speech generator: your agent's built-in browser or a Chrome extension." },
];

export function SettingsScreen() {
  const source = useSource();
  const { status } = useMeta();
  const live = source.kind === "live";
  const [view, setView] = useState<SettingsView | null>(live ? null : SAMPLE);
  const [error, setError] = useState<string | null>(null);
  const [toast, notify] = useToast();

  useEffect(() => {
    if (!live) return;
    fetch("/api/settings")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("The Flow Server isn't running."))))
      .then(setView)
      .catch((e: Error) => setError(e.message));
  }, [live]);

  async function save(patch: Partial<SettingsView["settings"]>) {
    if (!view) return;
    setView({ ...view, settings: { ...view.settings, ...patch } });
    if (!live) return;
    const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
    notify(r.ok ? "Saved." : (((await r.json().catch(() => ({}))) as { error?: string }).error ?? "That wasn't saved."));
  }

  const [connecting, setConnecting] = useState<string | null>(null);
  async function connect(agent: "codex" | "antigravity") {
    if (!live) return notify("This is the prototype: nothing is connected.");
    setConnecting(agent);
    try {
      const r = await fetch(`/api/connect/${agent}`, { method: "POST" });
      const j = (await r.json().catch(() => ({}))) as { error?: string; result?: string };
      if (!r.ok) return notify(j.error ?? `${AGENTS[agent].name} wasn't connected.`);
      notify(`${AGENTS[agent].name} ${j.result === "ok" ? "was already connected" : "is connected"}. ${AGENTS[agent].restart}`);
      setView(await (await fetch("/api/settings")).json());
    } finally {
      setConnecting(null);
    }
  }

  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => notify("Copied."), () => notify("Couldn't copy: select the text and copy it."));

  if (error) {
    return (
      <main className="settings">
        <h1>Settings</h1>
        <p className="lede">{error} Start it with npm run dev in the product folder.</p>
      </main>
    );
  }
  if (!view) return <main className="settings"><p className="lede">Loading…</p></main>;
  const s = view.settings;

  return (
    <main className="settings">
      <h1>Settings</h1>
      <p className="lede">Your agent is the Director, whichever model you choose. SYRA Creative Flow keeps the production, shows it to you, and hands the agent one task at a time. No API keys anywhere.</p>
      {!live && <div className="notice">This is the prototype (simulation): changes here aren't saved.</div>}

      <section>
        <div>
          <h2>Connect Claude</h2>
          <p className="sub">Once per PC. Works for Claude Code and the Claude desktop app's Code tab.</p>
        </div>
        <div>
          <div className="status-row">
            <span className="k">Claude</span>
            <span>{view.directorSeenAt ? `Connected · last call ${timeAgo(view.directorSeenAt)}` : "Not connected yet"}</span>
          </div>
          {view.setup?.claude && (
            <div className="status-row">
              <span className="k">Set up by the app</span>
              <span>
                {view.setup.claude.claude === "missing"
                  ? "Claude Code isn't installed on this PC: install it and sign in, then reopen SYRA Creative Flow."
                  : `SYRA Creative Flow ${CONNECT[view.setup.claude.flow] ?? view.setup.claude.flow} · Google Flow ${CONNECT[view.setup.claude.googleFlow] ?? view.setup.claude.googleFlow}`}
              </span>
            </div>
          )}
          {view.setup?.claude?.problems.map((p) => (
            <p key={p} className="help" style={{ color: "var(--fail)" }}>
              {p}
            </p>
          ))}
          <div className="field" style={{ marginTop: 14 }}>
            <label>{view.setup?.claude?.flow === "ok" || view.setup?.claude?.flow === "added" || view.setup?.claude?.flow === "updated" ? "Done by the app. To connect by hand instead, run this in PowerShell" : "Run this once in PowerShell"}</label>
            <span style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
              <code dir="ltr" style={{ background: "rgba(255, 255, 255, 0.07)", padding: "8px 10px", borderRadius: 8, fontSize: 12, overflowWrap: "anywhere", flex: 1 }}>{view.connectCommand}</code>
              <button type="button" className="btn quiet small" aria-label="Copy command" onClick={() => void copy(view.connectCommand)}>
                <Copy />
              </button>
            </span>
            <span className="help">It adds SYRA Creative Flow to Claude as an MCP server on this PC (127.0.0.1 only). The token in it is a local password between Claude and this app, not an API key. Then open a new Claude chat, paste your script and say "make this video with SYRA Creative Flow".</span>
          </div>
        </div>
      </section>

      <section>
        <div>
          <h2>Connect Codex or Antigravity</h2>
          <p className="sub">One click each, once per PC. The app adds SYRA Creative Flow to the agent's own settings and changes nothing else there.</p>
        </div>
        <div>
          {(view.agents ?? [{ agent: "codex" as const, installed: false, connected: false, files: [] }, { agent: "antigravity" as const, installed: false, connected: false, files: [] }]).map((a) => (
            <div className="status-row" key={a.agent}>
              <span className="k">
                <b style={{ fontWeight: 500 }}>{AGENTS[a.agent].name}</b>
                <span className="help" style={{ display: "block", fontSize: 12.5, color: "var(--mute)" }}>
                  {a.connected ? "Connected to this app" : a.installed ? "Not connected yet" : "Not found on this PC (you can still connect it before installing)"}
                </span>
              </span>
              <button type="button" className={`btn small${a.connected ? " quiet" : ""}`} disabled={connecting === a.agent} onClick={() => void connect(a.agent)}>
                {connecting === a.agent ? "Connecting…" : a.connected ? "Connect again" : `Connect ${AGENTS[a.agent].name}`}
              </button>
            </div>
          ))}
          <p className="help" style={{ margin: "10px 0 0", fontSize: 12.5, color: "var(--mute)" }}>Then open a chat in it and say "make this video with SYRA Creative Flow", or "Make my SYRA Creative Flow courses" for courses.</p>
        </div>
      </section>

      <section>
        <div>
          <h2>What your agent works with</h2>
          <p className="sub">Your own accounts and apps, through their MCP servers or your browser.</p>
        </div>
        <div>
          {HELPERS.map((h) => (
            <div className="status-row" key={h.name}>
              <span className="k">
                <b style={{ fontWeight: 500 }}>{h.name}</b>
                <span className="help" style={{ display: "block", fontSize: 12.5, color: "var(--mute)" }}>{h.what}</span>
              </span>
              {h.name === "SYRA Studio" && <span>{status.studio === "connected" ? `Open · ${status.studioVersion}` : "Not open"}</span>}
            </div>
          ))}
        </div>
      </section>

      <section>
        <div>
          <h2>Productions</h2>
        </div>
        <div>
          <div className="field">
            <label htmlFor="voice">Narration</label>
            <select id="voice" value={s.voiceRoute} onChange={(e) => void save({ voiceRoute: e.target.value as SettingsView["settings"]["voiceRoute"] })}>
              <option value="fish">Fish Audio (connector)</option>
              <option value="ai-studio">Google AI Studio (in the browser)</option>
              <option value="own">My own recording</option>
            </select>
            <span className="help">The default; you can choose per production.</span>
          </div>
          <div className="field">
            <label htmlFor="checks">Check with me</label>
            <select id="checks" value={s.approvals} onChange={(e) => void save({ approvals: e.target.value as "guided" | "autopilot" })}>
              <option value="guided">At the key moments</option>
              <option value="autopilot">Only if stuck</option>
            </select>
            <span className="help">Either way, the agent asks before spending credits and before the final render.</span>
          </div>
          <div className="field">
            <label>Productions folder</label>
            <div style={{ fontSize: 14, overflowWrap: "anywhere" }} dir="ltr">{s.productionsFolder}</div>
          </div>
        </div>
      </section>

      <section>
        <div>
          <h2>Skills</h2>
          <p className="sub">The know-how your agent follows.</p>
        </div>
        <div>
          <p style={{ margin: 0 }}>
            {view.skills.length} skills installed. <a href="#/skills">Add, remove or choose skills</a>
          </p>
          {view.skillProblems.map((p) => (
            <p key={p.folder} className="help" style={{ color: "var(--fail)" }}>
              {p.folder}: {p.problem}
            </p>
          ))}
        </div>
      </section>
      {toast}
    </main>
  );
}
