// The real FlowSource: the Flow Server's application API (docs/01-architecture.md §9).
// A production's state = its snapshot + every event after it, reduced with the same reducer the server uses.
// EventSource reconnects by itself and sends Last-Event-ID; the server then replays only what was missed. No polling.

import { applyEvent, commandRoute, type Command, type FlowEvent, type NewProductionRequest, type Production, type ProductionSummary } from "@syra-flow/shared";
import type { AppStatus, FlowSource, ProductionChannel, StartOptions } from "./source.ts";

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `The Flow Server answered ${res.status}.`);
  return body as T;
}

class LiveChannel implements ProductionChannel {
  private production: Production | undefined;
  private state: "loading" | "ready" | "missing" = "loading";
  private readonly listeners = new Set<() => void>();
  private es: EventSource | null = null;
  private retryTimer: number | null = null;

  constructor(private readonly id: string) {}

  get = () => this.production;
  phase = () => this.state;

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    if (this.listeners.size === 1) this.open();
    return () => {
      this.listeners.delete(l);
      if (!this.listeners.size) this.close();
    };
  };

  private notify() {
    for (const l of this.listeners) l();
  }

  private open() {
    if (this.es) return;
    const es = new EventSource(`/api/productions/${encodeURIComponent(this.id)}/events`);
    this.es = es;
    es.addEventListener("snapshot", (m) => {
      this.production = JSON.parse((m as MessageEvent).data) as Production;
      this.state = "ready";
      this.notify();
    });
    es.onmessage = (m) => {
      if (!this.production) return;
      this.production = applyEvent(this.production, JSON.parse(m.data) as FlowEvent);
      this.notify();
    };
    es.onerror = () => {
      // Before the first snapshot an error usually means there is no such production; check once, then let it retry.
      if (this.state === "loading") {
        void fetch(`/api/productions/${encodeURIComponent(this.id)}`).then((r) => {
          if (r.status === 404) {
            this.state = "missing";
            this.close();
            this.notify();
          }
        }).catch(() => {});
      }
    };
  }

  private close() {
    this.es?.close();
    this.es = null;
    if (this.retryTimer) clearTimeout(this.retryTimer);
  }

  send = async (c: Command) => {
    const r = commandRoute(this.id, c);
    await api(r.path, { method: r.method, headers: { "Content-Type": "application/json" }, body: r.body ? JSON.stringify(r.body) : undefined });
  };
}

export function createLiveSource(): FlowSource {
  const channels = new Map<string, LiveChannel>();
  const listListeners = new Set<() => void>();
  const metaListeners = new Set<() => void>();
  let list: ProductionSummary[] = [];
  let status: AppStatus = { studio: "unknown", director: "unknown", voice: "unknown" };
  let options: StartOptions = { looks: [], voices: [], sampleScripts: [], skills: [] };
  let listStream: EventSource | null = null;

  const notifyMeta = () => metaListeners.forEach((l) => l());

  async function refreshMeta() {
    try {
      const s = await api<{ studio: AppStatus["studio"]; studioVersion?: string; studioMessage?: string; director: string; voice: string; voiceProvider?: string }>("/api/status");
      status = { studio: s.studio, studioVersion: s.studioVersion, studioMessage: s.studioMessage, director: s.director === "ready" ? "ready" : "missing", voice: s.voice === "ready" ? "ready" : "missing", voiceProvider: s.voiceProvider };
    } catch {
      status = { ...status, offline: true };
    }
    notifyMeta();
    try {
      options = await api<StartOptions>("/api/options");
      notifyMeta();
    } catch {
      /* keep the last options */
    }
  }

  function openList() {
    if (listStream) return;
    listStream = new EventSource("/api/events");
    listStream.addEventListener("list", (m) => {
      list = JSON.parse((m as MessageEvent).data) as ProductionSummary[];
      if (status.offline) void refreshMeta();
      listListeners.forEach((l) => l());
    });
    listStream.onerror = () => {
      status = { ...status, offline: true };
      notifyMeta();
    };
  }

  void refreshMeta();
  // Status changes outside the app (SYRA Studio opened or closed, a key added): re-read it when the person comes back.
  addEventListener("focus", () => void refreshMeta());
  addEventListener("visibilitychange", () => document.visibilityState === "visible" && void refreshMeta());

  // The Skills screen adds and removes skills: it asks for fresh options afterwards.
  addEventListener("syra:skills-changed", () => void refreshMeta());

  return {
    kind: "live",
    status: () => status,
    options: () => options,
    list: () => list,
    subscribeList(l) {
      listListeners.add(l);
      openList();
      return () => listListeners.delete(l);
    },
    subscribeMeta(l) {
      metaListeners.add(l);
      return () => metaListeners.delete(l);
    },
    async create(req: NewProductionRequest) {
      const r = await api<{ id: string }>("/api/productions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) });
      return r.id;
    },
    channel(id) {
      let c = channels.get(id);
      if (!c) channels.set(id, (c = new LiveChannel(id)));
      return c;
    },
    async upload(file: File) {
      const r = await api<{ id: string }>("/api/uploads", { method: "POST", headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) }, body: file });
      return r.id;
    },
  };
}
