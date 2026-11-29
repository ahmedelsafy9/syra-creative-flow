import path from 'node:path';
import { z } from 'zod';
import { takeScreenshot } from '../browser/screenshot.js';
import { approvalsFor } from '../flow/approval.js';
import { tryDownload } from '../flow/media.js';
import { awaitExtension, cancelExtend, clipMediaUrl, manualExtensionSteps, openScene, readTimeline, sceneTitle, sendExtend, startExtend, } from '../flow/scene.js';
import { FlowError } from '../lib/errors.js';
import { defineTool } from '../server/tool.js';
import { sceneClip } from './scene-add.js';
export const sceneExtend = defineTool({
    name: 'flow_scene_extend',
    title: 'Extend the last clip of a scene',
    description: 'Scene Builder "Extend": continues the clip at after_clip_index (must be the last clip). ' +
        'auto_confirm=false opens Extend mode, sets the length, reads the model and Flow’s credit cost, types the prompt, takes a ' +
        'screenshot and leaves Extend mode again without sending; it returns an approval_token and the exact manual steps. ' +
        'auto_confirm=true spends credits. It is refused without that token, and while automatic extension is disabled ' +
        '(the default: FLOW_MCP_SCENE_EXTEND_AUTOMATION is off because the paid path is unverified on the current Flow UI) it sends ' +
        'nothing and returns status "manual_required" with MANUAL_SCENE_EXTENSION steps for the user to carry out. ' +
        'Safe to retry: an extension that already exists is downloaded instead of generated again.',
    input: {
        scene_url: z.url(),
        prompt: z.string().min(1).describe('What happens next; Flow continues motion and audio from the last frames'),
        after_clip_index: z.number().int().min(0).describe('Index of the clip to extend (0-based); must be the last clip'),
        duration: z
            .number()
            .int()
            .min(1)
            .max(60)
            .optional()
            .describe('Seconds to add; checked against Flow’s "Extend Length" slider. Omit to keep what Flow shows'),
        output_dir: z.string(),
        auto_confirm: z.boolean().default(false),
        approval_token: z.string().optional().describe('The token a dry run of this exact extension returned'),
        resume: z.boolean().default(false),
        job_id: z.string().optional(),
    },
    output: {
        status: z.enum(['ready_for_confirmation', 'completed', 'already_exists', 'manual_required']),
        job_id: z.string(),
        scene_url: z.string(),
        scene_title: z.string().optional(),
        clip_index: z.number().describe('Index of the extension clip in the timeline'),
        media_id: z.string().optional(),
        file: z.string().optional(),
        clips: z.array(sceneClip),
        total_duration_s: z.number(),
        model: z.string().describe('The model Flow’s Extend mode showed ("" when it was not opened)'),
        hop_seconds: z.number().describe('Seconds the extension adds, as Flow showed it (0 when unknown)'),
        credit_estimate: z.number().nullable().optional(),
        credit_text: z.string().optional(),
        approval_token: z.string().optional(),
        approval_expires_at: z.string().optional(),
        automation_enabled: z.boolean().optional(),
        extend_mode_closed: z.boolean().optional().describe('Dry run: Extend mode was left again and nothing stayed typed'),
        manual_steps: z
            .array(z.string())
            .optional()
            .describe('MANUAL_SCENE_EXTENSION: what the user does in the Flow window'),
        elapsed_ms: z.number(),
        screenshot: z.string().optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    async run(ctx, args) {
        const started = Date.now();
        const shots = path.join(ctx.config.stateDir, 'screenshots');
        const approvals = approvalsFor(ctx);
        const automation = ctx.config.sceneExtendAutomation;
        const request = {
            tool: 'flow_scene_extend',
            scene_url: args.scene_url,
            prompt: args.prompt,
            after_clip_index: args.after_clip_index,
            duration: args.duration ?? null,
        };
        // Refused before the browser is touched: a paid call without the token of a matching dry run
        const approved = args.auto_confirm && automation && !args.resume
            ? approvals.check(args.approval_token, 'scene_extend', request)
            : undefined;
        const page = await openScene(ctx, args.scene_url);
        const before = await readTimeline(page);
        const title = await sceneTitle(page);
        const expected = args.after_clip_index + 1;
        const base = { scene_url: page.url(), ...(title ? { scene_title: title } : {}), automation_enabled: automation };
        const finish = (status, jobId, timeline, extra, mediaId, file) => ({
            status,
            job_id: jobId,
            clip_index: expected,
            ...(mediaId ? { media_id: mediaId } : {}),
            ...(file ? { file } : {}),
            clips: timeline.clips,
            total_duration_s: timeline.total_duration_s,
            elapsed_ms: Date.now() - started,
            ...extra,
            ...base,
        });
        if (args.after_clip_index >= before.clips.length) {
            throw new FlowError('CLIP_NOT_FOUND', `scene has ${before.clips.length} clip(s); no clip at index ${args.after_clip_index}`, { clips: before.clips });
        }
        const job = args.job_id
            ? ctx.jobs.get(args.job_id)
            : ctx.jobs.findLatest((j) => j.kind === 'scene_extend' && j.scene_url === args.scene_url && j.expected_clip_index === expected);
        // Resume, or a timeline that already holds the expected clip: nothing is generated, the clip is downloaded
        if (args.resume || before.clips.length > expected) {
            const added = Math.round((before.clips[expected]?.duration_s ?? 0) * 10) / 10;
            if (job && job.phase !== 'failed') {
                const out = await awaitExtension(ctx, page, expected, args.output_dir, job.job_id);
                const result = finish(args.resume ? 'completed' : 'already_exists', job.job_id, out.timeline, { model: job.model, hop_seconds: added }, out.media_id, out.file?.path);
                ctx.jobs.update(job.job_id, { phase: 'done', result });
                return result;
            }
            if (before.clips.length > expected) {
                // Extended outside this tool (by hand, as in MANUAL_SCENE_EXTENSION): the clip's own address downloads it
                const url = await clipMediaUrl(page, expected);
                let mediaId;
                let file;
                if (url) {
                    const attempt = await tryDownload(ctx.session.getContext(), `${url}=mm,22,15`, 'video', args.output_dir, 'scene');
                    if (attempt.outcome === 'ok') {
                        mediaId = attempt.file.media_id;
                        file = attempt.file.path;
                    }
                }
                return finish('already_exists', '', before, { model: '', hop_seconds: added }, mediaId, file);
            }
            throw new FlowError('GENERATION_TIMEOUT', 'no extension job to resume for this scene/clip', {
                reason: 'no_job',
                expected_clip_index: expected,
            });
        }
        if (args.after_clip_index !== before.clips.length - 1) {
            throw new FlowError('CLIP_NOT_FOUND', 'only the last clip can be extended', { clips: before.clips });
        }
        const steps = (p) => manualExtensionSteps({
            sceneUrl: page.url(),
            sceneTitle: title,
            clipNumber: before.clips.length,
            clipCount: before.clips.length,
            prompt: args.prompt,
            seconds: p.seconds,
            model: p.model,
            creditText: p.creditText,
        });
        // Paid call while automatic extension is disabled: touch nothing, hand the user the exact steps
        if (args.auto_confirm && !automation) {
            return {
                status: 'manual_required',
                job_id: '',
                clip_index: expected,
                clips: before.clips,
                total_duration_s: before.total_duration_s,
                model: '',
                hop_seconds: args.duration ?? 0,
                manual_steps: steps({ seconds: args.duration ?? null, model: '', creditText: '' }),
                elapsed_ms: Date.now() - started,
                ...base,
            };
        }
        // A preparation that fails part-way (a length Flow does not offer, say) must not leave Extend mode open
        const prepared = await startExtend(ctx, page, args.prompt, args.duration).catch(async (err) => {
            await cancelExtend(page).catch(() => undefined);
            throw err;
        });
        const info = { model: prepared.model, hop_seconds: prepared.seconds ?? 0 };
        if (!args.auto_confirm) {
            const screenshot = await takeScreenshot(page, shots, 'scene-extend-ready');
            const closed = await cancelExtend(page);
            const record = approvals.issue('scene_extend', request, {
                prompt: args.prompt,
                scene_url: args.scene_url,
                after_clip_index: args.after_clip_index,
                ...info,
                credit_estimate: prepared.credit_estimate,
            });
            return {
                status: 'ready_for_confirmation',
                job_id: '',
                clip_index: expected,
                clips: before.clips,
                total_duration_s: before.total_duration_s,
                elapsed_ms: Date.now() - started,
                ...(screenshot ? { screenshot } : {}),
                ...info,
                credit_estimate: prepared.credit_estimate,
                credit_text: prepared.credit_text,
                approval_token: record.token,
                approval_expires_at: record.expires_at,
                extend_mode_closed: closed,
                manual_steps: steps({ seconds: prepared.seconds, model: prepared.model, creditText: prepared.credit_text }),
                ...base,
            };
        }
        // ----- paid path (only with FLOW_MCP_SCENE_EXTEND_AUTOMATION on, and a valid token)
        const approvedCost = approved?.summary.credit_estimate;
        if (typeof approvedCost === 'number' &&
            prepared.credit_estimate !== null &&
            prepared.credit_estimate !== approvedCost) {
            await cancelExtend(page);
            throw new FlowError('APPROVAL_REQUIRED', `Flow now quotes ${prepared.credit_estimate} credits; ${approvedCost} were approved. Nothing was sent; run a new dry run`, { approved: approvedCost, now: prepared.credit_estimate });
        }
        const created = ctx.jobs.create({
            kind: 'scene_extend',
            phase: 'sending',
            project_url: args.scene_url.replace(/\/scenes?\/.*$/, ''),
            scene_url: args.scene_url,
            output_dir: args.output_dir,
            prompt: args.prompt,
            model: prepared.model,
            baseline_tiles: before.clips.length,
            expected_clip_index: expected,
        });
        if (args.approval_token)
            approvals.consume(args.approval_token);
        await sendExtend(ctx, page);
        ctx.jobs.update(created.job_id, { phase: 'sent' });
        const out = await awaitExtension(ctx, page, expected, args.output_dir, created.job_id);
        const result = finish('completed', created.job_id, out.timeline, info, out.media_id, out.file?.path);
        ctx.jobs.update(created.job_id, { phase: 'done', result });
        return result;
    },
});
//# sourceMappingURL=scene-extend.js.map