// The installed app's own updates. New versions are published to GitHub by the build on every change (the releases
// repo named in electron-builder.yml → publish). The app looks for one at start and every two hours, downloads it
// quietly, then tells the team ("Update ready: restart") in the app and the tray. It never restarts by itself: the app
// runs the server Claude talks to. An update that was downloaded also installs when the app is next quit.

import electronUpdater from "electron-updater";
import type { AppUpdate } from "../../shared/src/courses.ts";

const { autoUpdater } = electronUpdater;
const EVERY_MS = 2 * 60 * 60_000;

export interface Updates {
  status(): AppUpdate;
  install(): void;
  check(): void;
}

/**
 * Starts looking for updates. `onReady` runs once a new version is downloaded (the tray and a notification say so);
 * `beforeInstall` stops the server cleanly before the installer takes over.
 */
export function startUpdates(o: { version: string; log: (line: string) => void; onReady: (version: string) => void; beforeInstall: () => Promise<void> }): Updates {
  let state: AppUpdate = { state: "idle", current: o.version };
  const set = (next: Partial<AppUpdate>) => (state = { ...state, ...next, current: o.version });

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = { info: (m: unknown) => o.log(`[update] ${m}`), warn: (m: unknown) => o.log(`[update] ${m}`), error: (m: unknown) => o.log(`[update] error ${m}`), debug: () => {} };

  autoUpdater.on("checking-for-update", () => set({ state: state.state === "ready" ? "ready" : "checking", checkedAt: new Date().toISOString() }));
  autoUpdater.on("update-not-available", () => state.state !== "ready" && set({ state: "idle", message: undefined }));
  autoUpdater.on("update-available", (i) => set({ state: "downloading", version: i.version, percent: 0, message: undefined }));
  autoUpdater.on("download-progress", (p) => set({ state: "downloading", percent: Math.round(p.percent) }));
  autoUpdater.on("update-downloaded", (i) => {
    set({ state: "ready", version: i.version, percent: 100 });
    o.onReady(i.version);
  });
  autoUpdater.on("error", (e) => {
    // No internet, or GitHub can't be reached: say so quietly and try again at the next check.
    if (state.state !== "ready") set({ state: "error", message: (e as Error)?.message?.split("\n")[0]?.slice(0, 200) });
  });

  const check = () => void autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 15_000);
  setInterval(check, EVERY_MS);

  return {
    status: () => state,
    check,
    install: () => {
      if (state.state !== "ready") return;
      void o.beforeInstall().finally(() => autoUpdater.quitAndInstall(true, true));
    },
  };
}
