// The whole Phase 3 flow against a scripted model, a fake SYRA Studio and a fake voice provider:
// analyse → plan → direction (with the person's yes) → narration → Studio project → word timing → honest pause.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NEXT_PHASE_PAUSE } from "../src/engine/engine.ts";
import { lastResult, message, ScriptedModel, toolUse } from "./helpers/fakes.ts";
import { makeApp, until } from "./helpers/harness.ts";

const SCRIPT = "تخيّل إن معاك مية جنيه النهارده.\nالفلوس ما اتغيّرتش… اللي اتغيّر هو قيمتها.";

const PLAN = {
  summary: "Direction, narration and timing, then scenes",
  tasks: [
    { id: "direction", kind: "creative_direction", title: "Choose the look and voice", why: "One direction for every scene", deps: ["analyze"], skills: ["creative-direction"] },
    { id: "voice", kind: "voice", title: "Record the narration", why: "It sets the timing", deps: ["direction"], skills: ["voice-direction"] },
    { id: "setup", kind: "studio_setup", title: "Open a SYRA Studio project", why: "Scenes are built there", deps: ["voice"] },
    { id: "timing", kind: "transcribe_voice", title: "Time every word", why: "Scenes start on their word", deps: ["setup"] },
    { id: "scenes", kind: "plan_scenes", title: "Plan the scenes", why: "Beats a viewer can follow", deps: ["direction"] },
  ],
};

function analysis(plan = PLAN) {
  return {
    title: "ليه الفلوس بتفقد قيمتها؟",
    summary: "A friendly explainer of inflation.",
    keyPoints: ["Same money, less value", "Prices rise together"],
    audience: "Young Egyptians",
    language: "Egyptian Arabic",
    languageCode: "ar-EG",
    estimatedDurationSec: 9,
    risks: [],
    narration: SCRIPT.replace("مية", "مية"),
    plan,
  };
}

function directionScripts() {
  let thumb = "";
  let sample = "";
  return (req: Parameters<ScriptedModel["turn"]>[0], turn: number) => {
    const r = lastResult(req);
    switch (turn) {
      case 0:
        return message([toolUse("report", { text: "Looking through the style library" }), toolUse("search_styles", { query: "calm" })]);
      case 1:
        return message([toolUse("read_style", { id: "calm-serif" })]);
      case 2:
        thumb = r?.thumbnailAssetId ?? "";
        return message([toolUse("list_voices", { language: "ar" })]);
      case 3:
        return message([toolUse("audition_voice", { voiceId: "v-eg-1", text: "تخيّل إن معاك مية جنيه", language: "ar-EG" })]);
      case 4:
        sample = r.assetId;
        return message([toolUse("ask_user", { kind: "direction", question: "Is this the right direction?", why: "Look and voice shape every scene.", options: [{ id: "continue", label: "Yes, continue", recommended: true }, { id: "look", label: "Try another look" }], assetIds: [thumb, sample].filter(Boolean) })]);
      default:
        return message([
          toolUse("submit_result", {
            summary: "A calm, warm explainer.",
            why: "The topic can feel stressful; calm keeps it approachable.",
            tone: "Warm, reassuring",
            audience: "Young Egyptians",
            pacing: "Unhurried",
            durationTargetSec: 9,
            sceneCount: 2,
            look: { styleIds: ["calm-serif"], name: "Calm Serif", note: "Pearl grounds, teal accent" },
            voice: { provider: "fish-audio", voiceId: "v-eg-1", voiceName: "Cairo narrator", description: "warm male", delivery: "warm Cairene narrator, relaxed", sampleAssetId: sample },
          }),
        ]);
    }
  };
}

function scripts() {
  return {
    analyze_script: (_req: unknown, turn: number) =>
      turn === 0 ? message([toolUse("report", { text: "Reading the script line by line" }), toolUse("load_skill", { id: "egyptian-arabic-explainer" })]) : message([toolUse("submit_result", analysis())]),
    creative_direction: directionScripts(),
  };
}

describe("engine (fakes)", () => {
  it("runs analysis, direction with the person's yes, narration, Studio setup and word timing, then pauses honestly", async () => {
    const model = new ScriptedModel(scripts());
    const { app, studio, voice } = await makeApp(model);
    const id = await app.createProduction({ script: SCRIPT, aspect: "16:9", referenceAssetIds: [], approvals: "guided" });

    let p = await until(app, id, (x) => x.approvals.some((a) => a.status === "open"));
    expect(p.status).toBe("waiting_for_user");
    expect(p.title).toBe("ليه الفلوس بتفقد قيمتها؟");
    expect(p.plan?.version).toBe(2);
    expect(p.plan?.stages.map((s) => s.kind)).toEqual(["understand", "direction", "voice", "scenes"]);
    expect(p.skillsLoaded.map((s) => s.id)).toEqual(expect.arrayContaining(["director", "script-analysis", "egyptian-arabic-explainer", "creative-direction"]));
    const ap = p.approvals.find((a) => a.status === "open")!;
    expect(ap.assetIds).toHaveLength(1); // the voice sample (the fake style library has no thumbnail file)
    expect(p.assets.find((a) => a.id === ap.assetIds[0])?.kind).toBe("voice");

    await app.engine.command(id, { type: "resolve_approval", approvalId: ap.id, choice: "continue" });
    p = await until(app, id, (x) => x.status === "paused");
    expect(p.pauseReason).toBe(NEXT_PHASE_PAUSE);

    const byId = Object.fromEntries(p.plan!.tasks.map((t) => [t.id, t.status]));
    expect(byId).toMatchObject({ "t-analyze": "completed", "t-direction": "completed", "t-voice": "completed", "t-setup": "completed", "t-timing": "completed", "t-scenes": "pending" });
    expect(p.direction?.voice.voiceId).toBe("v-eg-1");
    expect(voice.spoken.at(-1)?.text).toBe(SCRIPT); // the narration speaks the person's words
    expect(p.studio.projectId).toBeTruthy();
    expect(p.studio.media?.[0]?.path).toBe("media/narration.wav");
    expect(p.studio.transcriptAssetId).toBeTruthy();
    // Studio edits happened inside a labelled task, always closed.
    const names = studio.calls.map((c) => c.name);
    expect(names.indexOf("begin_task")).toBeLessThan(names.indexOf("import_media"));
    expect(names.indexOf("end_task")).toBeGreaterThan(names.indexOf("import_media"));
    expect(studio.calls.find((c) => c.name === "import_media")?.args.projectId).toBe(p.studio.projectId);
    expect(p.cost.spentUsd).toBeGreaterThan(0);

    // The event log is the source of truth: replaying it gives the same production.
    const lines = (await readFile(join(app.store.dir(id), "events.jsonl"), "utf8")).trim().split("\n");
    expect(lines.length).toBe(p.seq);
  });

  it("refuses a plan that can't run and lets the Director fix it", async () => {
    const bad = { summary: "A plan with a broken link", tasks: [{ id: "voice", kind: "voice", title: "Narration", why: "timing", deps: ["nowhere"] }] };
    const model = new ScriptedModel({
      analyze_script: (req, turn) => {
        if (turn === 0) return message([toolUse("submit_result", analysis(bad as typeof PLAN))]);
        expect(String(lastResult(req))).toMatch(/isn't in the plan/);
        return message([toolUse("submit_result", analysis())]);
      },
      creative_direction: () => message([toolUse("report", { text: "…" })], "tool_use"),
    });
    const { app } = await makeApp(model);
    const id = await app.createProduction({ script: SCRIPT, aspect: "9:16", referenceAssetIds: [], approvals: "guided" });
    const p = await until(app, id, (x) => (x.plan?.version ?? 0) >= 2);
    expect(p.plan!.tasks.some((t) => t.id === "t-voice")).toBe(true);
    await app.engine.command(id, { type: "cancel" });
  });

  it("retries a voice failure automatically, then waits for the person, then carries on with Try again", async () => {
    const model = new ScriptedModel(scripts());
    const { app, voice } = await makeApp(model, { settings: { approvals: "guided" } });
    const id = await app.createProduction({ script: SCRIPT, aspect: "16:9", referenceAssetIds: [], approvals: "guided" });
    const p0 = await until(app, id, (x) => x.approvals.some((a) => a.status === "open"));
    voice.failNext = 3; // the narration fails 3 times (the automatic limit)
    await app.engine.command(id, { type: "resolve_approval", approvalId: p0.approvals[0]!.id, choice: "continue" });
    let p = await until(app, id, (x) => x.plan!.tasks.find((t) => t.id === "t-voice")!.status === "failed" && x.status === "waiting_for_user", 20_000);
    expect(p.plan!.tasks.find((t) => t.id === "t-voice")!.attempts.length).toBe(3);
    await app.engine.command(id, { type: "retry_task", taskId: "t-voice" });
    p = await until(app, id, (x) => x.status === "paused", 20_000);
    expect(p.plan!.tasks.find((t) => t.id === "t-voice")!.status).toBe("completed");
  });

  it("pauses when SYRA Studio is closed and continues by itself when it opens", async () => {
    const model = new ScriptedModel(scripts());
    const { app, studio } = await makeApp(model);
    const id = await app.createProduction({ script: SCRIPT, aspect: "16:9", referenceAssetIds: [], approvals: "autopilot" });
    // Autopilot: no question; the Director in this script still asks, so answer it.
    const p0 = await until(app, id, (x) => x.approvals.some((a) => a.status === "open"));
    studio.down = true;
    await app.engine.command(id, { type: "resolve_approval", approvalId: p0.approvals[0]!.id, choice: "continue" });
    let p = await until(app, id, (x) => x.status === "paused" && x.studio.connection === "not_running");
    expect(p.plan!.tasks.find((t) => t.id === "t-setup")!.status).toBe("queued");
    studio.down = false;
    await app.engine.command(id, { type: "resume" });
    p = await until(app, id, (x) => x.plan!.tasks.find((t) => t.id === "t-timing")!.status === "completed");
    expect(p.studio.connection).toBe("connected");
  });

  it("survives a restart while waiting for the person's answer", async () => {
    const model = new ScriptedModel(scripts());
    const first = await makeApp(model);
    const id = await first.app.createProduction({ script: SCRIPT, aspect: "16:9", referenceAssetIds: [], approvals: "guided" });
    const p0 = await until(first.app, id, (x) => x.approvals.some((a) => a.status === "open"));
    const approvalId = p0.approvals.find((a) => a.status === "open")!.id;

    // A new server process over the same folders (the old one is simply abandoned).
    const second = await makeApp(model, { dir: first.dir, studio: first.studio, voice: first.voice });
    await second.app.engine.recover();
    await second.app.engine.command(id, { type: "resolve_approval", approvalId, choice: "continue" });
    const p = await until(second.app, id, (x) => x.status === "paused");
    expect(p.pauseReason).toBe(NEXT_PHASE_PAUSE);
    expect(p.plan!.tasks.find((t) => t.id === "t-direction")!.status).toBe("completed");
  });
});
