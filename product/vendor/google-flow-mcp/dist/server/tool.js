import { z } from 'zod';
import { toErrorBody } from '../lib/errors.js';
// Identity function that pins the generics so `run` args/results are typed from the zod shapes
export function defineTool(def) {
    return def;
}
export function registerTools(server, ctx, tools) {
    for (const tool of tools) {
        server.registerTool(tool.name, {
            title: tool.title,
            description: tool.description,
            inputSchema: tool.input,
            outputSchema: { ok: z.literal(true), ...tool.output },
            annotations: tool.annotations,
        }, async (args) => runTool(ctx, tool, args));
    }
}
// Every result is a JSON body with `ok`; errors never propagate as thrown exceptions (the SDK would
// flatten them to plain text and lose the machine-readable code). Error bodies go in `content` only:
// SDK clients validate `structuredContent` against the success outputSchema even when isError is set.
export async function runTool(ctx, tool, args) {
    const started = Date.now();
    ctx.log.info(`tool ${tool.name} start`, summarizeArgs(args));
    try {
        const exec = () => tool.run(ctx, args);
        const data = tool.annotations.readOnlyHint
            ? await exec()
            : await ctx.lock.run(tool.name, ctx.config.lockWaitMs, exec);
        const body = { ok: true, ...data };
        ctx.log.info(`tool ${tool.name} ok`, { elapsed_ms: Date.now() - started });
        return { content: [{ type: 'text', text: JSON.stringify(body) }], structuredContent: body };
    }
    catch (err) {
        const body = toErrorBody(err);
        ctx.log.error(`tool ${tool.name} failed: ${body.code} ${body.message}`, {
            elapsed_ms: Date.now() - started,
            details: body.details,
            stack: err instanceof Error ? err.stack : undefined,
        });
        return { content: [{ type: 'text', text: JSON.stringify(body) }], isError: true };
    }
}
function summarizeArgs(args) {
    const out = {};
    for (const [k, v] of Object.entries(args))
        out[k] = typeof v === 'string' && v.length > 80 ? v.slice(0, 77) + '...' : v;
    return out;
}
//# sourceMappingURL=tool.js.map