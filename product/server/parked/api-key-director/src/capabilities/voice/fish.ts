// Fish Audio text-to-speech (docs.fish.audio). Ported from Creative OS src/voice/fish.mjs.
// Only Fish's own voices and the account's own voices may speak: anyone can publish a voice there, real people's
// included, so other voices' rights are unknown and they are never used.

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Secrets } from "../../config/secrets.ts";
import { ask, jsonOf, wavSeconds } from "../http.ts";
import { ProviderError, type Availability, type CapabilityResult, type RunContext, type VoiceCard, type VoiceInput, type VoiceOutput, type VoiceProvider } from "../types.ts";

const NAME = "Fish Audio";
const BASE = "https://api.fish.audio";
const OFFICIAL = "d8b0991f96b44e489422ca2ddf0bd31d"; // the author "Fish Official"
/** US dollars per million UTF-8 bytes of text (Fish prices by bytes sent). */
const USD_PER_MILLION_BYTES: Record<string, number> = { "s2.1-pro": 15, "drama-3": 10, "s2.1-pro-free": 0 };

interface FishModel {
  _id: string;
  title?: string;
  description?: string;
  languages?: string[];
  tags?: string[];
  type?: string;
  state?: string;
  dmca_taken_down?: boolean;
  author?: { _id?: string };
}

export class FishVoice implements VoiceProvider {
  readonly id = "fish-audio";
  readonly name = NAME;
  private voiceCache: { at: number; cards: VoiceCard[] } | null = null;

  constructor(
    private readonly secrets: Secrets,
    private readonly model: () => string,
  ) {}

  private async key(): Promise<string> {
    const k = await this.secrets.get("fish-audio");
    if (!k) throw new ProviderError("no_key", "Fish Audio has no API key yet. Add it in Settings.");
    return k;
  }

  async availability(): Promise<Availability> {
    return (await this.secrets.has("fish-audio")) ? { ok: true } : { ok: false, reason: "No Fish Audio API key" };
  }

  private async get(path: string, query: Record<string, string | number | boolean> = {}): Promise<any> {
    const url = new URL(path, BASE);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
    return jsonOf(await ask({ url, headers: { Authorization: `Bearer ${await this.key()}` }, name: NAME, timeoutMs: 30_000 }), NAME);
  }

  private async pages(query: Record<string, string | number | boolean>): Promise<FishModel[]> {
    const items: FishModel[] = [];
    for (let n = 1; n <= 3; n++) {
      const r = await this.get("/model", { page_size: 100, page_number: n, ...query });
      items.push(...((r.items ?? []) as FishModel[]));
      if (!r.items?.length || items.length >= (r.total ?? 0)) break;
    }
    return items.filter((m) => m.type === "tts" && m.state === "trained" && !m.dmca_taken_down);
  }

  /** The account's own voices first, then Fish's official ones; optionally only those that list the language. */
  async listVoices(language?: string): Promise<VoiceCard[]> {
    if (!this.voiceCache || Date.now() - this.voiceCache.at > 10 * 60_000) {
      const card = (m: FishModel, own: boolean): VoiceCard => ({
        id: m._id,
        name: String(m.title ?? m._id),
        languages: m.languages ?? [],
        description: [m.description?.trim(), (m.tags ?? []).join(", ")].filter(Boolean).join(" · ").slice(0, 240),
        own,
      });
      const own = (await this.pages({ self: true })).map((m) => card(m, true));
      const official = (await this.pages({ author_id: OFFICIAL })).filter((m) => m.author?._id === OFFICIAL).map((m) => card(m, false));
      this.voiceCache = { at: Date.now(), cards: [...own, ...official] };
    }
    const lang = language?.slice(0, 2).toLowerCase();
    return lang ? this.voiceCache.cards.filter((c) => c.languages.some((l) => l.toLowerCase().startsWith(lang))) : this.voiceCache.cards;
  }

  /** Throws unless the voice is Fish's own or this account's. */
  private async allowed(id: string): Promise<VoiceCard> {
    const all = await this.listVoices();
    const v = all.find((c) => c.id === id);
    if (!v) throw new ProviderError("voice_not_allowed", `That voice isn't one of Fish's own or this account's, so its rights are unknown and it isn't used.`);
    return v;
  }

  estimateUsd(input: VoiceInput): number | null {
    const rate = USD_PER_MILLION_BYTES[this.model()];
    return rate == null ? null : (Buffer.byteLength(input.text) * rate) / 1_000_000;
  }

  async speak(input: VoiceInput, ctx: RunContext): Promise<CapabilityResult<VoiceOutput>> {
    const started = Date.now();
    let voice: VoiceCard;
    if (input.voiceId) voice = await this.allowed(input.voiceId);
    else {
      const match = await this.listVoices(input.language);
      if (!match[0]) throw new ProviderError("no_voice", `Fish Audio has no official voice for ${input.language} on this account.`);
      voice = match[0];
    }
    const model = this.model();
    const settings: Record<string, unknown> = { format: "wav", sample_rate: 44100, latency: "normal" };
    if (input.speed != null && input.speed !== 1) settings.prosody = { speed: input.speed };
    const r = await ask({
      url: new URL("/v1/tts", BASE),
      method: "POST",
      headers: { Authorization: `Bearer ${await this.key()}`, model },
      body: { text: input.text, reference_id: voice.id, ...settings },
      name: NAME,
      signal: ctx.signal,
    });
    const seconds = wavSeconds(r.data);
    if (seconds == null || seconds < 0.3) throw new ProviderError("bad_answer", "Fish Audio returned audio that isn't usable.", true);
    const file = `${ctx.stem}.wav`;
    await writeFile(join(ctx.outDir, file), r.data);
    return {
      output: { durationSec: Math.round(seconds * 100) / 100, voiceId: voice.id, voiceName: voice.name },
      files: [{ file, kind: "audio", mime: "audio/wav" }],
      provider: this.id,
      providerName: NAME,
      model,
      costUsd: this.estimateUsd(input),
      durationMs: Date.now() - started,
    };
  }
}
