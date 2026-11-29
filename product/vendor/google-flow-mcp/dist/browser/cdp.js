import { cdpUrl } from './chrome.js';
export class RawCdp {
    ws;
    nextId = 1;
    pending = new Map();
    static async connect(port) {
        const res = await fetch(`${cdpUrl(port)}/json/version`, { signal: AbortSignal.timeout(3000) });
        const version = (await res.json());
        const cdp = new RawCdp();
        await cdp.open(version.webSocketDebuggerUrl);
        return cdp;
    }
    open(url) {
        return new Promise((resolve, reject) => {
            const ws = new WebSocket(url);
            const timer = setTimeout(() => reject(new Error('CDP websocket open timeout')), 5000);
            ws.onopen = () => {
                clearTimeout(timer);
                this.ws = ws;
                resolve();
            };
            ws.onerror = () => {
                clearTimeout(timer);
                reject(new Error('CDP websocket error'));
            };
            ws.onmessage = (m) => {
                const reply = JSON.parse(String(m.data));
                if (reply.id !== undefined)
                    this.pending.get(reply.id)?.(reply);
            };
        });
    }
    // Resolves with `undefined` on timeout instead of throwing: callers use it as a liveness probe
    send(method, params = {}, sessionId, timeoutMs = 4000) {
        const ws = this.ws;
        if (!ws)
            return Promise.resolve(undefined);
        const id = this.nextId++;
        return new Promise((resolve) => {
            const timer = setTimeout(() => {
                this.pending.delete(id);
                resolve(undefined);
            }, timeoutMs);
            this.pending.set(id, (reply) => {
                clearTimeout(timer);
                this.pending.delete(id);
                resolve(reply);
            });
            ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
        });
    }
    async pages() {
        const reply = await this.send('Target.getTargets');
        const infos = reply?.result?.targetInfos ?? [];
        return infos.filter((t) => t.type === 'page');
    }
    // A page whose renderer does not answer Runtime.evaluate within the timeout will wedge Playwright attach
    async probePage(targetId, timeoutMs = 4000) {
        const attached = await this.send('Target.attachToTarget', { targetId, flatten: true }, undefined, timeoutMs);
        const sessionId = attached?.result?.sessionId;
        if (!sessionId)
            return false;
        const evaluated = await this.send('Runtime.evaluate', { expression: '1' }, sessionId, timeoutMs);
        await this.send('Target.detachFromTarget', { sessionId }, undefined, 1000);
        return evaluated !== undefined;
    }
    async closeTarget(targetId) {
        const reply = await this.send('Target.closeTarget', { targetId });
        return reply?.result?.success === true;
    }
    close() {
        this.ws?.close();
        this.ws = undefined;
    }
}
export async function findHungPages(port) {
    const cdp = await RawCdp.connect(port);
    try {
        const hung = [];
        for (const page of await cdp.pages()) {
            if (!(await cdp.probePage(page.targetId)))
                hung.push({ targetId: page.targetId, url: page.url });
        }
        return hung;
    }
    finally {
        cdp.close();
    }
}
//# sourceMappingURL=cdp.js.map