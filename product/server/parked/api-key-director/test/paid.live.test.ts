// Live checks that cost money. They run only with LIVE_PAID=1, and each one says what it spends.
//   $env:LIVE_PAID="1"; npm run test:live
//
//   Fish Audio: lists Arabic voices (free), then speaks one short Egyptian Arabic sentence (well under 1 US cent).
//   Director:   one real analyze_script task on a two-line script with Claude (a few US cents), needs the Anthropic key.

import { mkdtemp, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Secrets } from "../../src/config/secrets.ts";
import { FishVoice } from "../../src/capabilities/voice/fish.ts";
import { AnthropicModel, type ModelClient } from "../../src/director/model.ts";
import { makeApp, until } from "../helpers/harness.ts";

const paid = process.env.LIVE_PAID === "1";
const secrets = new Secrets();

describe.runIf(paid)("paid providers (live)", () => {
  it("Fish Audio speaks a short Egyptian Arabic sentence with an official Arabic voice", async () => {
    const fish = new FishVoice(secrets, () => "s2.1-pro");
    expect((await fish.availability()).ok, "Fish Audio key").toBe(true);
    const voices = await fish.listVoices("ar");
    console.log(`Arabic voices: ${voices.slice(0, 8).map((v) => v.name).join(", ")}`);
    expect(voices.length).toBeGreaterThan(0);
    const out = await mkdtemp(join(tmpdir(), "flow-fish-"));
    const text = "تخيّل إن معاك مية جنيه النهارده.";
    console.log(`estimated cost: $${fish.estimateUsd({ text, language: "ar-EG" })?.toFixed(5)}`);
    const r = await fish.speak({ text, language: "ar-EG", voiceId: voices[0]!.id }, { outDir: out, stem: "sample" });
    expect(r.output.durationSec).toBeGreaterThan(1);
    expect((await stat(join(out, r.files[0]!.file))).size).toBeGreaterThan(10_000);
    console.log(`sample: ${join(out, r.files[0]!.file)} (${r.output.durationSec}s, ${r.output.voiceName})`);
  });

  it("the Director analyses a short script with Claude and returns a plan that passes the engine's rules", async () => {
    expect(await secrets.has("anthropic"), "Anthropic key").toBe(true);
    const real = new AnthropicModel(secrets);
    // Only the analysis is real; any later Director task is refused here, so nothing else is spent.
    const model: ModelClient = {
      turn: (req) => (String(req.messages[0]?.content ?? "").includes("Kind: analyze_script") ? real.turn(req) : Promise.reject(new Error("stop after the analysis"))),
    };
    const { app } = await makeApp(model);
    const id = await app.createProduction({ script: "تخيّل إن معاك مية جنيه النهارده.\nالفلوس ما اتغيّرتش… اللي اتغيّر هو قيمتها.", aspect: "16:9", referenceAssetIds: [], approvals: "guided" });
    const p = await until(app, id, (x) => (x.plan?.version ?? 0) >= 2 || x.status === "failed", 5 * 60_000);
    await app.engine.command(id, { type: "cancel" });
    console.log(`title: ${p.title}\nplan: ${p.plan?.tasks.map((t) => t.kind).join(" → ")}\nactivity: ${p.activity.map((a) => a.text).join(" | ")}\ncost: $${p.cost.spentUsd}`);
    expect(p.status).not.toBe("failed");
    expect(p.analysis?.narration).toBeTruthy();
    expect(p.plan!.tasks.some((t) => t.kind === "creative_direction")).toBe(true);
  });
});
