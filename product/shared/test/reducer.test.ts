import { describe, expect, it } from "vitest";
import { applyEvent, replay, stageState, stageViews, type FlowEvent, type NewEvent, type Production, type Task } from "../src/index.ts";

const T0 = Date.parse("2026-11-27T10:00:00Z");

function base(): Production {
  return {
    id: "p1",
    title: "Test",
    createdAt: new Date(T0).toISOString(),
    updatedAt: new Date(T0).toISOString(),
    status: "draft",
    seq: 0,
    input: { script: "x", language: "ar-EG", aspect: "16:9", referenceAssetIds: [], approvals: "guided" },
    directorState: "idle",
    activity: [],
    scenes: [],
    studio: { connection: "unknown" },
    assets: [],
    decisions: [],
    approvals: [],
    skillsLoaded: [],
    cost: { spentUsd: 0, limitUsd: null },
  };
}

function task(id: string, stageId: string, deps: string[] = []): Task {
  return { id, stageId, kind: "voice", title: id, why: "", deps, status: "pending", executor: "capability", skills: [], attempts: [] };
}

function events(list: NewEvent[]): FlowEvent[] {
  return list.map((e, i) => ({ ...e, seq: i + 1, at: new Date(T0 + i * 1000).toISOString(), productionId: "p1" }) as FlowEvent);
}

const plan = {
  version: 1,
  summary: "",
  stages: [
    { id: "s1", kind: "voice" as const, title: "Voice", blurb: "", taskIds: ["a"] },
    { id: "s2", kind: "build" as const, title: "Build", blurb: "", taskIds: ["b", "c"] },
  ],
  tasks: [task("a", "s1"), task("b", "s2", ["a"]), task("c", "s2", ["b"])],
};

describe("applyEvent", () => {
  it("rebuilds a production from its events, attempts and errors included", () => {
    const p = replay(
      events([
        { type: "production.created", data: { production: base() } },
        { type: "director.started", data: {} },
        { type: "plan.created", data: { plan } },
        { type: "task.started", taskId: "a", data: { attempt: 1 } },
        { type: "task.failed", taskId: "a", data: { error: { message: "Fish Audio did not answer", retryable: true } } },
        { type: "task.started", taskId: "a", data: { attempt: 2 } },
        { type: "task.completed", taskId: "a", data: { summary: "48 s of narration", costUsd: 0.04 } },
        { type: "cost.recorded", data: { usd: 0.04, what: "voice" } },
      ]),
    );
    const a = p.plan!.tasks[0]!;
    expect(p.status).toBe("running");
    expect(a.status).toBe("completed");
    expect(a.attempts).toHaveLength(2);
    expect(a.attempts[0]!.error?.message).toBe("Fish Audio did not answer");
    expect(a.attempts[1]!.costUsd).toBe(0.04);
    expect(p.cost.spentUsd).toBe(0.04);
    expect(p.seq).toBe(8);
  });

  it("ignores events it has already applied (SSE replay after reconnect)", () => {
    const list = events([
      { type: "production.created", data: { production: base() } },
      { type: "cost.recorded", data: { usd: 1, what: "x" } },
    ]);
    const once = replay(list);
    const twice = applyEvent(once, list[1]!);
    expect(twice.cost.spentUsd).toBe(1);
  });

  it("moves to waiting and back when an approval opens and is answered", () => {
    const approval = {
      id: "ap1", kind: "direction" as const, question: "Go?", why: "", options: [{ id: "go", label: "Go" }],
      assetIds: [], allowNote: false, status: "open" as const, createdAt: new Date(T0).toISOString(),
    };
    const p = replay(
      events([
        { type: "production.created", data: { production: base() } },
        { type: "director.started", data: {} },
        { type: "approval.required", data: { approval } },
      ]),
    );
    expect(p.status).toBe("waiting_for_user");
    const q = applyEvent(p, { seq: 4, at: new Date(T0 + 4000).toISOString(), productionId: "p1", type: "approval.resolved", data: { approvalId: "ap1", choice: "go" } });
    expect(q.status).toBe("running");
    expect(q.approvals[0]!.resolution?.choice).toBe("go");
  });
});

describe("stageState", () => {
  it("shows the most urgent state of a stage's tasks", () => {
    const t = (status: Task["status"]) => ({ ...task("x", "s"), status });
    expect(stageState([])).toBe("not_started");
    expect(stageState([t("pending")])).toBe("not_started");
    expect(stageState([t("queued")])).toBe("queued");
    expect(stageState([t("completed"), t("pending")])).toBe("running");
    expect(stageState([t("completed"), t("failed")])).toBe("failed");
    expect(stageState([t("running"), t("waiting_for_approval")])).toBe("waiting_for_approval");
    expect(stageState([t("completed"), t("completed")])).toBe("completed");
  });

  it("reports real progress across a multi-task stage", () => {
    const p = replay(
      events([
        { type: "production.created", data: { production: base() } },
        { type: "plan.created", data: { plan } },
        { type: "task.started", taskId: "b", data: { attempt: 1 } },
        { type: "task.completed", taskId: "b", data: {} },
        { type: "task.started", taskId: "c", data: { attempt: 1 } },
        { type: "task.progress", taskId: "c", data: { fraction: 0.5, label: "Scene 2 of 2" } },
      ]),
    );
    const build = stageViews(p)[1]!;
    expect(build.state).toBe("running");
    expect(build.fraction).toBeCloseTo(0.75);
    expect(build.line).toBe("Scene 2 of 2");
  });
});
