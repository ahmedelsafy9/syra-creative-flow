import fs from 'node:fs';
import path from 'node:path';
// Never throws: a screenshot is diagnostics, not a step that may fail the tool call
export async function takeScreenshot(page, dir, label, fullPage = false) {
    try {
        fs.mkdirSync(dir, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const file = path.join(dir, `${stamp}_${label.replace(/[^\w.-]+/g, '-')}.png`);
        await page.screenshot({ path: file, fullPage });
        return file;
    }
    catch {
        return undefined;
    }
}
//# sourceMappingURL=screenshot.js.map