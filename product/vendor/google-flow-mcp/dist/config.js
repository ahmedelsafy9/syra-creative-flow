import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { LOG_LEVELS } from './lib/logger.js';
const DEFAULT_CHROME = {
    darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    linux: '/usr/bin/google-chrome',
    win32: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
};
export const ConfigSchema = z.object({
    chromePath: z.string().min(1).describe('Chrome executable used for the dedicated Flow session'),
    userDataDir: z.string().min(1).describe('Dedicated Chrome user-data-dir; holds the Google login cookies'),
    profileDirectory: z.string().min(1).describe('Chrome profile directory inside userDataDir'),
    cdpPort: z.number().int().min(1024).max(65535).describe('Chrome remote-debugging port'),
    flowUrl: z.url().describe('Google Flow home URL'),
    stateDir: z.string().min(1).describe('Where logs, screenshots and job records are written'),
    generationTimeoutMs: z.number().int().positive().describe('Max wait for a video/image generation'),
    pollIntervalMs: z.number().int().positive().describe('Polling interval while waiting for outputs'),
    lockWaitMs: z.number().int().positive().describe('How long a tool waits for the browser lock before BUSY'),
    logLevel: z.enum(LOG_LEVELS),
    sceneExtendAutomation: z
        .boolean()
        .describe('Allow flow_scene_extend to send a paid extension itself. Off by default: the paid path has not been verified against the current Flow UI, so the tool returns MANUAL_SCENE_EXTENSION steps instead'),
});
// Chromium-based browsers the dedicated Flow profile can run in, most preferred first. Edge is a first-class
// choice on Windows machines without Chrome: the profile format and the CDP port are the same.
const WINDOWS_BROWSERS = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
export function defaultChromePath(exists = fs.existsSync) {
    if (process.platform === 'win32') {
        const local = process.env.LOCALAPPDATA;
        const candidates = local
            ? [
                ...WINDOWS_BROWSERS.slice(0, 2),
                path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
                ...WINDOWS_BROWSERS.slice(2),
            ]
            : WINDOWS_BROWSERS;
        return candidates.find((p) => exists(p)) ?? WINDOWS_BROWSERS[0] ?? 'chrome.exe';
    }
    return DEFAULT_CHROME[process.platform] ?? 'google-chrome';
}
export function defaultConfig() {
    return {
        sceneExtendAutomation: false,
        chromePath: defaultChromePath(),
        userDataDir: path.join(os.homedir(), '.google-flow-chrome'),
        profileDirectory: 'Default',
        cdpPort: 9333,
        flowUrl: 'https://flow.google.com',
        stateDir: path.join(os.homedir(), '.google-flow-mcp'),
        generationTimeoutMs: 1_800_000,
        pollIntervalMs: 6_000,
        lockWaitMs: 10_000,
        logLevel: 'info',
    };
}
export function configPath() {
    return process.env.FLOW_MCP_CONFIG ?? path.join(os.homedir(), '.config', 'google-flow-mcp', 'config.json');
}
const ENV_KEYS = {
    FLOW_MCP_CHROME_PATH: 'chromePath',
    FLOW_MCP_USER_DATA_DIR: 'userDataDir',
    FLOW_MCP_PROFILE_DIRECTORY: 'profileDirectory',
    FLOW_MCP_CDP_PORT: 'cdpPort',
    FLOW_MCP_FLOW_URL: 'flowUrl',
    FLOW_MCP_STATE_DIR: 'stateDir',
    FLOW_MCP_GENERATION_TIMEOUT_MS: 'generationTimeoutMs',
    FLOW_MCP_POLL_INTERVAL_MS: 'pollIntervalMs',
    FLOW_MCP_LOCK_WAIT_MS: 'lockWaitMs',
    FLOW_MCP_LOG_LEVEL: 'logLevel',
    FLOW_MCP_SCENE_EXTEND_AUTOMATION: 'sceneExtendAutomation',
};
// Precedence: defaults < config file < FLOW_MCP_* environment variables
export function loadConfig(env = process.env, file = configPath()) {
    const merged = { ...defaultConfig() };
    if (fs.existsSync(file)) {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
            throw new Error(`config file must be a JSON object: ${file}`);
        }
        Object.assign(merged, raw);
    }
    for (const [envKey, key] of Object.entries(ENV_KEYS)) {
        const value = env[envKey];
        if (value === undefined || value === '')
            continue;
        if (key === 'sceneExtendAutomation')
            merged[key] = /^(1|true|yes|on)$/i.test(value);
        else
            merged[key] = key.endsWith('Ms') || key === 'cdpPort' ? Number(value) : value;
    }
    for (const key of ['chromePath', 'userDataDir', 'stateDir']) {
        const value = merged[key];
        if (typeof value === 'string')
            merged[key] = expandHome(value);
    }
    return ConfigSchema.parse(merged);
}
export function writeDefaultConfig(file = configPath()) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(defaultConfig(), null, 2) + '\n');
    return file;
}
export function expandHome(p) {
    return p === '~' || p.startsWith('~/') ? path.join(os.homedir(), p.slice(1)) : p;
}
//# sourceMappingURL=config.js.map