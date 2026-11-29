import { z } from 'zod';
import { agentConfirmation, generateMedia } from '../flow/composer.js';
import { generateDirect } from '../flow/direct.js';
import { VIDEO_MODEL_IDS } from '../flow/labels.js';
import { FlowError } from '../lib/errors.js';
import { defineTool } from '../server/tool.js';
export const verifiedSettings = z.object({
    model: z.string(),
    duration_s: z.number().nullable(),
    duration_control: z.string().describe('slider | buttons | none: the length control Flow shows for this model'),
    resolution: z.string().nullable(),
    ratio: z.string().nullable(),
    count: z.number().nullable(),
    video_type: z.string().nullable(),
});
export const generateOutput = {
    status: z.enum(['ready_for_confirmation', 'completed']),
    job_id: z.string().describe('Pass back with resume=true to pick up this generation after a restart'),
    files: z.array(z.string()).describe('Absolute paths of downloaded outputs'),
    media_ids: z.array(z.string()).describe('One per file: the 8-char digest that names it'),
    references_attached: z.number(),
    approval_text: z
        .string()
        .describe('Direct mode: Flow’s cost line ("Generating will use N credits"). Agent mode: the approval card text'),
    model: z.string(),
    ratio: z.string(),
    duration: z.number().optional(),
    elapsed_ms: z.number(),
    prompt: z
        .string()
        .describe('The exact text placed in the prompt box (agent mode: the instruction sent to the agent)'),
    screenshot: z.string().optional(),
    mode: z.enum(['direct', 'agent']).optional(),
    verified: verifiedSettings
        .optional()
        .describe('Direct mode: the settings as read back from Flow after they were set'),
    credit_estimate: z.number().nullable().optional().describe('Credits Flow says this generation will use'),
    credit_text: z.string().optional(),
    credits_balance: z.number().nullable().optional().describe('Account balance before the call'),
    credits_balance_after: z.number().nullable().optional().describe('Account balance after a paid generation'),
    approval_token: z
        .string()
        .optional()
        .describe('Returned by a dry run; pass it with auto_confirm=true to run exactly this request once'),
    approval_expires_at: z.string().optional(),
    composer_mode_before: z.string().optional(),
    composer_left: z.string().optional().describe('cleared | prepared | sent'),
    agent_confirmation: z
        .string()
        .optional()
        .describe('Agent mode: Flow’s "Confirm before generating" setting as found (always | never | unknown); never changed'),
    warnings: z.array(z.string()).optional(),
};
export const generateVideo = defineTool({
    name: 'flow_generate_video',
    title: 'Generate a video',
    description: 'Prepare, verify and (only with an approval token) generate one video in Flow, then download it. ' +
        'mode="direct" (default) drives Flow’s manual composer: model, length, resolution, ratio and count are set and read back, ' +
        'references are attached, and Flow’s own credit cost is returned. Call with auto_confirm=false first: nothing is sent, ' +
        'the composer is cleared again, and an approval_token is returned. auto_confirm=true spends credits and is refused unless ' +
        'it carries that token with an identical request (single use, 30 minutes). ' +
        'mode="agent" is the upstream Flow-agent path (no verified settings). resume=true only waits for / downloads an in-flight generation.',
    input: {
        prompt: z
            .string()
            .min(1)
            .describe('Direct mode: sent to the model verbatim. Agent mode: wrapped into an instruction'),
        mode: z.enum(['direct', 'agent']).default('direct'),
        model: z
            .enum(VIDEO_MODEL_IDS)
            .default('omni-1.2-flash')
            .describe('Must be listed in Flow’s model menu for this account, or the call fails with MODEL_NOT_AVAILABLE'),
        ratio: z.enum(['9:16', '16:9']).default('9:16'),
        duration: z
            .number()
            .int()
            .min(1)
            .max(60)
            .optional()
            .describe('Seconds. Checked against the live control: Omni 1.2 Flash takes 3–15 in whole seconds, Omni 1.1 Flash 4/6/8/10, ' +
            'Veo models have no length control (omit it). Out-of-range values are an error, never rounded'),
        resolution: z.enum(['360p', '720p']).optional().describe('Direct mode, models that show a resolution control'),
        count: z
            .number()
            .int()
            .min(1)
            .max(4)
            .default(1)
            .describe('Direct mode: outputs per generation (each one costs credits)'),
        start_frame: z
            .string()
            .optional()
            .describe('Direct mode: first-frame image. A local file path to upload, or "asset:<title>" for an image already in Flow'),
        end_frame: z.string().optional().describe('Direct mode: last-frame image, same forms as start_frame'),
        ingredients: z
            .array(z.string())
            .default([])
            .describe('Direct mode: references for Flow’s Ingredients video type (not combinable with frames). Local image/video paths, or ' +
            '"image:<title>", "video:<title>", "voice:<name>", "character:<name>", "avatar:<name>", "asset:<title>" for items already in Flow'),
        reference_images: z
            .array(z.string())
            .default([])
            .describe('Legacy. Agent mode: attached to the agent prompt. Direct mode: one image is used as start_frame'),
        project_url: z.url().describe('Project the video is generated in; outputs are saved to that project'),
        output_dir: z.string().describe('Local directory for the downloaded file (flow_<id8>_<job>.mp4)'),
        auto_confirm: z
            .boolean()
            .default(false)
            .describe('false = prepare, verify and report only (0 credits); true = send and wait (needs approval_token in direct mode)'),
        approval_token: z.string().optional().describe('The token a dry run of this exact request returned'),
        keep_prepared: z
            .boolean()
            .default(false)
            .describe('Direct-mode dry run: leave the prompt and references in the composer instead of clearing them'),
        resume: z.boolean().default(false),
        job_id: z
            .string()
            .optional()
            .describe('Job to resume; defaults to the latest in-flight job for project_url + output_dir'),
        edit_mode: z
            .boolean()
            .default(false)
            .describe('Agent mode only: edit the last video of the current agent session instead of generating a new one'),
    },
    output: generateOutput,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    async run(ctx, args) {
        if (args.mode === 'direct' && !args.resume) {
            if (args.edit_mode) {
                throw new FlowError('SETTING_NOT_AVAILABLE', 'edit_mode belongs to the agent composer; use mode="agent"', {});
            }
            let startFrame = args.start_frame;
            if (args.reference_images.length > 0) {
                if (args.reference_images.length > 1 || startFrame !== undefined) {
                    throw new FlowError('SETTING_NOT_AVAILABLE', 'direct mode takes start_frame / end_frame or ingredients; reference_images accepts a single image as start_frame only', {});
                }
                startFrame = args.reference_images[0];
            }
            return generateDirect(ctx, {
                prompt: args.prompt,
                model: args.model,
                ratio: args.ratio,
                duration: args.duration,
                resolution: args.resolution,
                count: args.count,
                startFrame,
                endFrame: args.end_frame,
                ingredients: args.ingredients,
                projectUrl: args.project_url,
                outputDir: args.output_dir,
                autoConfirm: args.auto_confirm,
                approvalToken: args.approval_token,
                keepPrepared: args.keep_prepared,
            });
        }
        const result = await generateMedia(ctx, {
            kind: 'video',
            prompt: args.prompt,
            model: args.model,
            ratio: args.ratio,
            duration: args.duration ?? 8,
            count: 1,
            referenceImages: args.reference_images,
            projectUrl: args.project_url,
            outputDir: args.output_dir,
            autoConfirm: args.auto_confirm,
            resume: args.resume,
            jobId: args.job_id,
            editMode: args.edit_mode,
        });
        return { ...result, mode: 'agent', agent_confirmation: agentConfirmation() };
    },
});
//# sourceMappingURL=generate-video.js.map