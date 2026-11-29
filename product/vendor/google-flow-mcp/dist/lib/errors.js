export const FLOW_ERROR_CODES = [
    'BROWSER_NOT_CONNECTED',
    'CHROME_LAUNCH_FAILED',
    'NOT_LOGGED_IN',
    'PROJECT_NOT_FOUND',
    'UI_NOT_FOUND',
    'REFERENCE_NOT_ATTACHED',
    'SEND_FAILED',
    'POLICY_BLOCKED',
    'APPROVAL_TIMEOUT',
    'GENERATION_TIMEOUT',
    'DOWNLOAD_FAILED',
    'SCENE_NOT_FOUND',
    'CLIP_NOT_FOUND',
    'MODEL_NOT_AVAILABLE',
    // The control for a requested setting is not in Flow's UI for this model/account (never substituted silently)
    'SETTING_NOT_AVAILABLE',
    // A setting was changed but reading the UI back did not show the requested value
    'SETTINGS_NOT_VERIFIED',
    // A paid action was requested without the single-use token of a matching dry run
    'APPROVAL_REQUIRED',
    'BUSY',
    'INTERNAL',
];
// "recoverable" = retrying the same call can succeed (transient UI/timing), as opposed to input or account problems
const RECOVERABLE = new Set([
    'BROWSER_NOT_CONNECTED',
    'CHROME_LAUNCH_FAILED',
    'UI_NOT_FOUND',
    'SEND_FAILED',
    'APPROVAL_TIMEOUT',
    'GENERATION_TIMEOUT',
    'DOWNLOAD_FAILED',
    'BUSY',
]);
export class FlowError extends Error {
    code;
    details;
    recoverable;
    screenshot;
    constructor(code, message, details = {}, screenshot) {
        super(message);
        this.name = 'FlowError';
        this.code = code;
        this.details = details;
        this.recoverable = RECOVERABLE.has(code);
        this.screenshot = screenshot;
    }
}
export function isFlowError(err) {
    return err instanceof FlowError;
}
export function toErrorBody(err) {
    if (isFlowError(err)) {
        const body = {
            ok: false,
            code: err.code,
            message: err.message,
            recoverable: err.recoverable,
            details: err.details,
        };
        if (err.screenshot !== undefined)
            body.screenshot = err.screenshot;
        return body;
    }
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, code: 'INTERNAL', message, recoverable: false, details: {} };
}
//# sourceMappingURL=errors.js.map