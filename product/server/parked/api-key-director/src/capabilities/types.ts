// The Tool Center's contract (docs/01-architecture.md §6): the Director asks for a capability ("what"); a provider
// adapter does it ("how"). Results always say who did it, with which model, at what cost.

export interface CapabilityError {
  code: string;
  message: string;
  /** Worth trying again (or with the next provider). */
  retryable: boolean;
  /** The request may have been carried out and charged even though no answer came back. */
  unclear?: boolean;
}

export class ProviderError extends Error implements CapabilityError {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable = false,
    readonly unclear = false,
  ) {
    super(message);
  }
}

export interface RunContext {
  /** Folder the provider writes its files into (the production's assets folder). */
  outDir: string;
  /** File name stem to use (the asset id). */
  stem: string;
  signal?: AbortSignal;
}

export interface CapabilityResult<O> {
  output: O;
  files: { file: string; kind: "audio" | "image" | "video"; mime: string }[];
  provider: string;
  providerName: string;
  model: string;
  costUsd: number | null;
  durationMs: number;
}

export interface Availability {
  ok: boolean;
  reason?: string;
}

export interface VoiceInput {
  /** The words to speak, already prepared for speech (numbers as words, etc.). */
  text: string;
  /** BCP-47-ish language, e.g. "ar-EG", "en". */
  language: string;
  /** One short line of delivery direction. */
  direction?: string;
  /** Provider voice id; omitted = the provider's best match for the language. */
  voiceId?: string;
  speed?: number;
}

export interface VoiceOutput {
  durationSec: number;
  voiceId: string;
  voiceName: string;
}

export interface VoiceCard {
  id: string;
  name: string;
  languages: string[];
  description: string;
  own: boolean;
}

export interface VoiceProvider {
  id: string;
  name: string;
  availability(): Promise<Availability>;
  listVoices(language?: string): Promise<VoiceCard[]>;
  estimateUsd(input: VoiceInput): number | null;
  speak(input: VoiceInput, ctx: RunContext): Promise<CapabilityResult<VoiceOutput>>;
}
