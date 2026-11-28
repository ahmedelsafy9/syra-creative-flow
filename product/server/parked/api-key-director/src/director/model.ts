// The Director's connection to Claude (docs/01-architecture.md §4.1, decision D1): the Messages API with an API key,
// our own tool loop. One interface so tests run the loop against a scripted model and spend nothing.

import Anthropic from "@anthropic-ai/sdk";
import type { Secrets } from "../config/secrets.ts";

export type Effort = "low" | "medium" | "high";

export interface TurnRequest {
  model: string;
  system: string;
  tools: Anthropic.Beta.BetaTool[];
  messages: Anthropic.Beta.BetaMessageParam[];
  effort: Effort;
  signal?: AbortSignal;
}

export interface ModelClient {
  turn(req: TurnRequest): Promise<Anthropic.Beta.BetaMessage>;
}

export class DirectorError extends Error {
  constructor(
    readonly code: "no_key" | "refused" | "truncated" | "api" | "too_long" | "stopped",
    message: string,
    readonly retryable: boolean,
    readonly hint?: string,
  ) {
    super(message);
  }
}

/** US dollars per million tokens: input, output, cache read, cache write. */
const PRICES: Record<string, [number, number, number, number]> = {
  "claude-opus-5-5": [4, 20, 0.2, 5],
  "claude-sonnet-5-5": [2, 10, 0.1, 2.5],
  "claude-fable-5-2": [8, 40, 0.2, 10],
};

export function costUsd(model: string, u: Anthropic.Beta.BetaUsage): number {
  const p = PRICES[model] ?? PRICES["claude-opus-5-5"]!;
  const usd = (u.input_tokens * p[0] + u.output_tokens * p[1] + (u.cache_read_input_tokens ?? 0) * p[2] + (u.cache_creation_input_tokens ?? 0) * p[3]) / 1_000_000;
  return Math.round(usd * 10_000) / 10_000;
}

export class AnthropicModel implements ModelClient {
  constructor(private readonly secrets: Secrets) {}

  async turn(req: TurnRequest): Promise<Anthropic.Beta.BetaMessage> {
    const apiKey = await this.secrets.get("anthropic");
    if (!apiKey) {
      throw new DirectorError("no_key", "The Director needs an Anthropic API key.", true, "Add the key (see Settings), then press Try again.");
    }
    const client = new Anthropic({ apiKey, maxRetries: 3 });
    try {
      // Streaming keeps long turns clear of HTTP timeouts; finalMessage() gathers the whole answer.
      // Server-side fallback: if a turn is declined by a safety classifier, the API re-runs it on a fallback model.
      const stream = client.beta.messages.stream(
        {
          model: req.model,
          max_tokens: 32_000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
          tools: req.tools,
          messages: req.messages,
          thinking: { type: "adaptive" },
          output_config: { effort: req.effort },
        },
        { signal: req.signal },
      );
      return await stream.finalMessage();
    } catch (e) {
      if (req.signal?.aborted) throw new DirectorError("stopped", "Stopped.", false);
      if (e instanceof Anthropic.AuthenticationError) throw new DirectorError("no_key", "Anthropic refused the API key.", true, "Check the key in Settings, then press Try again.");
      if (e instanceof Anthropic.PermissionDeniedError) throw new DirectorError("api", "This Anthropic account can't use the Director's model.", false, "Check the account's access in the Anthropic Console.");
      if (e instanceof Anthropic.RateLimitError) throw new DirectorError("api", "Anthropic is limiting requests right now.", true, "Wait a minute, then press Try again.");
      if (e instanceof Anthropic.BadRequestError) throw new DirectorError("api", `Anthropic refused the request: ${e.message.slice(0, 200)}`, false);
      if (e instanceof Anthropic.APIError) throw new DirectorError("api", `Anthropic had a problem (${e.status ?? "no status"}).`, true);
      throw new DirectorError("api", "Couldn't reach Anthropic. Check the internet connection.", true);
    }
  }
}
