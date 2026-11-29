import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { FlowError } from '../lib/errors.js';
// fvd fork: supervised mode is enforced by the server, not only by the client's good behaviour.
// A dry run (auto_confirm=false) returns a single-use token bound to the exact request. The paid call
// (auto_confirm=true) must present that token with the same request, within the time limit, or nothing is sent.
// One approval therefore covers one generation: a changed prompt, model, length, reference or retry needs a new dry run.
export const APPROVAL_TTL_MS = 30 * 60_000;
// Key-sorted JSON so the same request always produces the same fingerprint
export function canonical(value) {
    if (Array.isArray(value))
        return `[${value.map(canonical).join(',')}]`;
    if (value !== null && typeof value === 'object') {
        const o = value;
        const keys = Object.keys(o)
            .filter((k) => o[k] !== undefined)
            .sort();
        return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
    }
    return JSON.stringify(value ?? null);
}
export function fingerprint(request) {
    return crypto.createHash('sha256').update(canonical(request)).digest('hex').slice(0, 32);
}
export class ApprovalStore {
    dir;
    now;
    constructor(dir, now = Date.now) {
        this.dir = dir;
        this.now = now;
        fs.mkdirSync(dir, { recursive: true });
    }
    issue(kind, request, summary) {
        const t = this.now();
        const record = {
            token: `${kind}-${crypto.randomBytes(8).toString('hex')}`,
            kind,
            fingerprint: fingerprint(request),
            created_at: new Date(t).toISOString(),
            expires_at: new Date(t + APPROVAL_TTL_MS).toISOString(),
            summary,
        };
        this.write(record);
        return record;
    }
    // Validates without consuming, so a request can be refused before the browser is touched
    check(token, kind, request) {
        if (!token) {
            throw new FlowError('APPROVAL_REQUIRED', 'auto_confirm=true needs the approval_token of a dry run (auto_confirm=false) for this exact request; nothing was sent', { reason: 'no_token' });
        }
        const record = this.read(token);
        if (record?.kind !== kind) {
            throw new FlowError('APPROVAL_REQUIRED', 'unknown approval_token; run the dry run again', {
                reason: 'unknown_token',
            });
        }
        if (record.used_at) {
            throw new FlowError('APPROVAL_REQUIRED', 'this approval_token was already used; every paid generation needs its own dry run and approval', { reason: 'token_used', used_at: record.used_at });
        }
        if (this.now() > Date.parse(record.expires_at)) {
            throw new FlowError('APPROVAL_REQUIRED', 'approval_token expired; run the dry run again', {
                reason: 'token_expired',
                expires_at: record.expires_at,
            });
        }
        if (record.fingerprint !== fingerprint(request)) {
            throw new FlowError('APPROVAL_REQUIRED', 'the request differs from the one that was dry-run and approved (prompt, model, length, resolution, ratio, count or references changed); run a new dry run', { reason: 'request_changed', approved: record.summary });
        }
        return record;
    }
    // Marks the token used. Called immediately before the click that spends credits.
    consume(token) {
        const record = this.read(token);
        if (!record)
            return;
        record.used_at = new Date(this.now()).toISOString();
        this.write(record);
    }
    file(token) {
        return path.join(this.dir, `${token.replace(/[^A-Za-z0-9_-]/g, '_')}.json`);
    }
    read(token) {
        const file = this.file(token);
        if (!fs.existsSync(file))
            return undefined;
        try {
            return JSON.parse(fs.readFileSync(file, 'utf8'));
        }
        catch {
            return undefined;
        }
    }
    write(record) {
        fs.writeFileSync(this.file(record.token), JSON.stringify(record, null, 2));
    }
}
const stores = new WeakMap();
// One store per process context, kept beside the job records so a restarted server still honours a pending approval
export function approvalsFor(ctx) {
    let store = stores.get(ctx);
    if (!store) {
        store = new ApprovalStore(path.join(ctx.config.stateDir, 'approvals'));
        stores.set(ctx, store);
    }
    return store;
}
//# sourceMappingURL=approval.js.map