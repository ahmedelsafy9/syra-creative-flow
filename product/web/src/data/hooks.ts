import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import type { Production, ProductionSummary } from "@syra-flow/shared";
import type { AppStatus, FlowSource, ProductionChannel, StartOptions } from "./source.ts";

export const SourceContext = createContext<FlowSource | null>(null);

export function useSource(): FlowSource {
  const s = useContext(SourceContext);
  if (!s) throw new Error("No FlowSource");
  return s;
}

const noop = () => () => {};

export function useProduction(id: string): { production: Production | undefined; channel: ProductionChannel | undefined; phase: "loading" | "ready" | "missing" } {
  const source = useSource();
  const channel = source.channel(id);
  const production = useSyncExternalStore(channel ? channel.subscribe : noop, () => channel?.get());
  const phase = useSyncExternalStore(channel ? channel.subscribe : noop, () => channel?.phase() ?? "missing");
  return { production, channel, phase };
}

/** Status and start options, re-rendered when they change. */
export function useMeta(): { status: AppStatus; options: StartOptions } {
  const source = useSource();
  const status = useSyncExternalStore(source.subscribeMeta, source.status);
  const options = useSyncExternalStore(source.subscribeMeta, source.options);
  return { status, options };
}

export function useProductions(): ProductionSummary[] {
  const source = useSource();
  return useSyncExternalStore(source.subscribeList, source.list);
}

export function useSimulationSpeed(): number | undefined {
  const sim = useSource().simulation;
  return useSyncExternalStore(sim ? sim.subscribe : noop, () => sim?.speed);
}

/** Re-render every `ms` (for elapsed times while something runs). */
export function useTick(active: boolean, ms = 1000): void {
  const [, set] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [active, ms]);
}

/** Hash routes: #/ · #/p/<id> · #/courses · #/c/<course id> · #/settings · #/skills */
export type Route = { name: "start" } | { name: "production"; id: string } | { name: "courses" } | { name: "course"; id: string } | { name: "settings" } | { name: "skills" };

function parse(): Route {
  const h = location.hash.replace(/^#/, "");
  const m = h.match(/^\/p\/([^/]+)$/);
  if (m) return { name: "production", id: decodeURIComponent(m[1]!) };
  const c = h.match(/^\/c\/([^/]+)$/);
  if (c) return { name: "course", id: decodeURIComponent(c[1]!) };
  if (h === "/courses") return { name: "courses" };
  if (h === "/settings") return { name: "settings" };
  if (h === "/skills") return { name: "skills" };
  return { name: "start" };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => {
      setRoute(parse());
      window.scrollTo({ top: 0 });
    };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return route;
}

export function go(path: string): void {
  location.hash = path;
}

export function timeAgo(iso: string): string {
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}
