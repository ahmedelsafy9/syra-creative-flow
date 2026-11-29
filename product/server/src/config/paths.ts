// Where things live on this machine. One place, so tests can point everything at a temporary folder.

import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

export interface Paths {
  /** C:\SYRA\Creative Flow: settings, the MCP token, added skills, staged uploads, logs. */
  dataDir: string;
  /** The old AppData folder; its settings, token and skills are moved over once if dataDir has none yet. */
  legacyDataDir?: string;
  /** The skills that come with SYRA Creative Flow (read-only in the installed app). */
  skillsDir: string;
  /** Skills the person added from the app: %APPDATA%\SYRA Creative Flow\skills. */
  userSkillsDir: string;
  /**
   * The person's own Claude skills (~/.claude/skills). The installed app adds the skills it ships that are missing
   * there (skillsLibraryDir); the person's own skills are never written to.
   */
  claudeSkillsDir: string;
  /** The skills the app ships to every user (product/skills-library); only the installed app sets it. */
  skillsLibraryDir?: string;
  /** The built web UI, served by the server in production mode. */
  webDist: string;
  /** SYRA Studio's MCP token, written by its installer. Read at runtime, never copied. */
  studioTokenFile: string;
  /** The installed SYRA Studio app. */
  studioExe: string;
  /** FFmpeg, for joining voice parts: SYRA Studio's own copy unless SYRA_FFMPEG says otherwise. */
  ffmpeg?: string;
}

/** SYRA Studio ships FFmpeg and ffprobe beside each other in resources\runtime\ffmpeg. */
export function studioFfmpeg(studioExe: string): string {
  return join(dirname(studioExe), "resources", "runtime", "ffmpeg", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
}

/**
 * SYRA's own data (settings, the MCP token, added skills, logs) lives in C:\SYRA\Creative Flow, beside the productions,
 * and NOT in AppData: Claude's desktop app is a packaged Windows app, and Windows silently redirects files its child
 * processes write in AppData\Roaming into a private copy. Then a dev server started from Claude and the installed app
 * each saw a different token and different settings. Folders outside AppData look the same to everyone.
 */
export function defaultDataDir(): string {
  if (process.platform !== "win32") return join(homedir(), ".syra-creative-flow");
  return join(process.env.SystemDrive ?? "C:", "\\", "SYRA", "Creative Flow");
}

/** Where SYRA's data lived before (AppData\Roaming\SYRA Creative Flow): read once to move it. */
export function legacyDataDir(): string {
  return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "SYRA Creative Flow");
}

export function defaultPaths(): Paths {
  const appData = process.env.APPDATA ?? join(homedir(), "AppData", "Roaming");
  const localAppData = process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local");
  const dataDir = process.env.SYRA_FLOW_DATA ?? defaultDataDir();
  return {
    dataDir,
    legacyDataDir: process.env.SYRA_FLOW_DATA ? undefined : legacyDataDir(),
    skillsDir: process.env.SYRA_FLOW_SKILLS ?? resolve(here, "../../../skills"),
    userSkillsDir: process.env.SYRA_FLOW_USER_SKILLS ?? join(dataDir, "skills"),
    claudeSkillsDir: process.env.SYRA_FLOW_CLAUDE_SKILLS ?? join(homedir(), ".claude", "skills"),
    ...(process.env.SYRA_FLOW_SKILLS_LIBRARY ? { skillsLibraryDir: process.env.SYRA_FLOW_SKILLS_LIBRARY } : {}),
    webDist: process.env.SYRA_FLOW_WEB ?? resolve(here, "../../../web/dist"),
    studioTokenFile: process.env.SYRA_STUDIO_TOKEN_FILE ?? join(appData, "SYRA Studio", "mcp-token"),
    studioExe: process.env.SYRA_STUDIO_EXE ?? join(localAppData, "Programs", "SYRA Studio", "SYRA Studio.exe"),
    ffmpeg: process.env.SYRA_FFMPEG ?? studioFfmpeg(process.env.SYRA_STUDIO_EXE ?? join(localAppData, "Programs", "SYRA Studio", "SYRA Studio.exe")),
  };
}

/** True when `child` is `parent` or inside it (lexically; callers resolve first). */
export function isInside(parent: string, child: string): boolean {
  const p = resolve(parent).toLowerCase();
  const c = resolve(child).toLowerCase();
  return c === p || c.startsWith(p.endsWith("\\") || p.endsWith("/") ? p : p + (process.platform === "win32" ? "\\" : "/"));
}
