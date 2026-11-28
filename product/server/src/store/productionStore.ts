// Productions on disk (docs/01-architecture.md §7.1): one folder each, holding
//   production.json   the reduced snapshot, rewritten atomically after every event
//   events.jsonl      every event, append-only, with a monotonic seq (the source of truth)
//   director/         the Director's conversation per task
//   assets/           generated and uploaded files
// Every change goes through append(), which numbers it, saves it, reduces it and tells subscribers.

import { appendFile, mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { applyEvent, replay, type FlowEvent, type NewEvent, type Production, type ProductionSummary } from "@syra-flow/shared";
import { writeJsonAtomic } from "./atomic.ts";

type Listener = (e: FlowEvent, p: Production) => void;

interface Entry {
  production: Production;
  events: FlowEvent[];
  /** Serializes writes to this production. */
  queue: Promise<unknown>;
}

export class ProductionStore {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly anyListeners = new Set<Listener>();

  constructor(private readonly root: () => string) {}

  dir(id: string): string {
    return join(this.root(), id);
  }

  assetsDir(id: string): string {
    return join(this.dir(id), "assets");
  }

  directorDir(id: string): string {
    return join(this.dir(id), "director");
  }

  /** Loads every production folder. A snapshot that is missing or behind its event log is rebuilt from the events. */
  async loadAll(): Promise<void> {
    await mkdir(this.root(), { recursive: true });
    for (const d of await readdir(this.root(), { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      try {
        await this.load(d.name);
      } catch (e) {
        console.warn(`[store] skipped ${d.name}: ${(e as Error).message}`);
      }
    }
  }

  private async load(id: string): Promise<Entry> {
    const text = await readFile(join(this.dir(id), "events.jsonl"), "utf8");
    const events = text
      .split("\n")
      .filter((l) => l.trim())
      .flatMap((l) => {
        try {
          return [JSON.parse(l) as FlowEvent];
        } catch {
          return []; // a line cut off by a crash: the events before it still stand
        }
      });
    let production: Production | undefined;
    try {
      const snap = JSON.parse(await readFile(join(this.dir(id), "production.json"), "utf8")) as Production;
      if (snap.seq === events.at(-1)?.seq) production = snap;
    } catch {
      /* rebuilt below */
    }
    production ??= replay(events);
    const entry: Entry = { production, events, queue: Promise.resolve() };
    this.entries.set(id, entry);
    return entry;
  }

  get(id: string): Production | undefined {
    return this.entries.get(id)?.production;
  }

  all(): Production[] {
    return [...this.entries.values()].map((e) => e.production);
  }

  summaries(): ProductionSummary[] {
    return this.all()
      .map((p) => {
        const thumb = p.scenes.find((s) => s.frameAssetId)?.frameAssetId ?? p.direction?.look.thumbnailAssetId;
        return {
          id: p.id,
          title: p.title,
          status: p.status,
          updatedAt: p.updatedAt,
          durationSec: p.output?.durationSec ?? p.analysis?.estimatedDurationSec,
          thumbnailUrl: p.assets.find((a) => a.id === thumb)?.url,
        };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /** Events after `seq` (for SSE replay after a reconnect). */
  eventsAfter(id: string, seq: number): FlowEvent[] {
    const e = this.entries.get(id);
    return e ? e.events.filter((x) => x.seq > seq) : [];
  }

  async create(production: Production): Promise<Production> {
    if (this.entries.has(production.id)) throw new Error(`production ${production.id} exists`);
    await mkdir(this.assetsDir(production.id), { recursive: true });
    const entry: Entry = { production, events: [], queue: Promise.resolve() };
    this.entries.set(production.id, entry);
    await this.append(production.id, { type: "production.created", data: { production } });
    return this.get(production.id)!;
  }

  /** Records one event: numbered, written to events.jsonl, reduced, snapshot saved, subscribers told. */
  append(id: string, e: NewEvent): Promise<Production> {
    const entry = this.entries.get(id);
    if (!entry) return Promise.reject(new Error(`no production ${id}`));
    const run = entry.queue.then(async () => {
      const last = entry.events.at(-1)?.seq ?? 0;
      const full = { ...e, seq: last + 1, at: new Date().toISOString(), productionId: id } as FlowEvent;
      await appendFile(join(this.dir(id), "events.jsonl"), JSON.stringify(full) + "\n");
      entry.events.push(full);
      entry.production = applyEvent(entry.production, full);
      await writeJsonAtomic(join(this.dir(id), "production.json"), entry.production);
      for (const l of this.listeners.get(id) ?? []) safe(l, full, entry.production);
      for (const l of this.anyListeners) safe(l, full, entry.production);
      return entry.production;
    });
    entry.queue = run.catch(() => undefined);
    return run;
  }

  subscribe(id: string, l: Listener): () => void {
    let set = this.listeners.get(id);
    if (!set) this.listeners.set(id, (set = new Set()));
    set.add(l);
    return () => set!.delete(l);
  }

  subscribeAll(l: Listener): () => void {
    this.anyListeners.add(l);
    return () => this.anyListeners.delete(l);
  }
}

function safe(l: Listener, e: FlowEvent, p: Production) {
  try {
    l(e, p);
  } catch (err) {
    console.error("[store] listener failed", err);
  }
}
