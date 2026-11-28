// Stand-ins for the outside world, so the whole engine can be tested without Claude, Fish Audio or SYRA Studio.

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import { ProviderError, type Availability, type CapabilityResult, type RunContext, type VoiceCard, type VoiceInput, type VoiceOutput, type VoiceProvider } from "../../src/capabilities/types.ts";
import type { ModelClient, TurnRequest } from "../../src/director/model.ts";
import { StudioClient, StudioError, type StudioResult, type StudioState } from "../../src/studio/client.ts";
import { toneWav } from "./wav.ts";

let n = 0;

export function toolUse(name: string, input: unknown): Anthropic.Beta.BetaToolUseBlock {
  return { type: "tool_use", id: `toolu_${++n}`, name, input } as Anthropic.Beta.BetaToolUseBlock;
}

export function message(content: Anthropic.Beta.BetaContentBlock[], stop: Anthropic.Beta.BetaStopReason = "tool_use"): Anthropic.Beta.BetaMessage {
  return {
    id: `msg_${++n}`,
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content,
    stop_reason: stop,
    usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  } as unknown as Anthropic.Beta.BetaMessage;
}

type Script = (req: TurnRequest, turn: number) => Anthropic.Beta.BetaMessage;

/** A model that follows a script per task kind (read from the task card in the first message). */
export class ScriptedModel implements ModelClient {
  calls: TurnRequest[] = [];
  private turns = new Map<string, number>();
  constructor(private readonly scripts: Record<string, Script>) {}

  async turn(req: TurnRequest): Promise<Anthropic.Beta.BetaMessage> {
    this.calls.push(req);
    const first = String(req.messages[0]?.content ?? "");
    const kind = first.match(/Kind: ([a-z_]+)/)?.[1] ?? "?";
    const t = this.turns.get(kind) ?? 0;
    this.turns.set(kind, t + 1);
    const s = this.scripts[kind];
    if (!s) throw new Error(`no script for ${kind}`);
    return s(req, t);
  }
}

/** Last tool result content in the conversation, parsed when it is JSON. */
export function lastResult(req: TurnRequest): any {
  const last = req.messages.at(-1);
  if (!last || !Array.isArray(last.content)) return undefined;
  const r = (last.content as { type: string; content?: unknown }[]).filter((b) => b.type === "tool_result").at(-1)?.content;
  try {
    return JSON.parse(String(r));
  } catch {
    return r;
  }
}

export class FakeStudio extends StudioClient {
  calls: { name: string; args: Record<string, unknown> }[] = [];
  down = false;
  constructor() {
    super("unused");
  }
  override async connect(): Promise<StudioState> {
    this.state = this.down ? "not_running" : "connected";
    if (!this.down) this.info = { version: "0.5.0-test", contractVersion: "0", tools: [] };
    return this.state;
  }
  override async call(name: string, args: Record<string, unknown> = {}): Promise<StudioResult> {
    if (this.down) throw new StudioError("not_running", "SYRA Studio isn't open.");
    this.calls.push({ name, args });
    const j = (json: unknown): StudioResult => ({ json, text: JSON.stringify(json), images: [] });
    switch (name) {
      case "list_styles":
        return j({ styles: [{ id: "calm-serif", name: "Calm Serif", kind: "mix", family: "Type-led", look: "calm", suits: "explainers" }] });
      case "get_style":
        return j({ id: args.id, name: "Calm Serif", design: "# Calm Serif\nSoft pearl stages…" });
      case "get_style_picks":
        return j({ styles: [] });
      case "create_project":
        return j({ projectId: String(args.title), dir: `C:\\SYRA\\Projects\\${String(args.title)}`, format: args.format });
      case "begin_task":
      case "end_task":
        return j({ ok: true });
      case "import_media":
        return j({ imported: [{ path: "media/narration.wav", how: "copied" }] });
      case "transcribe":
        return j({ status: "ready", mediaId: args.mediaId, words: 3 });
      case "get_transcript":
        return j({ words: [{ id: "w1", text: "تخيّل", start: 0, end: 0.4 }, { id: "w2", text: "إن", start: 0.4, end: 0.6 }, { id: "w3", text: "معاك", start: 0.6, end: 1 }] });
      default:
        return j({});
    }
  }
}

export class FakeVoice implements VoiceProvider {
  readonly id = "fish-audio";
  readonly name = "Fish Audio";
  spoken: VoiceInput[] = [];
  failNext = 0;
  async availability(): Promise<Availability> {
    return { ok: true };
  }
  async listVoices(): Promise<VoiceCard[]> {
    return [{ id: "v-eg-1", name: "Cairo narrator", languages: ["ar"], description: "warm male", own: false }];
  }
  estimateUsd(): number {
    return 0.01;
  }
  async speak(input: VoiceInput, ctx: RunContext): Promise<CapabilityResult<VoiceOutput>> {
    if (this.failNext > 0) {
      this.failNext--;
      throw new ProviderError("no_answer", "Fish Audio didn't answer within 240 seconds.", true);
    }
    this.spoken.push(input);
    const file = `${ctx.stem}.wav`;
    await writeFile(join(ctx.outDir, file), toneWav(1, 330));
    return { output: { durationSec: 1, voiceId: input.voiceId ?? "v-eg-1", voiceName: "Cairo narrator" }, files: [{ file, kind: "audio", mime: "audio/wav" }], provider: this.id, providerName: this.name, model: "s2.1-pro", costUsd: 0.01, durationMs: 5 };
  }
}
