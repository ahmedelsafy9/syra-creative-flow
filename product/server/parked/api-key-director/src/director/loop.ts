// One Director task as one conversation with Claude (docs/01-architecture.md §4): the charter and the skill index in the
// system prompt (stable, cached), the production brief and the task card as the first message, our tools, our loop.
// Every turn is saved, so a task survives a restart; a tool call left unanswered by a crash is reported to the Director
// as "outcome unknown" rather than repeated.

import { readFile } from "node:fs/promises";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { writeJsonAtomic } from "../store/atomic.ts";
import { costUsd, DirectorError, type Effort, type ModelClient } from "./model.ts";

type Messages = Anthropic.Beta.BetaMessageParam[];
type ResultContent = Exclude<Anthropic.Beta.BetaToolResultBlockParam["content"], undefined>;

export interface ToolOutcome {
  content: ResultContent;
  isError?: boolean;
  /** Set by submit_result: the task's output; the loop ends. */
  done?: unknown;
}

export interface DirectorTool<I = any> {
  name: string;
  description: string;
  schema: z.ZodType<I>;
  run(input: I, toolUseId: string): Promise<ToolOutcome>;
}

export interface LoopOptions {
  model: ModelClient;
  modelId: string;
  effort: Effort;
  system: string;
  firstMessage: string;
  tools: DirectorTool[];
  transcriptFile: string;
  signal: AbortSignal;
  /** Resolves when the production may continue (waits while paused). */
  gate: () => Promise<void>;
  onCost: (usd: number) => void;
  /** Called for a tool_use found unanswered in a saved transcript (crash mid-call). Return null for "outcome unknown". */
  recoverToolUse?: (name: string, id: string, input: unknown) => Promise<ToolOutcome | null>;
  maxTurns?: number;
}

export function toolDefinitions(tools: DirectorTool[]): Anthropic.Beta.BetaTool[] {
  return tools.map((t) => {
    const { $schema: _s, ...schema } = z.toJSONSchema(t.schema, { target: "draft-2020-12", io: "input" }) as Record<string, unknown>;
    return { name: t.name, description: t.description, input_schema: schema as Anthropic.Beta.BetaTool.InputSchema };
  });
}

export async function runDirectorLoop(o: LoopOptions): Promise<unknown> {
  const tools = new Map(o.tools.map((t) => [t.name, t]));
  const defs = toolDefinitions(o.tools);
  let messages: Messages = await load(o.transcriptFile);
  const save = () => writeJsonAtomic(o.transcriptFile, messages);

  if (!messages.length) {
    messages = [{ role: "user", content: o.firstMessage }];
    await save();
  } else {
    // Resuming: answer any tool call the last turn left without a result.
    const last = messages.at(-1)!;
    if (last.role === "assistant" && Array.isArray(last.content)) {
      const pending = last.content.filter((b): b is Anthropic.Beta.BetaToolUseBlockParam => (b as { type: string }).type === "tool_use");
      if (pending.length) {
        const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
        let done: unknown;
        for (const b of pending) {
          const rec = (await o.recoverToolUse?.(b.name, b.id, b.input)) ?? {
            content: "The production restarted while this call was running, so its outcome is unknown. Check before repeating it.",
            isError: true,
          };
          if (rec.done !== undefined) done = rec.done;
          results.push({ type: "tool_result", tool_use_id: b.id, content: rec.content, ...(rec.isError ? { is_error: true } : {}) });
        }
        messages.push({ role: "user", content: results });
        await save();
        if (done !== undefined) return done;
      }
    }
  }

  let nudges = 0;
  const max = o.maxTurns ?? 40;
  for (let turn = 0; turn < max; turn++) {
    await o.gate();
    if (o.signal.aborted) throw new DirectorError("stopped", "Stopped.", false);
    const resp = await o.model.turn({ model: o.modelId, system: o.system, tools: defs, messages, effort: o.effort, signal: o.signal });
    o.onCost(costUsd(o.modelId, resp.usage));
    // The whole content goes back unchanged (thinking blocks included): preserved thinking requires it.
    messages.push({ role: "assistant", content: resp.content as Anthropic.Beta.BetaContentBlockParam[] });
    await save();

    if (resp.stop_reason === "refusal") {
      throw new DirectorError("refused", "The Director declined this step.", false, "Change the script or instructions, then try again.");
    }
    const uses = resp.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (resp.stop_reason === "max_tokens") {
      // Never run tools from a cut-off turn: their input may be truncated.
      messages.pop();
      await save();
      throw new DirectorError("truncated", "The Director's answer was cut off.", true);
    }
    if (!uses.length) {
      if (++nudges > 2) throw new DirectorError("api", "The Director stopped without finishing the task.", true);
      messages.push({ role: "user", content: "Finish this task by calling submit_result with the task's output." });
      await save();
      continue;
    }

    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    let done: unknown;
    for (const u of uses) {
      const tool = tools.get(u.name);
      let out: ToolOutcome;
      if (!tool) out = { content: `There is no tool called ${u.name}.`, isError: true };
      else {
        const parsed = tool.schema.safeParse(u.input);
        if (!parsed.success) {
          out = { content: `The input doesn't match ${u.name}'s schema: ${parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")}`, isError: true };
        } else {
          try {
            out = await tool.run(parsed.data, u.id);
          } catch (e) {
            if (o.signal.aborted) throw new DirectorError("stopped", "Stopped.", false);
            out = { content: (e as Error).message || "The tool failed.", isError: true };
          }
        }
      }
      if (out.done !== undefined && !out.isError) done = out.done;
      results.push({ type: "tool_result", tool_use_id: u.id, content: out.content, ...(out.isError ? { is_error: true } : {}) });
    }
    // All results in one user message (keeps parallel tool use working).
    messages.push({ role: "user", content: results });
    await save();
    if (done !== undefined) return done;
  }
  throw new DirectorError("too_long", "The Director took too many steps on this task.", true);
}

async function load(file: string): Promise<Messages> {
  try {
    const m = JSON.parse(await readFile(file, "utf8"));
    return Array.isArray(m) ? m : [];
  } catch {
    return [];
  }
}
