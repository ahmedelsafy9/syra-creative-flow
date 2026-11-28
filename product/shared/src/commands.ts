// What the UI can ask for (docs/01-architecture.md §9). Each maps to one POST on the application API; the mock
// source answers them by emitting the same events the real server will.

export type Command =
  | { type: "pause" }
  | { type: "resume" }
  | { type: "cancel" }
  | { type: "resolve_approval"; approvalId: string; choice: string; note?: string }
  | { type: "change_instructions"; text: string }
  | { type: "retry_task"; taskId: string }
  | { type: "regenerate_task"; taskId: string; note?: string }
  | { type: "replace_asset"; assetId: string; fileName: string }
  | { type: "open_in_studio" }
  | { type: "render" };

export type CommandType = Command["type"];

/** The API route each command uses, for the real client. */
export function commandRoute(productionId: string, c: Command): { method: "POST"; path: string; body?: unknown } {
  const base = `/api/productions/${encodeURIComponent(productionId)}`;
  switch (c.type) {
    case "pause":
    case "resume":
    case "cancel":
    case "render":
      return { method: "POST", path: `${base}/${c.type}` };
    case "open_in_studio":
      return { method: "POST", path: `${base}/open-in-studio` };
    case "resolve_approval":
      return { method: "POST", path: `${base}/approvals/${encodeURIComponent(c.approvalId)}`, body: { choice: c.choice, note: c.note } };
    case "change_instructions":
      return { method: "POST", path: `${base}/instructions`, body: { text: c.text } };
    case "retry_task":
      return { method: "POST", path: `${base}/tasks/${encodeURIComponent(c.taskId)}/retry` };
    case "regenerate_task":
      return { method: "POST", path: `${base}/tasks/${encodeURIComponent(c.taskId)}/regenerate`, body: { note: c.note } };
    case "replace_asset":
      return { method: "POST", path: `${base}/assets/${encodeURIComponent(c.assetId)}/replace`, body: { fileName: c.fileName } };
  }
}
