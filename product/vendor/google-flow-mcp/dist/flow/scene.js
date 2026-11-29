import path from 'node:path';
import { takeScreenshot } from '../browser/screenshot.js';
import { FlowError } from '../lib/errors.js';
import { closeSettings, parseCredits, parseSeconds, setSliderSeconds } from './direct.js';
import { label } from './labels.js';
import { MEDIA_RE, mediaElements, mediaTileCentre, mediaTiles, tryDownload, } from './media.js';
import { ensureOnProject, ensureOnScene, parseFlowUrl } from './project.js';
import { bodyText, isVisible, sleep, waitStable } from './ui.js';
// Class names are compared as whole tokens: the clip being extended carries "has-extend-composing", which must
// not be mistaken for the "extend-composing" placeholder that follows it.
function classTokens(c) {
    return c.cls.split(/\s+/).filter(Boolean);
}
function isPlaceholder(c) {
    return classTokens(c).includes('extend-composing');
}
const RENDERING = new Set(['generating', 'pending', 'loading', 'processing', 'rendering']);
async function rawTimeline(page) {
    return page
        .evaluate(() => {
        const tl = document.querySelector('flow-scene-timeline');
        if (!tl)
            return { found: false, clips: [], units: [], total: null };
        const rect = (el) => {
            const r = el.getBoundingClientRect();
            return { x: r.x, y: r.y, w: r.width, h: r.height };
        };
        const clips = Array.from(tl.querySelectorAll('.timeline-contents > .clip')).map((c) => ({
            ...rect(c),
            cls: c.getAttribute('class') ?? '',
        }));
        const units = Array.from(tl.querySelectorAll('.time-unit')).map((u) => ({
            x: rect(u).x,
            w: rect(u).w,
            label: (u.querySelector('.time-label')?.textContent ?? '').trim(),
        }));
        // The transport shows "Total duration: mm:ss:ff"
        const leaves = Array.from(document.querySelectorAll('flow-playback-control *'))
            .filter((e) => e.children.length === 0)
            .map((e) => (e.textContent ?? '').trim());
        const at = leaves.findIndex((t) => /^Total duration/i.test(t));
        const total = at >= 0 ? (leaves.slice(at + 1).find((t) => /^\d\d:\d\d:\d\d$/.test(t)) ?? null) : null;
        return { found: true, clips, units, total };
    })
        .catch(() => ({ found: false, clips: [], units: [], total: null }));
}
// Pixels per second from the ruler: each unit ends at its label's time, so a unit's width over the gap
// between its label and the previous one is the scale. The median ignores the narrow lead-in unit.
export function pixelsPerSecond(units) {
    const scales = [];
    for (let i = 1; i < units.length; i++) {
        const a = Number(units[i - 1]?.label);
        const b = Number(units[i]?.label);
        const w = units[i]?.w ?? 0;
        if (Number.isFinite(a) && Number.isFinite(b) && b > a && w > 0)
            scales.push(w / (b - a));
    }
    if (scales.length === 0)
        return null;
    scales.sort((x, y) => x - y);
    return scales[Math.floor(scales.length / 2)] ?? null;
}
export function toTimeline(raw) {
    const real = raw.clips.filter((c) => !isPlaceholder(c));
    const scale = pixelsPerSecond(raw.units);
    let total = 0;
    if (raw.total) {
        const [mm = '0', ss = '0', ff = '0'] = raw.total.split(':');
        total = Number(mm) * 60 + Number(ss) + Number(ff) / 24;
    }
    const widthSum = real.reduce((s, c) => s + c.w, 0);
    // Without a readable ruler the clips share the transport's total in proportion to their widths
    const pps = scale ?? (total > 0 && widthSum > 0 ? widthSum / total : null);
    const clips = real.map((c, index) => ({ index, duration_s: pps ? Math.round((c.w / pps) * 10) / 10 : 0 }));
    const sum = Math.round(clips.reduce((s, c) => s + c.duration_s, 0) * 10) / 10;
    return {
        clips,
        total_duration_s: total > 0 && !raw.clips.some(isPlaceholder) ? Math.round(total * 10) / 10 : sum,
        generating: real.some((c) => classTokens(c).some((k) => RENDERING.has(k))),
        composing: raw.clips.some((c) => isPlaceholder(c)),
    };
}
// The timeline renders after the rest of the scene view; give it up to 15 s before reporting an empty scene
export async function readTimeline(page) {
    let raw = await rawTimeline(page);
    for (let i = 0; i < 10 && raw.clips.length === 0; i++) {
        await sleep(1500);
        raw = await rawTimeline(page);
    }
    return toTimeline(raw);
}
export async function sceneTitle(page) {
    return ((await page
        .locator('flow-scene-builder [role="heading"]')
        .first()
        .getAttribute('aria-label')
        .catch(() => null)) ?? '');
}
// The canvas shows the selected clip's poster; its address downloads that clip
async function selectedClipUrl(page) {
    const poster = await page
        .locator('flow-scene-editor-canvas img.poster-image')
        .first()
        .evaluate((el) => el.currentSrc || el.src)
        .catch(() => '');
    const m = MEDIA_RE.exec(poster);
    if (m?.[1])
        return `https://flow.google.com/asb/${m[1]}`;
    // Older layout: a tall thumbnail in a right-hand panel
    const els = await mediaElements(page);
    const vw = await page.evaluate(() => window.innerWidth).catch(() => 1920);
    return els.filter((e) => e.x > vw * 0.75 && e.h >= 120 && e.w >= 60).sort((a, b) => b.h - a.h)[0]?.url;
}
export async function clipMediaUrl(page, index) {
    const raw = await rawTimeline(page);
    const block = raw.clips.filter((c) => !isPlaceholder(c))[index];
    if (!block)
        return undefined;
    await page.mouse.click(block.x + Math.min(40, block.w / 2), block.y + block.h / 2);
    await sleep(800);
    return selectedClipUrl(page);
}
// Grid tiles have no stable id of their own, so a media id (the digest of a file this server downloaded)
// is resolved through the job record that produced it: it remembers the title Flow gave the tile.
function findVideoTile(ctx, tiles, ref) {
    const videos = tiles.filter((t) => t.kind === 'video');
    const byTitle = videos.find((t) => t.title === ref);
    if (byTitle)
        return byTitle;
    const title = ctx.jobs
        .list()
        .flatMap((j) => j.outputs ?? [])
        .find((o) => o.media_id === ref)?.title;
    return title ? videos.find((t) => t.title === title) : undefined;
}
function currentScene(page) {
    const loc = parseFlowUrl(page.url());
    if (!loc?.sceneId)
        throw new FlowError('SCENE_NOT_FOUND', `not on a scene view: ${page.url()}`);
    return { scene_url: page.url(), scene_id: loc.sceneId };
}
// The project's left rail: buttons are matched by their icon ligature, which does not change with the UI language
async function railClick(page, icon) {
    const b = page
        .locator('mat-nav-list[aria-label="Project navigation"] button, flow-project-shell mat-nav-list button')
        .filter({ hasText: new RegExp(`^\\s*${icon}\\b`) })
        .first();
    if (!(await isVisible(b)))
        return false;
    await b.click();
    await sleep(2000);
    return true;
}
async function sceneCards(page) {
    return page
        .evaluate(() => Array.from(document.querySelectorAll('flow-grid-tile-container'))
        .filter((c) => c.querySelector('flow-scene-tile'))
        .map((c, index) => {
        const n = Number((c.querySelector('.counts-container')?.textContent ?? '').replace(/\D/g, ''));
        return {
            index,
            title: c.getAttribute('aria-label') ?? (c.querySelector('.title')?.textContent ?? '').trim(),
            clips: Number.isFinite(n) && n > 0 ? n : null,
        };
    }))
        .catch(() => []);
}
// Every scene of a project, newest first, read from the Scenes view of the project grid
export async function listScenes(ctx, projectUrl) {
    const page = await ctx.session.ensureConnected();
    await ensureOnProject(page, projectUrl, ctx.log);
    if (!(await railClick(page, 'movie'))) {
        throw new FlowError('UI_NOT_FOUND', 'the project\'s "Scenes" view button was not found', {}, await takeScreenshot(page, path.join(ctx.config.stateDir, 'screenshots'), 'no-scenes-nav'));
    }
    await waitStable(async () => (await sceneCards(page)).length, 2, 800, 8);
    return { page, scenes: await sceneCards(page) };
}
// Opens a scene card from the Scenes view. The click lands in the upper third of the card: the lower part is a
// scrubber that swallows clicks, which is why a centre click from "All media" did not navigate (2026-11-15).
export async function openSceneCard(ctx, page, pick) {
    const shots = path.join(ctx.config.stateDir, 'screenshots');
    const scenes = await sceneCards(page);
    const target = pick.title !== undefined ? scenes.find((s) => s.title === pick.title) : scenes[pick.index ?? 0];
    if (!target) {
        throw new FlowError('SCENE_NOT_FOUND', 'no such scene in this project', {
            wanted: pick,
            scenes: scenes.map((s) => s.title),
        });
    }
    const card = page
        .locator('flow-grid-tile-container')
        .filter({ has: page.locator('flow-scene-tile') })
        .nth(target.index);
    await card.scrollIntoViewIfNeeded().catch(() => undefined);
    const box = await card.boundingBox();
    if (!box)
        throw new FlowError('SCENE_NOT_FOUND', 'scene card is not laid out', { title: target.title });
    await card.click({ position: { x: Math.round(box.width / 2), y: Math.round(box.height / 3) } });
    try {
        await page.waitForURL(/\/scenes?\/[0-9a-fA-F-]{36}/, { timeout: 20_000 });
    }
    catch {
        throw new FlowError('SCENE_NOT_FOUND', 'opening the scene card did not navigate to a scene URL', { url: page.url(), title: target.title }, await takeScreenshot(page, shots, 'scene-open-no-nav'));
    }
    await sleep(4000);
    return currentScene(page);
}
// Tile "⋮" → Add to scene → New scene, then open the scene that was just created
export async function createSceneFromMedia(ctx, projectUrl, mediaId) {
    const page = await ctx.session.ensureConnected();
    const shots = path.join(ctx.config.stateDir, 'screenshots');
    await ensureOnProject(page, projectUrl, ctx.log);
    // Video tiles render a few seconds after the image ones; looking the id up too early reports it missing
    await waitStable(async () => (await mediaTiles(page)).length);
    const tiles = await mediaTiles(page);
    const tile = findVideoTile(ctx, tiles, mediaId);
    const centre = tile ? await mediaTileCentre(page, tile.url) : null;
    if (!centre) {
        throw new FlowError('CLIP_NOT_FOUND', `media ${mediaId} is not in the project grid`, {
            media_id: mediaId,
            video_titles: tiles.filter((t) => t.kind === 'video').map((t) => t.title),
        });
    }
    await page.mouse.move(centre.x, centre.y);
    await sleep(800);
    const menuButton = await tileMenuButton(page, centre);
    if (!menuButton) {
        throw new FlowError('UI_NOT_FOUND', 'tile menu (more_vert) did not appear on hover', {}, await takeScreenshot(page, shots, 'scene-add-no-menu'));
    }
    await page.mouse.click(menuButton.x, menuButton.y);
    await sleep(800);
    const addItem = page
        .locator('[role="menuitem"]')
        .filter({ hasText: label('sceneAdd') })
        .first();
    if (!(await isVisible(addItem))) {
        throw new FlowError('UI_NOT_FOUND', 'menu item "Add to scene" not found', { menu: await menuTexts(page) }, await takeScreenshot(page, shots, 'scene-add-no-item'));
    }
    await addItem.click();
    await sleep(800);
    const createItem = page
        .locator('[role="menuitem"]')
        .filter({ hasText: label('sceneNew') })
        .first();
    if (!(await isVisible(createItem))) {
        throw new FlowError('UI_NOT_FOUND', 'submenu item "New scene" not found', { menu: await menuTexts(page) }, await takeScreenshot(page, shots, 'scene-add-no-create'));
    }
    await createItem.click();
    await sleep(2500);
    // Flow confirms with a toast that links straight to the new scene; the Scenes view is the fallback
    const toast = page.getByText(/Switch to Scene\s?Builder/i).first();
    if (await isVisible(toast)) {
        await toast.click().catch(() => undefined);
        const ok = await page
            .waitForURL(/\/scenes?\/[0-9a-fA-F-]{36}/, { timeout: 15_000 })
            .then(() => true)
            .catch(() => false);
        if (ok) {
            await sleep(4000);
            return currentScene(page);
        }
    }
    const { scenes } = await listScenes(ctx, projectUrl);
    if (scenes.length === 0) {
        throw new FlowError('SCENE_NOT_FOUND', 'the new scene did not appear in the Scenes view', {}, await takeScreenshot(page, shots, 'scene-add-no-card'));
    }
    return openSceneCard(ctx, page, { index: 0 });
}
// The tile's own "⋮" appears on hover inside the tile rectangle; the project header has look-alike more_vert
// buttons a few pixels above the first grid row, so anything outside the rectangle is rejected
async function tileMenuButton(page, tile) {
    const buttons = page.locator('button').filter({ hasText: /more_vert/ });
    const n = await buttons.count();
    for (let i = 0; i < n; i++) {
        const box = await buttons
            .nth(i)
            .boundingBox()
            .catch(() => null);
        if (!box)
            continue;
        const cx = box.x + box.width / 2;
        const cy = box.y + box.height / 2;
        const inside = cx >= tile.left && cx <= tile.left + tile.width && cy >= tile.top && cy <= tile.top + tile.height;
        if (inside)
            return { x: cx, y: cy };
    }
    return null;
}
async function menuTexts(page) {
    return page
        .locator('[role="menuitem"]')
        .allInnerTexts()
        .catch(() => []);
}
const BOX = '.base-prompt-box';
const EXIT_EXTEND = 'button[aria-label="Exit extend mode"]';
async function extendSeconds(page) {
    return parseSeconds((await page
        .locator(`${BOX} button[aria-label="Settings trigger"]`)
        .first()
        .innerText()
        .catch(() => '')).replace(/\s+/g, ' '));
}
// "+" after the last clip → Extend → set the length → type the prompt. Sends nothing.
export async function startExtend(ctx, page, prompt, seconds) {
    const shots = path.join(ctx.config.stateDir, 'screenshots');
    const exit = page.locator(EXIT_EXTEND).first();
    if (!(await isVisible(exit))) {
        const plus = page
            .locator('flow-scene-timeline button[aria-label="Add clip"], button[aria-label="Add clip"]')
            .last();
        try {
            await plus.click({ timeout: 8000 });
        }
        catch {
            // The "+" belongs to the selected clip: select the last one, then try again
            const raw = await rawTimeline(page);
            const last = raw.clips[raw.clips.length - 1];
            if (last)
                await page.mouse.click(last.x + last.w / 2, last.y + last.h / 2);
            await sleep(600);
            await plus.click({ timeout: 8000 }).catch(async () => {
                throw new FlowError('UI_NOT_FOUND', 'timeline "+" (Add clip) button not found', {}, await takeScreenshot(page, shots, 'scene-extend-no-plus'));
            });
        }
        await sleep(800);
        const extendItem = page
            .locator('[role="menuitem"]')
            .filter({ hasText: label('sceneExtend') })
            .first();
        if (!(await isVisible(extendItem))) {
            const menu = await menuTexts(page);
            throw new FlowError('UI_NOT_FOUND', 'menu item "Extend" not found', { menu }, await takeScreenshot(page, shots, 'scene-extend-no-item'));
        }
        await extendItem.click();
        await exit.waitFor({ state: 'visible', timeout: 10_000 }).catch(async () => {
            throw new FlowError('UI_NOT_FOUND', 'Extend mode did not open (no "Exit extend mode" chip)', {}, await takeScreenshot(page, shots, 'scene-extend-no-mode'));
        });
        await sleep(800);
    }
    const model = (await page
        .locator(`${BOX} .model-chip span`)
        .last()
        .innerText()
        .catch(() => '')).trim();
    // Length and credit cost live in the popover behind the length chip
    let credit = '';
    const trigger = page.locator(`${BOX} button[aria-label="Settings trigger"]`).first();
    if (await isVisible(trigger)) {
        await trigger.click();
        const panel = page.locator('flow-prompt-box-settings').first();
        await panel.waitFor({ state: 'visible', timeout: 8000 }).catch(() => undefined);
        if (await isVisible(panel)) {
            if (seconds !== undefined) {
                const slider = panel.locator('input[type="range"]').first();
                if (!(await isVisible(slider))) {
                    await closeSettings(page);
                    throw new FlowError('SETTING_NOT_AVAILABLE', 'Extend shows no length control', { requested: seconds });
                }
                const range = await slider.evaluate((e) => ({
                    min: Number(e.min),
                    max: Number(e.max),
                    value: Number(e.value),
                }));
                const now = await extendSeconds(page);
                if (now !== null) {
                    const lo = now - (range.value - range.min);
                    const hi = lo + (range.max - range.min);
                    if (!Number.isInteger(seconds) || seconds < lo || seconds > hi) {
                        await closeSettings(page);
                        throw new FlowError('SETTING_NOT_AVAILABLE', `Extend takes ${lo}–${hi} s here; ${seconds} s is outside that`, {
                            requested: seconds,
                            min: lo,
                            max: hi,
                        });
                    }
                }
                await setSliderSeconds(page, slider, seconds, () => extendSeconds(page));
            }
            credit = (await panel
                .locator('flow-credit-cost-label')
                .first()
                .innerText()
                .catch(() => ''))
                .replace(/\s+/g, ' ')
                .trim();
            // Safe here and only here: the popover is open, so Escape closes it and nothing else
            await closeSettings(page);
        }
    }
    const input = page.locator(`${BOX} [role="textbox"]`).first();
    if (!(await isVisible(input))) {
        throw new FlowError('UI_NOT_FOUND', 'extend prompt box not found', {}, await takeScreenshot(page, shots, 'scene-extend-no-box'));
    }
    await input.click();
    await input.fill(prompt);
    await sleep(500);
    return { model, seconds: await extendSeconds(page), credit_estimate: parseCredits(credit), credit_text: credit };
}
// Empties the prompt and leaves Extend mode through its own chip (Escape would leave the scene editor)
export async function cancelExtend(page) {
    await closeSettings(page);
    const exit = page.locator(EXIT_EXTEND).first();
    if (!(await isVisible(exit)))
        return true;
    const input = page.locator(`${BOX} [role="textbox"]`).first();
    if (await isVisible(input)) {
        await input.click().catch(() => undefined);
        await input.fill('').catch(() => undefined);
    }
    await exit.click();
    await exit.waitFor({ state: 'hidden', timeout: 8000 }).catch(() => undefined);
    await sleep(500);
    return !(await isVisible(exit));
}
export async function sendExtend(ctx, page) {
    const shots = path.join(ctx.config.stateDir, 'screenshots');
    const send = page.locator(`${BOX} button[aria-label="Start generation"]`).first();
    if (!(await send.isEnabled().catch(() => false))) {
        throw new FlowError('SEND_FAILED', 'extend send button is not enabled', {}, await takeScreenshot(page, shots, 'scene-extend-send-disabled'));
    }
    // One click only: an extension that cannot be confirmed is reported, not retried
    await send.click();
    await sleep(3000);
}
// "Done" is: the timeline holds more real clips than before, none of them still rendering, and the new last
// clip downloads as video. Not exercised against the current UI (it needs a paid extension), which is why the
// paid path stays behind FLOW_MCP_SCENE_EXTEND_AUTOMATION.
export async function awaitExtension(ctx, page, clipsBefore, outputDir, jobId) {
    const started = Date.now();
    const shots = path.join(ctx.config.stateDir, 'screenshots');
    const bodyBefore = await bodyText(page);
    let first = true;
    while (Date.now() - started < ctx.config.generationTimeoutMs) {
        if (!first)
            await sleep(ctx.config.pollIntervalMs);
        first = false;
        const fresh = await bodyText(page);
        if (fresh.length > bodyBefore.length && label('policyBlocked').test(fresh.slice(bodyBefore.length - 200))) {
            throw new FlowError('POLICY_BLOCKED', 'extension refused as a possible policy violation', {}, await takeScreenshot(page, shots, 'scene-extend-policy'));
        }
        const timeline = toTimeline(await rawTimeline(page));
        if (timeline.clips.length <= clipsBefore || timeline.generating || timeline.composing)
            continue;
        const url = await clipMediaUrl(page, timeline.clips.length - 1);
        if (!url)
            continue;
        const attempt = await tryDownload(ctx.session.getContext(), `${url}=mm,22,15`, 'video', outputDir, jobId);
        if (attempt.outcome === 'ok') {
            return {
                timeline: await readTimeline(page),
                media_id: attempt.file.media_id,
                file: attempt.file,
                elapsed_ms: Date.now() - started,
            };
        }
    }
    throw new FlowError('GENERATION_TIMEOUT', `extension did not finish within ${Math.round(ctx.config.generationTimeoutMs / 1000)}s`, { clips_before: clipsBefore }, await takeScreenshot(page, shots, 'scene-extend-timeout'));
}
export async function openScene(ctx, sceneUrl) {
    const page = await ctx.session.ensureConnected();
    await ensureOnScene(page, sceneUrl, ctx.log);
    return page;
}
// MANUAL_SCENE_EXTENSION: the exact clicks for a person to make, in Flow's own wording, when the server is not
// allowed to send the extension itself.
export function manualExtensionSteps(o) {
    const length = o.seconds !== null ? `${o.seconds} s` : 'the length you approved';
    return [
        `Open the scene in the Flow browser window: ${o.sceneUrl}` +
            (o.sceneTitle ? ` (project → left menu "Scenes" → card "${o.sceneTitle}", click its picture)` : ''),
        `In the timeline at the bottom, click clip ${o.clipNumber} of ${o.clipCount} (the last one) so it is highlighted.`,
        'Click the round "+" button at the right end of that clip ("Add clip"), then choose "Extend".',
        `The prompt box now reads "What happens next?" and shows an "Extend" chip${o.model ? ` and the model "${o.model}"` : ''}. ` +
            `Click the length chip to its left and drag "Extend Length" to ${length}.` +
            (o.creditText ? ` The popover should read "${o.creditText}"; stop if it shows a different cost.` : ''),
        `Paste this prompt exactly:\n${o.prompt}`,
        'Click the arrow button (Start generation). This is the step that spends credits.',
        'Wait until the new clip replaces the placeholder at the end of the timeline, then tell Claude "extension done".',
        'To back out instead, click the "Extend ✕" chip. Do not press Escape: it leaves the scene editor.',
    ];
}
//# sourceMappingURL=scene.js.map