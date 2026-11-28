import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Production } from "@syra-flow/shared";
import { initialPlan, planFromDirector } from "../src/engine/plan.ts";
import { SkillCatalog } from "../src/skills/catalog.ts";
import { ProductionStore } from "../src/store/productionStore.ts";

const skillsDir = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../skills");

function production(id: string): Production {
  return {
    id, title: "t", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), status: "draft", seq: 0,
    input: { script: "x", language: "auto", aspect: "16:9", referenceAssetIds: [], approvals: "guided" },
    directorState: "idle", activity: [], plan: initialPlan(), scenes: [], studio: { connection: "unknown" }, assets: [], decisions: [], approvals: [], skillsLoaded: [], cost: { spentUsd: 0, limitUsd: 5 },
  };
}

describe("production store", () => {
  it("numbers events, saves them, and reloads the same production after a restart", async () => {
    const root = await mkdtemp(join(tmpdir(), "flow-store-"));
    const a = new ProductionStore(() => root);
    await a.loadAll();
    await a.create(production("p1"));
    await a.append("p1", { type: "director.started", data: {} });
    await a.append("p1", { type: "cost.recorded", data: { usd: 0.25, what: "x" } });
    expect(a.get("p1")!.seq).toBe(3);
    const b = new ProductionStore(() => root);
    await b.loadAll();
    expect(b.get("p1")).toEqual(a.get("p1"));
    expect(b.eventsAfter("p1", 1).map((e) => e.type)).toEqual(["director.started", "cost.recorded"]);
  });
});

describe("plan rules", () => {
  const base = initialPlan();
  const done = { ...base, tasks: base.tasks.map((t) => ({ ...t, status: "completed" as const })) };
  const v = () => undefined;
  const t = (id: string, kind: string, deps: string[] = ["analyze"]) => ({ id, kind, title: id, why: "because", deps, skills: [] }) as never;

  it("builds stages in the person's order and keeps finished work", () => {
    const plan = planFromDirector(done, [t("direction", "creative_direction"), t("voice", "voice", ["direction"]), t("scenes", "plan_scenes", ["direction"])], "s", v);
    expect(plan.version).toBe(2);
    expect(plan.stages.map((s) => s.kind)).toEqual(["understand", "direction", "voice", "scenes"]);
    expect(plan.tasks[0]!.status).toBe("completed");
  });

  it("refuses loops, unknown dependencies, duplicate ids and two renders", () => {
    expect(() => planFromDirector(done, [t("direction", "creative_direction", ["b"]), t("b", "voice", ["direction"])], "s", v)).toThrow(/loop/);
    expect(() => planFromDirector(done, [t("direction", "creative_direction", ["x"])], "s", v)).toThrow(/isn't in the plan/);
    expect(() => planFromDirector(done, [t("direction", "creative_direction"), t("direction", "voice")], "s", v)).toThrow(/share the id/);
    expect(() => planFromDirector(done, [t("direction", "creative_direction"), t("r1", "render"), t("r2", "render")], "s", v)).toThrow(/renders once/);
  });
});

describe("skill center", () => {
  it("loads the product's skills and shows the Director only their index", async () => {
    const c = new SkillCatalog(skillsDir);
    await c.load();
    expect(c.problems).toEqual([]);
    expect(c.all().map((s) => s.id)).toEqual(expect.arrayContaining(["director", "script-analysis", "creative-direction", "egyptian-arabic-explainer", "voice-direction", "explainer-video"]));
    expect(c.index()).not.toContain("## ");
    expect(c.forKind("creative_direction").map((s) => s.id)).toEqual(expect.arrayContaining(["director", "creative-direction", "voice-direction"]));
  });

  it("switches a skill off without touching its folder", async () => {
    const c = new SkillCatalog(skillsDir, () => ({ disabled: ["voice-direction"], enabled: [] }));
    await c.load();
    expect(c.get("voice-direction")).toBeUndefined();
    expect(c.index()).not.toContain("voice-direction");
  });
});
