// One HTTPS request to a provider: no redirects, a time limit, a size limit, and never the key in a message.
// From Creative OS (src/voice/http.mjs), typed.

import { redact } from "../config/secrets.ts";
import { ProviderError } from "./types.ts";

const NOT_SENT = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);
const MAX_BYTES = 80_000_000;

export async function ask(o: {
  url: URL;
  method?: "GET" | "POST";
  headers: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  name: string;
  signal?: AbortSignal;
}): Promise<{ type: string; data: Buffer }> {
  const method = o.method ?? "GET";
  const pays = method === "POST";
  const timeoutMs = o.timeoutMs ?? 240_000;
  const signal = o.signal ? AbortSignal.any([o.signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
  let res: Response;
  const parts: Buffer[] = [];
  try {
    res = await fetch(o.url, {
      method,
      headers: { ...o.headers, ...(o.body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
      redirect: "error",
      signal,
    });
    let size = 0;
    for await (const chunk of res.body ?? []) {
      size += (chunk as Uint8Array).length;
      if (size > MAX_BYTES) throw new Error("the answer is too large");
      parts.push(Buffer.from(chunk as Uint8Array));
    }
  } catch (e) {
    const err = e as { cause?: { code?: string }; name?: string; message?: string };
    const why = err.cause?.code ?? err.name ?? "";
    if (NOT_SENT.has(why)) throw new ProviderError("provider_down", `${o.name} could not be reached. Nothing was sent.`, true);
    const timedOut = err.name === "TimeoutError";
    throw new ProviderError("no_answer", `${o.name} didn't answer${timedOut ? ` within ${Math.round(timeoutMs / 1000)} seconds` : ""}.`, true, pays);
  }
  const data = Buffer.concat(parts);
  if (res.ok) return { type: String(res.headers.get("content-type") ?? ""), data };
  const said = redact(data.toString("utf8", 0, 1500)).replace(/\s+/g, " ").slice(0, 300);
  if (res.status === 401 || res.status === 403) throw new ProviderError("unauthorized", `${o.name} refused the API key. Check it in Settings.`);
  if (res.status === 402) throw new ProviderError("no_credit", `${o.name} has no credit left on this account.`);
  if (res.status === 429) throw new ProviderError("rate_limited", `${o.name} is limiting requests right now.`, true);
  if (res.status < 500) throw new ProviderError("refused", `${o.name} refused the request (${res.status}): ${said}`);
  throw new ProviderError("provider_error", `${o.name} had a problem (${res.status}).`, true, pays);
}

export function jsonOf(r: { data: Buffer }, name: string): any {
  try {
    return JSON.parse(r.data.toString("utf8"));
  } catch {
    throw new ProviderError("bad_answer", `${name} answered with something that isn't JSON.`);
  }
}

/** Duration of a PCM WAV from its header, or null if it isn't one. */
export function wavSeconds(b: Buffer): number | null {
  if (b.length < 44 || b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE") return null;
  let off = 12;
  let byteRate = 0;
  while (off + 8 <= b.length) {
    const id = b.toString("ascii", off, off + 4);
    const size = b.readUInt32LE(off + 4);
    if (id === "fmt ") byteRate = b.readUInt32LE(off + 16);
    if (id === "data") return byteRate ? Math.min(size, b.length - off - 8) / byteRate : null;
    off += 8 + size + (size % 2);
  }
  return null;
}
