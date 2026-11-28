// Live checks against the SYRA Studio running on this PC. SYRA Studio must be open.
//   npm run test:live                         read-only: connection, contract, tools, style library
//   $env:LIVE_STUDIO_WRITE="1"; npm run test:live
//                                             also creates a project named "SYRA Flow integration test …" in Studio's
//                                             projects folder, imports a 2-second tone, writes a 3-second composition,
//                                             lints it, captures a frame and renders a draft MP4. Nothing else is touched.

import { mkdtemp, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { defaultPaths } from "../../src/config/paths.ts";
import { REQUIRED_TOOLS, StudioClient } from "../../src/studio/client.ts";
import { StudioSession } from "../../src/studio/session.ts";
import { toneWav } from "../helpers/wav.ts";

const studio = new StudioClient(defaultPaths().studioTokenFile);
const write = process.env.LIVE_STUDIO_WRITE === "1";

describe("SYRA Studio (live)", () => {
  it("connects, speaks contract 0 and has every tool the production needs", async () => {
    const state = await studio.connect();
    expect(state, studio.lastError ?? "").toBe("connected");
    expect(studio.info?.contractVersion).toBe("0");
    for (const t of REQUIRED_TOOLS) expect(studio.info?.tools).toContain(t);
    console.log(`SYRA Studio ${studio.info?.version}, HyperFrames ${studio.info?.hyperframes}, ${studio.info?.tools.length} tools`);
  });

  it("lists the style library without a project", async () => {
    const r = await studio.call("list_styles", {});
    const cards = r.json?.styles ?? r.json?.cards ?? r.json;
    expect(Array.isArray(cards) ? cards.length : Object.keys(r.json ?? {}).length).toBeGreaterThan(0);
    const one = await studio.call("get_style", { id: "calm-serif" });
    expect(one.text.length).toBeGreaterThan(200);
  });

  it.runIf(write)("creates a project, imports audio, writes a composition, lints, sees a frame and renders a draft", async () => {
    // LIVE_STUDIO_PROJECT_DIR reuses an earlier test project instead of creating another one.
    const reuse = process.env.LIVE_STUDIO_PROJECT_DIR;
    const title = `SYRA Flow integration test ${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`;
    const created = reuse
      ? await studio.call("open_project", { path: reuse }, 180_000)
      : await studio.call("create_project", { title, format: "landscape", fps: 30 }, 180_000);
    const projectId: string = created.json?.projectId ?? created.json?.project?.projectId;
    const dir: string = created.json?.dir ?? created.json?.project?.dir ?? reuse;
    expect(projectId, created.text).toBeTruthy();
    console.log(`project: ${dir}`);
    const s = new StudioSession(studio, projectId);

    const tmp = await mkdtemp(join(tmpdir(), "syra-flow-"));
    const wav = join(tmp, "tone.wav");
    await writeFile(wav, toneWav(2, 440));

    await s.withTask("Integration test", async () => {
      const imported = await s.call("import_media", { paths: [wav] }, 600_000);
      const mediaPath: string = imported.json?.imported?.[0]?.path;
      expect(mediaPath, imported.text).toBeTruthy();

      const compName = `flow-test-${Date.now().toString(36)}`;
      const comp = await s.call("create_composition", { name: compName, width: 1920, height: 1080, duration: 3 });
      const compPath: string = comp.json?.path ?? `compositions/${compName}.html`;
      await s.call("write_file", { path: compPath, label: "Test card", content: testComposition(compName) });
      await s.call("add_clip", { src: compPath, start: 0, duration: 3, track: 1 });
      await s.call("add_clip", { src: mediaPath, start: 0, track: 0 });
    });

    const lint = await s.call("lint", {});
    console.log("lint:", JSON.stringify(lint.json).slice(0, 400));
    expect(lint.json?.blocksRender ?? false).toBe(false);

    const frame = await s.call("render_frame", { time: 1.5 }, 300_000);
    expect(frame.images.length).toBe(1);

    const r = await s.call("render", { preset: "draft", range: { start: 0, end: 3 } }, 180_000);
    const jobId: string = typeof r.json?.job === "string" ? r.json.job : r.json?.job?.id;
    expect(jobId, r.text).toBeTruthy();
    const done = await s.followJob(jobId, (u) => console.log(`render ${Math.round(u.fraction * 100)}% ${u.label}`));
    expect(done.status, done.error).toBe("complete");
    const out = done.file?.path ?? "";
    const full = /^[a-z]:\\/i.test(out) ? out : join(dir, out);
    expect((await stat(full)).size).toBeGreaterThan(1000);
    console.log(`rendered: ${full}`);
  });
});

function testComposition(id: string): string {
  return `<template id="${id}-template">
<div data-composition-id="${id}" data-width="1920" data-height="1080" data-duration="3" style="position: relative; width: 1920px; height: 1080px; overflow: hidden; background: #f3f6f4;">
  <style>
    [data-composition-id="${id}"] .t { position: absolute; left: 0; right: 0; top: 440px; text-align: center; font-family: Arial, sans-serif; font-size: 120px; color: #123b3a; }
  </style>
  <div class="t" id="${id}-title">SYRA Creative Flow</div>
  <script>
    window.__timelines = window.__timelines || {};
    const tl = gsap.timeline({ paused: true });
    tl.from("#${id}-title", { y: 60, opacity: 0, duration: 0.8, ease: "power2.out" }, 0);
    window.__timelines["${id}"] = tl;
  </script>
</div>
</template>`;
}
