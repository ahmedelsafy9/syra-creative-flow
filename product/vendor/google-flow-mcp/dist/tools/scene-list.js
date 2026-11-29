import { z } from 'zod';
import { listScenes, openSceneCard, readTimeline } from '../flow/scene.js';
import { defineTool } from '../server/tool.js';
import { sceneClip } from './scene-add.js';
export const sceneList = defineTool({
    name: 'flow_scene_list',
    title: 'List (and optionally open) a project’s scenes',
    description: 'Open the project’s Scenes view and list its scenes, newest first. With open_title or open_index the scene is opened in ' +
        'Scene Builder and its URL and timeline are returned; this is how a scene created by hand, or one whose URL was lost, ' +
        'is found again. Costs no credits and changes nothing.',
    input: {
        project_url: z.url(),
        open_title: z.string().optional().describe('Exact title of the scene to open'),
        open_index: z.number().int().min(0).optional().describe('Position in the list of the scene to open (0 = newest)'),
    },
    output: {
        scenes: z.array(z.object({ index: z.number(), title: z.string(), clips: z.number().nullable() })),
        opened: z
            .object({
            scene_url: z.string(),
            scene_id: z.string(),
            title: z.string(),
            clips: z.array(sceneClip),
            total_duration_s: z.number(),
        })
            .optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    async run(ctx, args) {
        const { page, scenes } = await listScenes(ctx, args.project_url);
        if (args.open_title === undefined && args.open_index === undefined)
            return { scenes };
        const pick = args.open_title !== undefined ? { title: args.open_title } : { index: args.open_index ?? 0 };
        const scene = await openSceneCard(ctx, page, pick);
        const timeline = await readTimeline(page);
        const title = args.open_title ?? scenes[args.open_index ?? 0]?.title ?? '';
        return {
            scenes,
            opened: { ...scene, title, clips: timeline.clips, total_duration_s: timeline.total_duration_s },
        };
    },
});
//# sourceMappingURL=scene-list.js.map