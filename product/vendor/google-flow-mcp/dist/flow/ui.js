import { ICON, label } from './labels.js';
export function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}
export function iconButton(page, icon) {
    return page.locator('button').filter({ hasText: new RegExp(ICON[icon]) });
}
// Matches a button by its accessible name (aria-label or text) — survives icon ligature renames.
export function namedButton(page, key, mode = 'contains') {
    return page.getByRole('button', { name: label(key, mode) });
}
export function labelButton(page, key, mode = 'contains') {
    return page.locator('button').filter({ hasText: label(key, mode) });
}
export function bodyText(page) {
    return page.evaluate(() => document.body.innerText).catch(() => '');
}
export async function pressEscape(page, settleMs = 300) {
    await page.keyboard.press('Escape').catch(() => undefined);
    await sleep(settleMs);
}
export function inRegion(box, vw, vh, region) {
    switch (region) {
        case 'all':
            return true;
        case 'right':
            return box.x >= vw * 0.7;
        case 'bottom-right':
            return box.x >= vw * 0.7 && box.y >= vh * 0.6;
        case 'left':
            return box.x + box.width <= vw * 0.7;
    }
}
// Flow's clickable chat-card items are plain text nodes, not <button>; geometry is the only stable scope
export async function firstInRegion(page, locator, region, minY = 0) {
    const n = await locator.count();
    const { vw, vh } = await viewport(page);
    for (let i = 0; i < n; i++) {
        const el = locator.nth(i);
        const box = await el.boundingBox().catch(() => null);
        if (!box || box.y < minY || !inRegion(box, vw, vh, region))
            continue;
        return el;
    }
    return null;
}
export async function viewport(page) {
    return page.evaluate(() => ({ vw: window.innerWidth, vh: window.innerHeight })).catch(() => ({ vw: 1920, vh: 1080 }));
}
export async function isVisible(locator) {
    return locator.isVisible().catch(() => false);
}
// Waits until `count()` returns the same value `samples` times in a row (grid finished loading)
export async function waitStable(count, samples = 3, intervalMs = 1500, maxIters = 20) {
    let prev = -1;
    let stable = 0;
    let value = 0;
    for (let i = 0; i < maxIters && stable < samples; i++) {
        await sleep(intervalMs);
        value = await count();
        stable = value === prev ? stable + 1 : 0;
        prev = value;
    }
    return value;
}
//# sourceMappingURL=ui.js.map