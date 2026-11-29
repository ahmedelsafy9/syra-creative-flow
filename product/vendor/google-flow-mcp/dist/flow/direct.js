import fs from 'node:fs';
import path from 'node:path';
import { takeScreenshot } from '../browser/screenshot.js';
import { FlowError } from '../lib/errors.js';
import { approvalsFor } from './approval.js';
import { awaitOutputs, baselineTop, tileCount } from './composer.js';
import { VIDEO_MODELS, matchVideoModel } from './labels.js';
import { mediaTiles } from './media.js';
import { ensureOnProject } from './project.js';
import { bodyText, isVisible, sleep, waitStable } from './ui.js';
// fvd fork — Flow's MANUAL composer (the project's default prompt box), verified live 2026-11-15 (English UI).
//
//   .base-prompt-box
//     flow-ingredient-bar        Start / End frame chips (Video type = Frames)
//     button "Add ingredients…"  one "+" for images, videos, voices, characters (Video type = Ingredients)
//     [role=textbox]             the prompt, sent verbatim
//     button.agent-mode-chip     aria-pressed=true means the Flow agent composer is active instead
//     button "Settings trigger"  summary "Video · 720p · 5s · 16:9 · x1"; opens flow-prompt-box-settings
//     button "Start generation"  the only control that spends credits
//
//   flow-prompt-box-settings
//     flow-toggles[aria-label]   Mode, Video type, Aspect ratio, Video resolution, Video duration, Output count
//     button "Select model family"
//     input[type=range] "Length" Omni 1.2 only: 0..12 in steps of 1 = 3..15 seconds
//     flow-credit-cost-label     "Generating will use N credits"
//
// Unlike the agent composer, every setting is an explicit control that can be read back, there is no agent in
// between to reinterpret the prompt, and Flow states the credit cost before anything is sent.
const BOX = '.base-prompt-box';
const PANEL = 'flow-prompt-box-settings';
const PICKER = 'flow-add-menu-popover-content';
// ---------- pure helpers (unit tested) ----------
// "5 Sec", "5s", "Video · 720p · 15s x1" → seconds
export function parseSeconds(text) {
    const m = /(?:^|[^\dA-Za-z])(\d{1,3})\s*(?:sec(?:onds?)?|s)(?![A-Za-z])/i.exec(` ${text}`);
    return m?.[1] ? Number(m[1]) : null;
}
// "Generating will use 15 credits" → 15
export function parseCredits(text) {
    const m = /(\d[\d,.]*)\s*(?:Google\s+Flow\s+)?credits?/i.exec(text);
    return m?.[1] ? Number(m[1].replace(/[,.](?=\d{3}\b)/g, '')) : null;
}
// A slider reports a position, not seconds: the bounds in seconds follow from one known (position, seconds) pair
export function sliderBounds(slider, seconds) {
    const step = slider.step > 0 ? slider.step : 1;
    const min = seconds - (slider.value - slider.min) / step;
    return { min, max: min + (slider.max - slider.min) / step };
}
// The tab of Flow's asset picker each reference category lives in ('' = whatever tab opens first)
export const PICKER_TAB = {
    file: '',
    asset: '',
    image: 'Images',
    video: 'Videos',
    voice: 'Voices',
    character: 'Characters',
    avatar: 'Avatars',
    upload: 'Uploads',
};
// "asset:keyframe.jpg", "video:Man speaking in studio", "voice:Achird" pick something already in Flow;
// anything else is a local file path to upload. A Windows drive letter ("C:\…") is not a category.
export function parseRef(raw) {
    const m = /^(asset|image|video|voice|character|avatar|upload):(.+)$/i.exec(raw.trim());
    if (m?.[1] && m[2])
        return { raw, category: m[1].toLowerCase(), title: m[2].trim() };
    return { raw, category: 'file', title: raw.trim() };
}
// ---------- composer state ----------
function trigger(page) {
    return page.locator(`${BOX} button[aria-label="Settings trigger"]`).first();
}
function panel(page) {
    return page.locator(PANEL).first();
}
function promptInput(page) {
    return page.locator(`${BOX} [role="textbox"]`).first();
}
function generateButton(page) {
    return page.locator(`${BOX} button[aria-label="Start generation"]`).first();
}
export async function summaryText(page) {
    return (await trigger(page)
        .innerText()
        .catch(() => ''))
        .replace(/\s+/g, ' ')
        .trim();
}
// Leaves Agent mode if it is on, so the manual composer with its explicit settings is in front.
// Returns which composer was active before, so the caller can report it.
export async function ensureDirectComposer(ctx, page) {
    // The prompt box renders a moment after the grid; deciding before it exists would misreport the mode
    await page
        .locator(BOX)
        .first()
        .waitFor({ state: 'visible', timeout: 15_000 })
        .catch(() => undefined);
    await sleep(300);
    if (await isVisible(trigger(page)))
        return 'direct';
    // Agent chat panel docked on the right: its header has "Start new session" and a Close button
    if (await isVisible(page.locator('button[aria-label="Start new session"]').first())) {
        const closes = page.locator('button[aria-label="Close"]');
        const n = await closes.count();
        let best = null;
        for (let i = 0; i < n; i++) {
            const b = await closes
                .nth(i)
                .boundingBox()
                .catch(() => null);
            if (b && (!best || b.x > best.x))
                best = { i, x: b.x };
        }
        if (best) {
            await closes.nth(best.i).click();
            await sleep(1500);
        }
    }
    const chip = page.locator(`${BOX} button.agent-mode-chip`).first();
    if ((await isVisible(chip)) && (await chip.getAttribute('aria-pressed')) === 'true') {
        await chip.click();
        await sleep(1500);
    }
    if (!(await isVisible(trigger(page)))) {
        throw new FlowError('UI_NOT_FOUND', 'manual composer (its "Settings trigger" button) not found on the project page', {}, await takeScreenshot(page, path.join(ctx.config.stateDir, 'screenshots'), 'no-direct-composer'));
    }
    ctx.log.info('switched the composer from Agent mode to the manual composer');
    return 'agent';
}
export async function openSettings(page) {
    if (await isVisible(panel(page)))
        return;
    await trigger(page).click({ timeout: 10_000 });
    await panel(page).waitFor({ state: 'visible', timeout: 10_000 });
    await sleep(400);
}
// Escape closes the popover only while it is open; on the scene view a stray Escape leaves the editor altogether
export async function closeSettings(page) {
    if (!(await isVisible(panel(page))))
        return;
    await page.keyboard.press('Escape');
    await panel(page)
        .waitFor({ state: 'hidden', timeout: 5000 })
        .catch(() => undefined);
    await sleep(200);
}
async function rawSettings(page) {
    return page
        .evaluate((sel) => {
        const root = document.querySelector(sel);
        if (!root)
            return null;
        const groups = {};
        for (const g of root.querySelectorAll('flow-toggles')) {
            groups[g.getAttribute('aria-label') ?? ''] = Array.from(g.querySelectorAll('button[role="radio"]')).map((b) => ({
                text: (b.querySelector('.toggle-text')?.textContent ?? b.textContent ?? '').trim(),
                checked: b.getAttribute('aria-checked') === 'true',
            }));
        }
        const trig = root.querySelector('button[aria-label="Select model family"] .model-select-trigger-content');
        const model = trig
            ? Array.from(trig.childNodes)
                .filter((n) => n.nodeType === 3)
                .map((n) => (n.textContent ?? '').trim())
                .join(' ')
                .trim()
            : null;
        const range = root.querySelector('input[type="range"]');
        const leaf = Array.from(root.querySelectorAll('*'))
            .filter((e) => e.children.length === 0)
            .map((e) => (e.textContent ?? '').trim())
            .filter(Boolean);
        return {
            groups,
            model,
            slider: range
                ? {
                    label: range.getAttribute('aria-label') ?? '',
                    min: Number(range.min),
                    max: Number(range.max),
                    step: Number(range.step || 1),
                    value: Number(range.value),
                }
                : null,
            leaf,
            credit: (root.querySelector('flow-credit-cost-label')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
        };
    }, PANEL)
        .catch(() => null);
}
// Reads every control of the open settings popover. Nothing here is assumed: a control that is not in the
// popover is reported as absent (empty list / kind "none"), which is how per-model differences show up.
export async function readSettings(page) {
    await openSettings(page);
    const raw = await rawSettings(page);
    const summary = await summaryText(page);
    if (!raw)
        throw new FlowError('UI_NOT_FOUND', 'composer settings popover did not open', { summary });
    const group = (name) => raw.groups[name] ?? [];
    const checked = (name) => group(name).find((o) => o.checked)?.text ?? null;
    const texts = (name) => group(name).map((o) => o.text);
    let duration = { kind: 'none', seconds: parseSeconds(summary), min: null, max: null, options: [] };
    const buttons = group('Video duration');
    if (raw.slider) {
        // The value label beside the slider ("5 Sec") is the only place the popover states seconds
        const labelled = raw.leaf.map(parseSeconds).find((s) => s !== null) ?? parseSeconds(summary);
        if (labelled !== null) {
            const b = sliderBounds(raw.slider, labelled);
            duration = { kind: 'slider', seconds: labelled, min: b.min, max: b.max, options: [] };
        }
        else {
            duration = { kind: 'slider', seconds: null, min: null, max: null, options: [] };
        }
    }
    else if (buttons.length > 0) {
        const options = buttons.map((o) => parseSeconds(o.text)).filter((s) => s !== null);
        const sel = buttons.find((o) => o.checked);
        duration = {
            kind: 'buttons',
            seconds: sel ? parseSeconds(sel.text) : null,
            min: options.length ? Math.min(...options) : null,
            max: options.length ? Math.max(...options) : null,
            options,
        };
    }
    const count = checked('Output count');
    return {
        mode: checked('Mode'),
        video_type: checked('Video type'),
        video_types: texts('Video type'),
        ratio: checked('Aspect ratio'),
        ratios: texts('Aspect ratio'),
        model: raw.model,
        resolution: checked('Video resolution'),
        resolutions: texts('Video resolution'),
        duration,
        count: count ? Number(count.replace(/\D/g, '')) : null,
        counts: texts('Output count').map((t) => Number(t.replace(/\D/g, ''))),
        credit_estimate: parseCredits(raw.credit),
        credit_text: raw.credit,
        summary,
    };
}
async function openModelMenu(page) {
    await openSettings(page);
    await page.locator(`${PANEL} button[aria-label="Select model family"]`).click({ timeout: 10_000 });
    await page.locator('[role="menuitem"]').first().waitFor({ state: 'visible', timeout: 10_000 });
    await sleep(300);
    return page.evaluate(() => Array.from(document.querySelectorAll('[role="menuitem"]')).map((m) => {
        const lines = m.innerText
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean);
        return { name: lines[0] ?? '', note: lines.slice(1).join(' ') };
    }));
}
async function closeModelMenu(page, current) {
    if ((await page.locator('[role="menuitem"]').count()) === 0)
        return;
    await page.keyboard.press('Escape');
    await sleep(500);
    // Escape has been seen to leave the menu open; re-selecting the current model closes it without changing anything
    if ((await page.locator('[role="menuitem"]').count()) > 0 && current) {
        const items = await page.locator('[role="menuitem"]').allInnerTexts();
        const i = items.findIndex((t) => (t.split('\n')[0] ?? '').trim() === current);
        if (i >= 0)
            await page.locator('[role="menuitem"]').nth(i).click();
        await sleep(500);
    }
}
// The models Flow's own menu lists for this account, with any note Flow attaches ("Leaving Dec 5")
export async function listModels(page) {
    const current = (await rawSettings(page))?.model ?? null;
    const models = await openModelMenu(page);
    await closeModelMenu(page, current);
    await openSettings(page);
    return models;
}
// Selects the requested model by its exact menu entry. An entry that is not there is an error listing what is:
// nothing is ever selected "instead".
export async function selectModel(page, id) {
    await openSettings(page);
    const current = (await rawSettings(page))?.model ?? '';
    if (matchVideoModel(id, current))
        return current;
    const models = await openModelMenu(page);
    const index = models.findIndex((m) => matchVideoModel(id, m.name));
    if (index < 0) {
        await closeModelMenu(page, current);
        throw new FlowError('MODEL_NOT_AVAILABLE', `Flow does not list "${VIDEO_MODELS[id]}" for this account; no other model was selected`, { requested: id, requested_label: VIDEO_MODELS[id], available: models });
    }
    await page.locator('[role="menuitem"]').nth(index).click();
    await sleep(1200);
    await openSettings(page);
    const now = (await rawSettings(page))?.model ?? '';
    if (!matchVideoModel(id, now)) {
        throw new FlowError('SETTINGS_NOT_VERIFIED', `selected "${VIDEO_MODELS[id]}" but Flow shows "${now}"`, {
            requested: id,
            shown: now,
        });
    }
    return now;
}
// Picks one option of a toggle group by its exact visible text and confirms Flow marked it as chosen
export async function pickToggle(page, groupLabel, text) {
    await openSettings(page);
    const buttons = page.locator(`${PANEL} flow-toggles[aria-label="${groupLabel}"] button[role="radio"]`);
    const options = await buttons.evaluateAll((els) => els.map((b) => ({
        text: (b.querySelector('.toggle-text')?.textContent ?? b.textContent ?? '').trim(),
        checked: b.getAttribute('aria-checked') === 'true',
        disabled: b.disabled,
    })));
    const index = options.findIndex((o) => o.text === text);
    const option = options[index];
    if (!option) {
        throw new FlowError('SETTING_NOT_AVAILABLE', options.length === 0
            ? `Flow shows no "${groupLabel}" control for the selected model`
            : `"${groupLabel}" has no option "${text}"`, { setting: groupLabel, requested: text, available: options.map((o) => o.text) });
    }
    if (option.checked)
        return;
    if (option.disabled) {
        throw new FlowError('SETTING_NOT_AVAILABLE', `"${groupLabel}: ${text}" is disabled in Flow`, {
            setting: groupLabel,
            requested: text,
        });
    }
    await buttons.nth(index).click();
    await sleep(500);
    await openSettings(page);
    if ((await buttons.nth(index).getAttribute('aria-checked')) !== 'true') {
        throw new FlowError('SETTINGS_NOT_VERIFIED', `clicked "${groupLabel}: ${text}" but Flow did not mark it selected`, {
            setting: groupLabel,
            requested: text,
        });
    }
}
// Moves a range input with the keyboard (Flow's slider ignores a scripted value) until `read` reports the
// requested number of seconds. One slider step is one second on every slider seen so far; the loop does not
// rely on that and simply re-reads after every correction.
export async function setSliderSeconds(page, slider, seconds, read) {
    for (let attempt = 0; attempt < 3; attempt++) {
        const now = await read();
        if (now === null)
            break;
        if (now === seconds)
            return now;
        await slider.focus();
        const key = seconds > now ? 'ArrowRight' : 'ArrowLeft';
        for (let i = 0; i < Math.abs(seconds - now); i++) {
            await page.keyboard.press(key);
            await sleep(60);
        }
        await sleep(350);
    }
    const final = await read();
    if (final !== seconds) {
        throw new FlowError('SETTINGS_NOT_VERIFIED', `asked for ${seconds}s but Flow shows ${String(final)}s`, {
            setting: 'duration',
            requested: seconds,
            shown: final,
        });
    }
    return final;
}
// Sets the clip length with whatever control the selected model has: the Omni 1.2 slider, the fixed buttons
// of older models, or nothing at all (fixed-length models), in which case the request must match what Flow shows.
export async function setDuration(page, seconds) {
    const s = await readSettings(page);
    const d = s.duration;
    if (d.kind === 'slider') {
        if (d.seconds === null || d.min === null || d.max === null) {
            throw new FlowError('SETTINGS_NOT_VERIFIED', 'length slider found but its value in seconds could not be read', {
                summary: s.summary,
            });
        }
        if (!Number.isInteger(seconds) || seconds < d.min || seconds > d.max) {
            throw new FlowError('SETTING_NOT_AVAILABLE', `${s.model ?? 'this model'} takes ${d.min}–${d.max} s in whole seconds on this account; ${seconds} s is outside that`, { setting: 'duration', requested: seconds, min: d.min, max: d.max });
        }
        const slider = page.locator(`${PANEL} input[type="range"]`).first();
        return setSliderSeconds(page, slider, seconds, async () => (await readSettings(page)).duration.seconds);
    }
    if (d.kind === 'buttons') {
        if (!d.options.includes(seconds)) {
            throw new FlowError('SETTING_NOT_AVAILABLE', `${s.model ?? 'this model'} offers ${d.options.join(', ')} s; ${seconds} s is not one of them`, { setting: 'duration', requested: seconds, options: d.options });
        }
        await pickToggle(page, 'Video duration', `${seconds}s`);
        const after = (await readSettings(page)).duration.seconds;
        if (after !== seconds) {
            throw new FlowError('SETTINGS_NOT_VERIFIED', `asked for ${seconds}s but Flow shows ${String(after)}s`, {
                setting: 'duration',
                requested: seconds,
                shown: after,
            });
        }
        return seconds;
    }
    if (d.seconds === seconds)
        return seconds;
    throw new FlowError('SETTING_NOT_AVAILABLE', `${s.model ?? 'this model'} has no length control in Flow` +
        (d.seconds !== null ? ` (it shows ${d.seconds} s)` : '') +
        '; omit duration to use the model’s fixed length', { setting: 'duration', requested: seconds, shown: d.seconds });
}
// ---------- prompt and references ----------
async function chipCount(page) {
    return page
        .evaluate((sel) => {
        const root = document.querySelector(sel);
        if (!root)
            return 0;
        // Attached references are chips in the row above the prompt; each carries a thumbnail or an icon button
        return root.querySelectorAll('.prompt-top-row button.chip-container, .prompt-top-row [class*="ingredient-chip"] button').length;
    }, BOX)
        .catch(() => 0);
}
// Empties the prompt and removes every attached reference, so nothing stays armed in the composer
export async function clearComposer(page) {
    await closeSettings(page);
    const clear = page.locator(`${BOX} button[aria-label="Clear prompt"]`).first();
    if (await isVisible(clear)) {
        await clear.click().catch(() => undefined);
        await sleep(500);
    }
    const input = promptInput(page);
    if (((await input.innerText().catch(() => '')) ?? '').trim().length > 0) {
        await input.click();
        await input.fill('');
        await sleep(300);
    }
    // A chip is removed by clicking it (its hover state shows a cancel icon)
    for (let i = 0; i < 12 && (await chipCount(page)) > 0; i++) {
        await page
            .locator(`${BOX} .prompt-top-row button.chip-container, ${BOX} .prompt-top-row [class*="ingredient-chip"] button`)
            .first()
            .click()
            .catch(() => undefined);
        await sleep(400);
    }
    const left = { text: ((await input.innerText().catch(() => '')) ?? '').trim(), chips: await chipCount(page) };
    if (left.text.length > 0 || left.chips > 0) {
        throw new FlowError('UI_NOT_FOUND', 'could not clear the composer', left);
    }
}
async function closePicker(page) {
    const picker = page.locator(PICKER).first();
    if (await isVisible(picker)) {
        await picker
            .locator('button[aria-label="Close"]')
            .click({ timeout: 3000 })
            .catch(() => undefined);
        await picker.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => undefined);
    }
}
// The first line of a picker row that is not an icon name
export function optionTitle(text) {
    return (text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .find((l) => !/^[a-z_]+$/.test(l)) ?? '').trim();
}
// An upload is ready when the Uploads tab lists it by file name with no progress figure on its row
export function uploadListed(rows, title) {
    return rows.some((row) => optionTitle(row).toLowerCase() === title.toLowerCase() && !/\d+\s*%/.test(row));
}
async function waitForUpload(picker, title) {
    const t0 = Date.now();
    while (Date.now() - t0 < 180_000) {
        await sleep(1500);
        const tabs = picker.locator('[role="tab"]');
        const names = (await tabs.allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim());
        const i = names.findIndex((t) => t.endsWith(PICKER_TAB.upload));
        if (i >= 0)
            await tabs
                .nth(i)
                .click()
                .catch(() => undefined);
        const search = picker.locator('input[aria-label="Search assets"]').first();
        if (await isVisible(search))
            await search.fill(title).catch(() => undefined);
        await sleep(900);
        const rows = await picker
            .locator('[role="option"]')
            .allInnerTexts()
            .catch(() => []);
        if (uploadListed(rows, title))
            return true;
    }
    return false;
}
// Chooses one item in Flow's asset picker (already open) and confirms it with "Add to prompt"
async function pickInPicker(ctx, page, spec) {
    const picker = page.locator(PICKER).first();
    await picker.waitFor({ state: 'visible', timeout: 10_000 });
    await sleep(600);
    const fail = async (message, details) => {
        const shot = await takeScreenshot(page, path.join(ctx.config.stateDir, 'screenshots'), 'reference-not-attached');
        await closePicker(page);
        throw new FlowError('REFERENCE_NOT_ATTACHED', message, { reference: spec.raw, ...details }, shot);
    };
    if (spec.category === 'file') {
        if (!fs.existsSync(spec.title))
            return fail(`reference file not found: ${spec.title}`, {});
        const [chooser] = await Promise.all([
            page.waitForEvent('filechooser', { timeout: 15_000 }),
            picker.locator('button.sidebar-upload-btn').first().click(),
        ]);
        // Flow's own upload dialog says which file types it takes; anything else (audio, say) is refused here
        // rather than uploaded and silently ignored
        const accept = await chooser
            .element()
            .evaluate((e) => e.accept)
            .catch(() => '');
        const ext = path.extname(spec.title).toLowerCase();
        const accepted = accept
            .split(',')
            .map((a) => a.trim().toLowerCase())
            .filter(Boolean);
        if (accepted.length > 0 && !accepted.includes(ext)) {
            await chooser.setFiles([]).catch(() => undefined);
            return fail(`Flow's upload dialog does not accept ${ext || 'this file type'}`, { accepted });
        }
        await chooser.setFiles(spec.title);
        ctx.log.info('reference file chosen', { file: spec.title });
        // The picker stays open while the file uploads, with some older item highlighted and "Add to prompt"
        // already enabled: confirming now attaches that older item (seen 2026-11-15: a video went in instead of
        // the image). Wait for the upload to be listed, then pick it by name like any other item.
        spec = { raw: spec.raw, category: 'upload', title: path.basename(spec.title) };
        if (!(await waitForUpload(picker, spec.title))) {
            return fail(`"${spec.title}" did not appear in Flow's Uploads within 3 minutes`, {});
        }
        ctx.log.info('reference file uploaded', { title: spec.title });
    }
    {
        const tabName = PICKER_TAB[spec.category];
        if (tabName) {
            const tabs = picker.locator('[role="tab"]');
            const names = (await tabs.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
            const i = names.findIndex((t) => t.endsWith(tabName));
            if (i < 0)
                return fail(`this picker has no "${tabName}" category`, { categories: names });
            await tabs.nth(i).click();
            await sleep(900);
        }
        // The list is virtualised; searching brings the wanted item into the rendered rows
        const search = picker.locator('input[aria-label="Search assets"]').first();
        if (await isVisible(search)) {
            await search.fill(spec.title);
            await sleep(900);
        }
        const options = picker.locator('[role="option"]');
        const titles = (await options.allInnerTexts()).map(optionTitle);
        let i = titles.findIndex((t) => t === spec.title);
        if (i < 0)
            i = titles.findIndex((t) => t.toLowerCase() === spec.title.toLowerCase());
        if (i < 0)
            return fail(`"${spec.title}" is not in Flow's ${tabName || 'asset'} list`, { available: titles.slice(0, 20) });
        // Clicking an item that is already highlighted adds it and closes the picker at once; clicking any other
        // item only highlights it and leaves "Add to prompt" to confirm (both seen live 2026-11-15)
        if ((await options.nth(i).getAttribute('aria-selected')) !== 'true') {
            await options.nth(i).click();
            await sleep(700);
        }
    }
    if (await isVisible(picker)) {
        const add = picker.getByRole('button', { name: 'Add to prompt' }).first();
        try {
            await add.waitFor({ state: 'visible', timeout: 10_000 });
            await add.click({ timeout: 10_000 });
        }
        catch {
            if (await isVisible(picker))
                return fail('"Add to prompt" did not become available', {});
        }
    }
    await picker.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => undefined);
    await sleep(600);
}
async function attach(ctx, page, open, raw) {
    const before = await chipCount(page);
    await open();
    await pickInPicker(ctx, page, parseRef(raw));
    for (let i = 0; i < 20 && (await chipCount(page)) <= before; i++)
        await sleep(500);
    if ((await chipCount(page)) <= before) {
        throw new FlowError('REFERENCE_NOT_ATTACHED', `"${raw}" was chosen but no new reference appeared in the composer`, { reference: raw }, await takeScreenshot(page, path.join(ctx.config.stateDir, 'screenshots'), 'reference-not-attached'));
    }
}
// Start/End frame slots take images only (Flow's picker for them lists Images and Uploads)
export async function attachFrame(ctx, page, slot, raw) {
    await closeSettings(page);
    await attach(ctx, page, async () => {
        const chip = page.locator(`${BOX} flow-ingredient-bar button.empty-chip`).filter({ hasText: slot }).first();
        if (!(await isVisible(chip))) {
            throw new FlowError('UI_NOT_FOUND', `the "${slot}" frame slot is not empty or not shown`, { slot });
        }
        await chip.click();
    }, raw);
}
export async function attachIngredient(ctx, page, raw) {
    await closeSettings(page);
    await attach(ctx, page, async () => {
        await page
            .locator(`${BOX} button[aria-label="Add ingredients to the prompt box"]`)
            .first()
            .click({ timeout: 10_000 });
    }, raw);
}
export async function fillPrompt(page, prompt) {
    const input = promptInput(page);
    await input.click();
    await input.fill('');
    await input.fill(prompt);
    await sleep(400);
    const norm = (s) => s.replace(/\s+/g, ' ').trim();
    const shown = norm((await input.innerText().catch(() => '')) ?? '');
    if (shown !== norm(prompt)) {
        throw new FlowError('SETTINGS_NOT_VERIFIED', 'the prompt box does not hold the prompt that was typed', {
            expected_chars: norm(prompt).length,
            shown_chars: shown.length,
        });
    }
}
// The account's credit balance from Flow's account panel ("406 Google Flow credits")
export async function readCredits(page) {
    const button = page.locator('[aria-label="Account details"]').first();
    if (!(await isVisible(button)))
        return null;
    try {
        await button.click({ timeout: 5000 });
        const count = page.locator('flow-account-panel .credits-count').first();
        await count.waitFor({ state: 'visible', timeout: 8000 });
        return parseCredits(await count.innerText());
    }
    catch {
        return null;
    }
    finally {
        const close = page.locator('button[aria-label="Close account panel"]').first();
        if (await isVisible(close)) {
            await close.click().catch(() => undefined);
            await page
                .locator('flow-account-panel')
                .first()
                .waitFor({ state: 'hidden', timeout: 5000 })
                .catch(() => undefined);
        }
    }
}
// What an approval covers. Output location and the token itself are not part of it.
export function approvalRequest(args) {
    return {
        tool: 'flow_generate_video',
        mode: 'direct',
        project_url: args.projectUrl,
        prompt: args.prompt,
        model: VIDEO_MODELS[args.model],
        ratio: args.ratio,
        duration: args.duration ?? null,
        resolution: args.resolution ?? null,
        count: args.count,
        start_frame: args.startFrame ?? null,
        end_frame: args.endFrame ?? null,
        ingredients: args.ingredients,
    };
}
// A failed preparation must not leave a half-built request (a reference, a prompt) sitting in the composer
export async function generateDirect(ctx, args) {
    let sent = false;
    try {
        return await runDirect(ctx, args, () => {
            sent = true;
        });
    }
    catch (err) {
        if (!sent && ctx.session.isConnected()) {
            const page = ctx.session.getPage();
            await closePicker(page).catch(() => undefined);
            await clearComposer(page).catch(() => undefined);
        }
        throw err;
    }
}
async function runDirect(ctx, args, markSent) {
    const started = Date.now();
    const shots = path.join(ctx.config.stateDir, 'screenshots');
    const approvals = approvalsFor(ctx);
    const request = approvalRequest(args);
    const warnings = [];
    if ((args.startFrame || args.endFrame) && args.ingredients.length > 0) {
        throw new FlowError('SETTING_NOT_AVAILABLE', 'Flow takes either Start/End frames or ingredients for one video, not both (its "Video type" is one or the other)', {});
    }
    // A paid call is refused here, before the browser is touched, unless it carries the token of a matching dry run
    const approved = args.autoConfirm ? approvals.check(args.approvalToken, 'video', request) : undefined;
    const page = await ctx.session.ensureConnected();
    await ensureOnProject(page, args.projectUrl, ctx.log);
    const composerBefore = await ensureDirectComposer(ctx, page);
    await clearComposer(page);
    const balance = await readCredits(page);
    // Settings, each one read back from the popover after it is set
    await openSettings(page);
    await pickToggle(page, 'Mode', 'Video');
    const videoType = args.ingredients.length > 0 ? 'Ingredients' : 'Frames';
    await pickToggle(page, 'Video type', videoType);
    const model = await selectModel(page, args.model);
    await pickToggle(page, 'Aspect ratio', args.ratio);
    if (args.resolution !== undefined)
        await pickToggle(page, 'Video resolution', args.resolution);
    if (args.duration !== undefined)
        await setDuration(page, args.duration);
    await pickToggle(page, 'Output count', `x${args.count}`);
    const snapshot = (s) => ({
        model: s.model ?? '',
        duration_s: s.duration.seconds,
        duration_control: s.duration.kind,
        resolution: s.resolution,
        ratio: s.ratio,
        count: s.count,
        video_type: s.video_type,
    });
    const diff = (v) => {
        const out = [];
        if (!matchVideoModel(args.model, v.model))
            out.push(`model: wanted ${model}, Flow shows ${v.model}`);
        if (v.ratio !== args.ratio)
            out.push(`ratio: wanted ${args.ratio}, Flow shows ${String(v.ratio)}`);
        if (v.count !== args.count)
            out.push(`count: wanted ${args.count}, Flow shows ${String(v.count)}`);
        if (v.video_type !== videoType)
            out.push(`video type: wanted ${videoType}, Flow shows ${String(v.video_type)}`);
        if (args.resolution !== undefined && v.resolution !== args.resolution)
            out.push(`resolution: wanted ${args.resolution}, Flow shows ${String(v.resolution)}`);
        if (args.duration !== undefined && v.duration_s !== args.duration)
            out.push(`duration: wanted ${args.duration}s, Flow shows ${String(v.duration_s)}s`);
        return out;
    };
    const refuse = async (when, v) => {
        const mismatches = diff(v);
        throw new FlowError('SETTINGS_NOT_VERIFIED', `Flow's settings ${when} do not match the request; nothing was sent: ${mismatches.join('; ')}`, { mismatches, shown: v }, await takeScreenshot(page, shots, 'settings-not-verified'));
    };
    const first = await readSettings(page);
    if (diff(snapshot(first)).length > 0)
        await refuse('after they were set', snapshot(first));
    await closeSettings(page);
    // References
    let attached = 0;
    if (args.startFrame) {
        await attachFrame(ctx, page, 'Start', args.startFrame);
        attached++;
    }
    if (args.endFrame) {
        await attachFrame(ctx, page, 'End', args.endFrame);
        attached++;
    }
    for (const ref of args.ingredients) {
        await attachIngredient(ctx, page, ref);
        attached++;
        ctx.log.info('ingredient attached', { ref, summary: await summaryText(page) });
    }
    const chips = await chipCount(page);
    if (chips !== attached) {
        throw new FlowError('REFERENCE_NOT_ATTACHED', `${attached} reference(s) requested but the composer shows ${chips}; nothing was sent`, { requested: attached, shown: chips }, await takeScreenshot(page, shots, 'reference-count-mismatch'));
    }
    await fillPrompt(page, args.prompt);
    // The settings that count are the ones in place when everything else is: Flow has been seen to move the length
    // after references were attached (2026-11-15: 8 s became 9 s). They are read again here, the length is put back
    // once if it moved, and anything that still differs stops the call. The cost is read from this final state too.
    let final = await readSettings(page);
    if (args.duration !== undefined && final.duration.seconds !== args.duration) {
        warnings.push(`Flow changed the length to ${String(final.duration.seconds)} s while references were attached; it was set back to ${args.duration} s`);
        ctx.log.warn('length moved after references were attached; re-applying', {
            wanted: args.duration,
            shown: final.duration.seconds,
        });
        if (final.duration.kind === 'none') {
            // Seen live with a video ingredient: Flow removes the Length control and fixes the length itself
            throw new FlowError('SETTING_NOT_AVAILABLE', `with these references attached Flow fixes the clip length at ${String(final.duration.seconds)} s and shows no Length control ` +
                `(a video reference does this); ${args.duration} s cannot be set. Nothing was sent. Request duration ` +
                `${String(final.duration.seconds)}, or drop the video reference`, {
                setting: 'duration',
                requested: args.duration,
                fixed_by_flow: final.duration.seconds,
                references: args.ingredients,
            }, await takeScreenshot(page, shots, 'length-fixed-by-references'));
        }
        await setDuration(page, args.duration);
        final = await readSettings(page);
    }
    const verified = snapshot(final);
    if (diff(verified).length > 0)
        await refuse('with the prompt and references in place', verified);
    if (args.duration === undefined && verified.duration_s === null)
        warnings.push('Flow does not show a length for this model; the clip length is whatever the model produces');
    if (args.resolution === undefined && final.resolutions.length === 0)
        warnings.push('Flow shows no resolution control for this model');
    if (final.credit_estimate === null)
        warnings.push('Flow did not show a credit cost for these settings');
    await closeSettings(page);
    // closeSettings() ends with Escape; make sure that did not disturb the chip that summarises the settings
    const shownSeconds = parseSeconds(await summaryText(page));
    if (args.duration !== undefined && shownSeconds !== null && shownSeconds !== args.duration) {
        await refuse('after the settings popover closed', { ...verified, duration_s: shownSeconds });
    }
    const base = {
        mode: 'direct',
        references_attached: attached,
        model: verified.model,
        ratio: args.ratio,
        prompt: args.prompt,
        ...(verified.duration_s !== null ? { duration: verified.duration_s } : {}),
        verified,
        credit_estimate: final.credit_estimate,
        credit_text: final.credit_text,
        credits_balance: balance,
        composer_mode_before: composerBefore,
        warnings,
    };
    if (!args.autoConfirm) {
        const screenshot = await takeScreenshot(page, shots, 'video-direct-ready');
        const record = approvals.issue('video', request, {
            prompt: args.prompt,
            ...verified,
            references: attached,
            credit_estimate: final.credit_estimate,
            project_url: args.projectUrl,
        });
        // Nothing stays armed after a dry run unless the caller asks for it: the paid call prepares everything again
        if (!args.keepPrepared)
            await clearComposer(page);
        return {
            status: 'ready_for_confirmation',
            job_id: '',
            files: [],
            media_ids: [],
            approval_text: final.credit_text,
            elapsed_ms: Date.now() - started,
            ...base,
            ...(screenshot ? { screenshot } : {}),
            approval_token: record.token,
            approval_expires_at: record.expires_at,
            composer_left: args.keepPrepared ? 'prepared' : 'cleared',
        };
    }
    // ----- paid path. Not exercised during development (it spends credits); every step up to the click is.
    const approvedCost = approved?.summary.credit_estimate;
    if (typeof approvedCost === 'number' && final.credit_estimate !== null && final.credit_estimate !== approvedCost) {
        await clearComposer(page).catch(() => undefined);
        throw new FlowError('APPROVAL_REQUIRED', `Flow now quotes ${final.credit_estimate} credits; ${approvedCost} were approved. Nothing was sent; run a new dry run`, { approved: approvedCost, now: final.credit_estimate });
    }
    const send = generateButton(page);
    if (!(await send.isEnabled().catch(() => false))) {
        throw new FlowError('SEND_FAILED', 'the generate button is not enabled; nothing was sent', {}, await takeScreenshot(page, shots, 'send-disabled'));
    }
    await waitStable(async () => (await mediaTiles(page)).length);
    const baseline = await tileCount(page, 'video');
    const baselineHead = await baselineTop(page);
    const job = ctx.jobs.create({
        kind: 'video',
        phase: 'sending',
        project_url: args.projectUrl,
        output_dir: args.outputDir,
        prompt: args.prompt,
        model: verified.model,
        baseline_tiles: baseline,
        baseline_top: baselineHead,
    });
    const bodyBefore = await bodyText(page);
    if (args.approvalToken)
        approvals.consume(args.approvalToken);
    // Exactly one click. A send that cannot be confirmed is reported, never retried: a retry could pay twice.
    markSent();
    await send.click();
    ctx.jobs.update(job.job_id, { phase: 'sent' });
    let confirmed = false;
    for (let i = 0; i < 20 && !confirmed; i++) {
        await sleep(1500);
        const text = ((await promptInput(page)
            .innerText()
            .catch(() => '')) ?? '').trim();
        confirmed = text.length === 0 || (await tileCount(page, 'video')) > baseline;
    }
    if (!confirmed) {
        throw new FlowError('SEND_FAILED', 'clicked generate once but Flow gave no sign the request was accepted. It was NOT retried; check the project and your credit balance before doing anything else', { job_id: job.job_id }, await takeScreenshot(page, shots, 'send-unconfirmed'));
    }
    ctx.log.info('generation request sent (direct composer)', { job_id: job.job_id });
    const files = await awaitOutputs(ctx, page, {
        kind: 'video',
        prompt: args.prompt,
        model: args.model,
        ratio: args.ratio,
        duration: verified.duration_s ?? undefined,
        count: args.count,
        referenceImages: [],
        projectUrl: args.projectUrl,
        outputDir: args.outputDir,
        autoConfirm: true,
        resume: false,
        jobId: job.job_id,
        editMode: false,
    }, job.job_id, baseline, bodyBefore, shots, baselineHead);
    ctx.jobs.update(job.job_id, { outputs: files.map((f) => ({ media_id: f.media_id, title: f.title })) });
    const balanceAfter = await readCredits(page);
    const result = {
        status: 'completed',
        job_id: job.job_id,
        files: files.map((f) => f.path),
        media_ids: files.map((f) => f.media_id),
        approval_text: final.credit_text,
        elapsed_ms: Date.now() - started,
        ...base,
        credits_balance_after: balanceAfter,
        composer_left: 'sent',
    };
    ctx.jobs.update(job.job_id, { phase: 'done', result });
    return result;
}
//# sourceMappingURL=direct.js.map