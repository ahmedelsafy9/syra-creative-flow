// SYRA Creative Flow as a desktop app. One window, the Flow Server running inside the app, and a tray icon that keeps
// it running when the window is closed, so Claude can still reach it. Quit from the tray to stop it.

import { createWriteStream, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, dialog, Menu, nativeImage, shell, Tray } from "electron";
import { defaultPaths } from "../../server/src/config/paths.ts";
import { SettingsStore } from "../../server/src/config/settings.ts";
import { startFlowServer } from "../../server/src/run.ts";
import { startUpdates, type Updates } from "./updates.ts";

const here = dirname(fileURLToPath(import.meta.url));
/** Packaged: the app's resources folder. From source: product/ (this file runs from desktop/dist). */
const resources = app.isPackaged ? process.resourcesPath : join(here, "..", "..");
const iconDir = app.isPackaged ? join(process.resourcesPath, "icons") : join(here, "..", "build");

// defaultPaths() reads these when it is called, so the server finds the bundled skills and app.
process.env.SYRA_FLOW_SKILLS ??= join(resources, "skills");
process.env.SYRA_FLOW_WEB ??= app.isPackaged ? join(resources, "web") : join(resources, "web", "dist");
// The installed app sets up the user's Claude: the skills it ships, and the Google Flow MCP it runs with its own Node.
if (app.isPackaged) process.env.SYRA_FLOW_SKILLS_LIBRARY ??= join(resources, "skills-library");
const googleFlowCli = join(resources, app.isPackaged ? "google-flow-mcp" : join("vendor", "google-flow-mcp"), "dist", "cli.js");

app.setAppUserModelId("com.syra.creativeflow");
// Electron's own browser data (cache, storage) goes in a subfolder, apart from SYRA's settings, token and skills.
if (!process.argv.some((a) => a.startsWith("--user-data-dir"))) app.setPath("userData", join(app.getPath("appData"), "SYRA Creative Flow", "electron"));
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => show());
  app.whenReady().then(start, (e) => fatal(e));
}

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let baseUrl = "";
let stopServer: (() => Promise<void>) | null = null;
let toldAboutTray = false;
let updates: Updates | undefined;
/** A downloaded version waiting for "Restart to update". */
let updateReady: string | null = null;

/** Everything the server prints goes to a log file: %APPDATA%\SYRA Creative Flow\logs\flow.log. */
function openLog(dataDir: string) {
  mkdirSync(join(dataDir, "logs"), { recursive: true });
  const out = createWriteStream(join(dataDir, "logs", "flow.log"), { flags: "a" });
  const write = (level: string, args: unknown[]) => out.write(`${new Date().toISOString()} ${level} ${args.map((a) => (a instanceof Error ? a.stack : typeof a === "string" ? a : JSON.stringify(a))).join(" ")}\n`);
  console.log = (...a: unknown[]) => write("info", a);
  console.warn = (...a: unknown[]) => write("warn", a);
  console.error = (...a: unknown[]) => write("error", a);
  return (line: string) => write("info", [line]);
}

/** The native folder picker for the New batch screen: one or several course folders (or a parent folder). */
async function pickFolders(): Promise<string[]> {
  const options = { title: "Choose course folders", buttonLabel: "Use these folders", properties: ["openDirectory", "multiSelections"] as ("openDirectory" | "multiSelections")[] };
  const r = win && !win.isDestroyed() ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  return r.canceled ? [] : r.filePaths;
}

/** A SYRA Creative Flow already answering on the port (for example `npm run dev`): use it instead of starting another. */
async function alreadyRunning(url: string): Promise<boolean> {
  try {
    const r = await fetch(`${url}/api/status`, { signal: AbortSignal.timeout(1500) });
    const j = (await r.json()) as { studio?: unknown };
    return r.ok && "studio" in j;
  } catch {
    return false;
  }
}

async function start() {
  const paths = defaultPaths();
  const log = openLog(paths.dataDir);
  const settings = new SettingsStore(paths.dataDir);
  const port = Number(process.env.SYRA_FLOW_PORT ?? (await settings.load()).port);
  baseUrl = `http://127.0.0.1:${port}`;

  // The installed app updates itself from GitHub (development runs don't).
  if (app.isPackaged) {
    updates = startUpdates({
      version: app.getVersion(),
      log,
      onReady: (v) => {
        updateReady = v;
        tray?.setContextMenu(trayMenu());
        tray?.displayBalloon({ iconType: "info", title: "SYRA Creative Flow update ready", content: `Version ${v} is downloaded. Restart from the app or this icon when it suits you; it also installs the next time you quit.` });
      },
      beforeInstall: async () => {
        quitting = true;
        await stopServer?.();
      },
    });
  }
  const setup = app.isPackaged ? { googleFlow: existsSync(googleFlowCli) ? { command: process.execPath, args: [googleFlowCli], env: { ELECTRON_RUN_AS_NODE: "1" } } : undefined } : undefined;
  const own = () => startFlowServer({ paths, port, log, pickFolders, updates, setup }).then((flow) => void (stopServer = flow.stop));
  if (await alreadyRunning(baseUrl)) {
    log(`Another SYRA Creative Flow is already running on ${baseUrl}; this window shows it.`);
    watchOther(own, log);
  } else {
    try {
      await own();
    } catch (e) {
      const busy = (e as NodeJS.ErrnoException).code === "EADDRINUSE";
      fatal(busy ? new Error(`Another program is using port ${port}, so SYRA Creative Flow can't start. Close it and open SYRA Creative Flow again.`) : (e as Error));
      return;
    }
  }
  makeTray();
  // Started with Windows: stay in the tray until the person opens it.
  if (!process.argv.includes("--hidden")) show();
}

/** While showing another SYRA Creative Flow (e.g. npm run dev): when it stops, start this app's own server and reload. */
function watchOther(own: () => Promise<void>, log: (line: string) => void) {
  let misses = 0;
  const timer = setInterval(async () => {
    if (await alreadyRunning(baseUrl)) return void (misses = 0);
    if (++misses < 2) return;
    clearInterval(timer);
    try {
      await own();
      log("The other SYRA Creative Flow stopped; this app now runs its own.");
      win?.webContents.reload();
    } catch (e) {
      log(`Couldn't take over after the other SYRA Creative Flow stopped: ${(e as Error).message}`);
      misses = 0;
      watchOther(own, log);
    }
  }, 5_000);
}

function show() {
  if (!baseUrl) return;
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    return;
  }
  win = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 860,
    minHeight: 600,
    title: "SYRA Creative Flow",
    backgroundColor: "#07030b",
    // The .ico has a sharp image for every size Windows shows (title bar, taskbar, Alt+Tab).
    icon: join(iconDir, process.platform === "win32" ? "icon.ico" : "icon.png"),
    autoHideMenuBar: true,
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  });
  win.removeMenu();
  win.once("ready-to-show", () => win?.show());

  // Pages of this app stay in the window; every other link opens in the person's browser.
  const ours = (url: string) => url === baseUrl || url.startsWith(`${baseUrl}/`);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (ours(url)) return;
    e.preventDefault();
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  });
  // Ctrl+R / F5 reload, Ctrl+Shift+I for the developer tools (handy when reporting a problem).
  win.webContents.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F5" || (input.control && input.key.toLowerCase() === "r")) win?.webContents.reload(), e.preventDefault();
    if (input.control && input.shift && input.key.toLowerCase() === "i") win?.webContents.toggleDevTools(), e.preventDefault();
  });

  win.on("close", (e) => {
    if (quitting) return;
    e.preventDefault();
    win?.hide();
    if (!toldAboutTray && tray) {
      toldAboutTray = true;
      tray.displayBalloon({
        iconType: "info",
        title: "SYRA Creative Flow is still running",
        content: "It stays here so your agent can keep working. Right-click this icon and choose Quit to stop it.",
      });
    }
  });
  win.on("closed", () => (win = null));
  void win.loadURL(`${baseUrl}/`);
}

function makeTray() {
  tray = new Tray(nativeImage.createFromPath(join(iconDir, "tray.png")));
  tray.setToolTip("SYRA Creative Flow");
  tray.setContextMenu(trayMenu());
  tray.on("click", show);
  tray.on("right-click", () => tray?.setContextMenu(trayMenu()));
}

function trayMenu() {
  return Menu.buildFromTemplate([
      ...(updateReady ? [{ label: `Restart to update (${updateReady})`, click: () => updates?.install() }, { type: "separator" as const }] : []),
      { label: "Open SYRA Creative Flow", click: show },
      { label: "Settings", click: () => (show(), win?.webContents.executeJavaScript('location.hash = "#/settings"')) },
      { type: "separator" },
      ...(app.isPackaged
        ? [
            {
              label: "Start with Windows",
              type: "checkbox" as const,
              checked: app.getLoginItemSettings({ args: ["--hidden"] }).openAtLogin,
              click: (item: Electron.MenuItem) => app.setLoginItemSettings({ openAtLogin: item.checked, args: ["--hidden"] }),
            },
            { type: "separator" as const },
          ]
        : []),
      { label: "Quit", click: quit },
    ]);
}

async function quit() {
  quitting = true;
  try {
    await stopServer?.();
  } finally {
    app.quit();
  }
}

function fatal(e: unknown) {
  console.error("Couldn't start:", e);
  process.stderr.write(`SYRA Creative Flow couldn't start: ${(e as Error)?.stack ?? e}
`);
  dialog.showErrorBox("SYRA Creative Flow couldn't start", (e as Error)?.message ?? String(e));
  quitting = true;
  app.quit();
}

app.on("before-quit", () => (quitting = true));
app.on("window-all-closed", () => {
  /* keep running in the tray */
});
