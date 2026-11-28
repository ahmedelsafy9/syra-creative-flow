// Capability → providers, in the person's preferred order, filtered by what is available (a key is set).
// The Director never names a provider; it asks for a capability and the choice is recorded with the result.

import type { Settings } from "../config/settings.ts";
import { ProviderError, type CapabilityResult, type RunContext, type VoiceCard, type VoiceInput, type VoiceOutput, type VoiceProvider } from "./types.ts";

export class ToolCenter {
  constructor(
    private readonly voices: VoiceProvider[],
    private readonly settings: () => Settings,
  ) {}

  /** Voice providers in preference order, each with whether it can be used now. */
  async voiceProviders(): Promise<{ provider: VoiceProvider; ok: boolean; reason?: string }[]> {
    const order = this.settings().voiceProviders;
    const sorted = [...this.voices].sort((a, b) => rank(order, a.id) - rank(order, b.id));
    return Promise.all(sorted.map(async (provider) => ({ provider, ...(await provider.availability()) })));
  }

  async voiceProvider(preferred?: string): Promise<VoiceProvider> {
    const list = await this.voiceProviders();
    const pick = (preferred && list.find((x) => x.provider.id === preferred && x.ok)) || list.find((x) => x.ok);
    if (!pick) throw new ProviderError("no_provider", "No voice provider is set up. Add a Fish Audio key in Settings.");
    return pick.provider;
  }

  async listVoices(language?: string): Promise<{ provider: string; voices: VoiceCard[] }> {
    const p = await this.voiceProvider();
    return { provider: p.id, voices: await p.listVoices(language) };
  }

  /**
   * voice.generate. Falls to the next available provider only when the failure is retryable and nothing could have been
   * charged; an "unclear" failure (maybe charged) is reported, not repeated elsewhere.
   */
  async generateVoice(input: VoiceInput, ctx: RunContext, preferred?: string): Promise<CapabilityResult<VoiceOutput>> {
    const list = (await this.voiceProviders()).filter((x) => x.ok);
    if (preferred) list.sort((a, b) => (a.provider.id === preferred ? -1 : b.provider.id === preferred ? 1 : 0));
    if (!list.length) throw new ProviderError("no_provider", "No voice provider is set up. Add a Fish Audio key in Settings.");
    let last: unknown;
    for (const { provider } of list) {
      try {
        // A voice id belongs to one provider: only the provider it came from can use it.
        return await provider.speak(provider.id === (preferred ?? list[0]!.provider.id) ? input : { ...input, voiceId: undefined }, ctx);
      } catch (e) {
        last = e;
        if (!(e instanceof ProviderError) || !e.retryable || e.unclear) throw e;
      }
    }
    throw last;
  }
}

function rank(order: string[], id: string): number {
  const i = order.indexOf(id);
  return i < 0 ? 99 : i;
}
