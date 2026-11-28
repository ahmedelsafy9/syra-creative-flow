// Opening SYRA Studio for the person: launching the installed app hands the folder to a running instance
// (Studio is single-instance), so the same call opens Studio or brings a project to the front.

import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import type { StudioClient } from "./client.ts";

export async function openInStudio(studio: StudioClient, exe: string, projectDir?: string): Promise<"opened" | "launched" | "not_installed"> {
  if (projectDir && (await studio.connect()) === "connected") {
    try {
      await studio.call("open_project", { path: projectDir }, 120_000);
      return "opened";
    } catch {
      /* fall through to launching, which also fronts the window */
    }
  }
  try {
    await stat(exe);
  } catch {
    return "not_installed";
  }
  const child = spawn(exe, projectDir ? [projectDir] : [], { detached: true, stdio: "ignore", windowsHide: false });
  child.unref();
  // Give Studio time to start its MCP server, then connect.
  for (let i = 0; i < 30; i++) {
    await new Promise((ok) => setTimeout(ok, 2_000));
    if ((await studio.connect()) === "connected") break;
  }
  return "launched";
}
