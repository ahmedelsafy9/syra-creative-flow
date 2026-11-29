import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
// Job records live on disk so a restarted server can resume (or dedupe) a generation that is already running
export class JobStore {
    dir;
    constructor(dir) {
        this.dir = dir;
        fs.mkdirSync(dir, { recursive: true });
    }
    create(init) {
        const now = new Date().toISOString();
        const job = { ...init, job_id: newJobId(), created_at: now, updated_at: now };
        this.write(job);
        return job;
    }
    update(id, patch) {
        const job = this.get(id);
        if (!job)
            throw new Error(`job not found: ${id}`);
        const next = { ...job, ...patch, updated_at: new Date().toISOString() };
        this.write(next);
        return next;
    }
    get(id) {
        const file = this.file(id);
        if (!fs.existsSync(file))
            return undefined;
        try {
            return JSON.parse(fs.readFileSync(file, 'utf8'));
        }
        catch {
            return undefined;
        }
    }
    list() {
        return fs
            .readdirSync(this.dir)
            .filter((f) => f.endsWith('.json'))
            .map((f) => this.get(f.slice(0, -5)))
            .filter((j) => j !== undefined)
            .sort((a, b) => b.created_at.localeCompare(a.created_at));
    }
    inFlight() {
        return this.list().filter((j) => j.phase === 'sending' || j.phase === 'sent');
    }
    findLatest(pred) {
        return this.list().find(pred);
    }
    file(id) {
        return path.join(this.dir, `${id}.json`);
    }
    write(job) {
        fs.writeFileSync(this.file(job.job_id), JSON.stringify(job, null, 2));
    }
}
function newJobId() {
    return `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}
//# sourceMappingURL=jobs.js.map