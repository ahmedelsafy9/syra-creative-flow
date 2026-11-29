import { FlowError } from './errors.js';
// One browser tab per process means page-touching tools must run one at a time
export class Mutex {
    holder;
    queue = [];
    get runningTool() {
        return this.holder;
    }
    async run(tool, waitMs, fn) {
        await this.acquire(tool, waitMs);
        try {
            return await fn();
        }
        finally {
            this.release();
        }
    }
    async acquire(tool, waitMs) {
        if (this.holder === undefined) {
            this.holder = tool;
            return;
        }
        const running = this.holder;
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.queue = this.queue.filter((w) => w !== wake);
                reject(new FlowError('BUSY', `${running} is still running; retry later`, { running_tool: running }));
            }, waitMs);
            const wake = () => {
                clearTimeout(timer);
                this.holder = tool;
                resolve();
            };
            this.queue.push(wake);
        });
    }
    release() {
        this.holder = undefined;
        const next = this.queue.shift();
        if (next)
            next();
    }
}
//# sourceMappingURL=mutex.js.map