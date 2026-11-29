import { z } from 'zod';
import { closeSettings, ensureDirectComposer, listModels, openSettings, pickToggle, readCredits, readSettings, selectModel, setDuration, } from '../flow/direct.js';
import { VIDEO_MODEL_IDS, matchVideoModel } from '../flow/labels.js';
import { ensureOnProject } from '../flow/project.js';
import { sleep } from '../flow/ui.js';
import { defineTool } from '../server/tool.js';
const durationShape = z.object({
    kind: z.string().describe('slider | buttons | none'),
    seconds: z.number().nullable(),
    min: z.number().nullable(),
    max: z.number().nullable(),
    options: z.array(z.number()),
});
const settingsShape = z.object({
    mode: z.string().nullable(),
    video_type: z.string().nullable(),
    video_types: z.array(z.string()),
    ratio: z.string().nullable(),
    ratios: z.array(z.string()),
    model: z.string().nullable(),
    resolution: z.string().nullable(),
    resolutions: z.array(z.string()),
    duration: durationShape,
    count: z.number().nullable(),
    counts: z.array(z.number()),
    credit_estimate: z.number().nullable(),
    credit_text: z.string(),
    summary: z.string(),
});
const modelShape = z.object({
    name: z.string().describe('As Flow’s model menu shows it'),
    note: z.string().describe('Anything Flow attaches to the entry, e.g. "Leaving Dec 5"'),
    id: z.string().nullable().describe('The model id this server uses for it, or null when the server has none'),
    controls: settingsShape
        .optional()
        .describe('Present when sweep_models=true: what Flow offers with this model selected'),
});
function idFor(name) {
    // The official alias and the legacy id resolve to labels another id already covers
    return VIDEO_MODEL_IDS.find((id) => id !== 'gemini-omni-1.2-flash' && matchVideoModel(id, name)) ?? null;
}
export const capabilities = defineTool({
    name: 'flow_capabilities',
    title: 'Read what Flow offers right now',
    description: 'Open a project and read, from the live Flow UI, the video models this account lists, the current composer settings, the ' +
        'length / resolution / ratio / count controls, Flow’s credit cost for those settings and the account’s credit balance. ' +
        'With sweep_models=true each listed model is selected in turn to record its own controls, then the original selection is restored. ' +
        'Generates nothing and costs no credits. Call it before planning: model availability and limits differ by account and change over time.',
    input: {
        project_url: z.url(),
        sweep_models: z
            .boolean()
            .default(false)
            .describe('Also select every listed model to read its length/resolution controls (changes composer settings, then restores them)'),
    },
    output: {
        project_url: z.string(),
        composer_mode_before: z.string().describe('direct | agent: the composer that was active when the tool started'),
        credits_balance: z.number().nullable(),
        current: settingsShape,
        models: z.array(modelShape),
        omni_1_2_available: z.boolean(),
        notes: z.array(z.string()),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    async run(ctx, args) {
        const page = await ctx.session.ensureConnected();
        await ensureOnProject(page, args.project_url, ctx.log);
        const composerBefore = await ensureDirectComposer(ctx, page);
        const balance = await readCredits(page);
        await openSettings(page);
        const original = await readSettings(page);
        const notes = [];
        // The model menu only exists for video; a project left on Image mode is switched for the reading and put back
        const switchedMode = original.mode !== 'Video';
        if (switchedMode)
            await pickToggle(page, 'Mode', 'Video');
        const current = switchedMode ? await readSettings(page) : original;
        const listed = await listModels(page);
        const models = listed.map((m) => ({ ...m, id: idFor(m.name) }));
        if (args.sweep_models) {
            const startModel = current.model;
            const startSeconds = current.duration.seconds;
            const controls = new Map();
            try {
                for (const m of models) {
                    if (!m.id)
                        continue;
                    await selectModel(page, m.id);
                    await sleep(300);
                    controls.set(m.name, await readSettings(page));
                }
            }
            finally {
                const back = models.find((m) => m.name === startModel);
                if (back?.id) {
                    await selectModel(page, back.id);
                    if (startSeconds !== null)
                        await setDuration(page, startSeconds).catch(() => undefined);
                    if (current.resolution)
                        await pickToggle(page, 'Video resolution', current.resolution).catch(() => undefined);
                }
                else {
                    notes.push('the originally selected model could not be re-selected; check the composer settings');
                }
            }
            for (const m of models) {
                const c = controls.get(m.name);
                if (c)
                    m.controls = c;
            }
        }
        if (switchedMode && original.mode)
            await pickToggle(page, 'Mode', original.mode).catch(() => undefined);
        const final = await readSettings(page);
        await closeSettings(page);
        if (models.some((m) => m.id === null))
            notes.push('Flow lists a model this server has no id for; it can be seen here but not selected');
        if (final.summary !== original.summary)
            notes.push(`composer summary changed: "${original.summary}" → "${final.summary}"`);
        return {
            project_url: args.project_url,
            composer_mode_before: composerBefore,
            credits_balance: balance,
            current,
            models,
            omni_1_2_available: models.some((m) => m.id === 'omni-1.2-flash'),
            notes,
        };
    },
});
//# sourceMappingURL=capabilities.js.map