"""Fix 2 for flow-mcp: concurrent generations (used by flow_mcp_patch.py).

Upstream flow-mcp submits one generation, waits until it has rendered and downloaded, pauses 25-70 s, then
submits the next. Flow itself renders many generations at the same time, so a reel of eight clips took eight
render times plus the pauses. With this fix the queue submits each generation as soon as the previous one is
in Flow's hands (a 3-8 s pause between clicks), and every job then waits for and downloads its own tiles.

The browser is shared, so a job holds it only while it fills the composer and clicks Start, and while it
renames or downloads a tile. Tiles are found by position: Flow puts each new tile at the top of the grid in
submission order and retries a failed tile in place, so a job's tiles sit below exactly the tiles submitted
after it. Anything that edits, continues, runs the agent or needs an earlier job's output still waits for
everything in flight. Don't generate by hand in the same project while jobs are running.
"""
from __future__ import annotations

MARK2 = "/* reels-auto patch: concurrent */"

FLOW_HEAD_OLD = "export async function runGeneration(job: Job): Promise<string[]> {\n  const state = await getFlowState();"
FLOW_HEAD_NEW = MARK2 + r'''
// Flow renders many generations at once, so a job holds the browser only while it fills the composer and
// clicks Start (and later while it renames and downloads). In between, other jobs are submitted. Tiles are
// found by position: Flow puts each new tile at the top of the grid, in submission order, and a failed tile
// is retried in place, so a job's tiles sit below exactly the tiles submitted after it.
let uiChain: Promise<unknown> = Promise.resolve();
function withUi<T>(fn: () => Promise<T>): Promise<T> {
  const run = uiChain.then(fn, fn);
  uiChain = run.catch(() => {});
  return run;
}
let ourTiles = 0;
let tilesInFlight = 0;
interface Submitted { page: Page; seq: number; variants: number; ahead: number }

export async function runGeneration(job: Job): Promise<string[]> {
  const sub = await withUi(() => submitGeneration(job));
  markSubmitted(job.id);
  try {
    return await collectGeneration(job, sub);
  } finally {
    tilesInFlight -= sub.variants;
  }
}

async function collectGeneration(job: Job, sub: Submitted): Promise<string[]> {
  const s = job.params;
  const { page, seq, variants } = sub;
  const base = s.type === "image" ? IMAGE_TIMEOUT_MS : VIDEO_TIMEOUT_MS;
  // Flow may render a long batch partly one after another, so the limit grows with what was ahead of us.
  const limit = base + sub.ahead * 90_000;
  const deadline = Date.now() + limit;
  let retriesLeft = s.retries ?? 1;
  let ids: string[] = [];
  for (;;) {
    await new Promise((r) => setTimeout(r, 4000));
    const from = ourTiles - seq - variants;
    const tiles = await withUi(async () => {
      await scrollToTop(page);
      return page.evaluate(
        ([js, a, n]: [string, number, number]) =>
          [...document.querySelectorAll("flow-grid-tile-container")].slice(a, a + n).map((t) => ({
            id: (eval(js) as (t: Element) => string | undefined)(t),
            error: Boolean(t.querySelector("flow-error-tile")),
            pct: (t as HTMLElement).innerText.match(/\d+%/)?.[0],
          })),
        [TILE_ID_JS, from, variants] as [string, number, number],
      );
    });
    const bad = tiles.findIndex((t) => t.error);
    if (bad >= 0) {
      if (retriesLeft-- > 0) {
        job.progress = "Flow failed, retrying";
        const ok = await withUi(() => retryErrorTile(page, page.locator("flow-grid-tile-container").nth(from + bad)));
        if (ok) continue;
      }
      throw new Error(`Flow failed this generation ("Sorry, this image/video failed to generate"). Nothing was charged. Try again later or reword the prompt.`);
    }
    if (tiles.length === variants && tiles.every((t) => t.id && !t.pct)) {
      ids = tiles.map((t) => t.id!);
      break;
    }
    job.progress = tiles.map((t) => t.pct).filter(Boolean).join(", ") || "rendering in Flow";
    if (Date.now() > deadline) throw new Error(`Timed out after ${Math.round(limit / 1000)}s waiting for Flow to finish.`);
  }
  job.progress = undefined;

  mkdirSync(s.output_dir, { recursive: true });
  const files: string[] = [];
  for (const [i, id] of ids.entries()) {
    const label = ids.length > 1 ? `${s.file_stem}-v${i + 1}` : s.file_stem;
    const stem = join(s.output_dir, label);
    const title = `${basename(s.output_dir)}-${label}`;
    // Flow often gives several tiles the same default title, so a tile is renamed by its position first; the
    // unique name is then the handle for the download (and for later lookups). Falls back to the media id.
    const renamed = await withUi(async () => {
      await scrollToTop(page);
      const at = page.locator("flow-grid-tile-container").nth(ourTiles - seq - variants + i);
      return renameTile(page, at, title);
    }).catch(() => false);
    if (renamed) job.note = [job.note, `renamed in Flow to ${title}`].filter(Boolean).join(" · ");
    const handle = renamed ? `title:${title}` : id;
    // Until Flow has finished rendering, a tile's menu offers only Delete: retry the download, never the
    // generation, and leave the browser to other jobs while waiting.
    for (;;) {
      try {
        files.push(...(await withUi(() => downloadMedia(page, handle, stem, s.download_quality))));
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!/no Download item|menu did not open/i.test(msg) || Date.now() > deadline) throw err;
        job.progress = "still rendering in Flow";
        await page.keyboard.press("Escape").catch(() => {});
        await new Promise((r) => setTimeout(r, 10_000));
      }
    }
  }
  job.progress = undefined;
  return files;
}

async function submitGeneration(job: Job): Promise<Submitted> {
  const state = await getFlowState();'''

FLOW_TAIL_START = "  const before = await mediaIds(page);\n  await start.click();\n"
FLOW_TAIL_END = "  return files;\n}\n"
FLOW_TAIL_NEW = r'''  // How many tiles sit above the first one that was already there: rises once Flow has placed the new tile.
  const above = (known: string[]) =>
    page.evaluate(
      ([ids, js]: [string[], string]) => {
        const seen = new Set(ids);
        const all = [...document.querySelectorAll("flow-grid-tile-container")];
        const i = all.findIndex((t) => {
          const id = (eval(js) as (t: Element) => string | undefined)(t);
          return Boolean(id && seen.has(id));
        });
        return i < 0 ? all.length : i;
      },
      [known, TILE_ID_JS] as [string[], string],
    );
  const before = await mediaIds(page);
  const was = await above(before);
  await start.click();
  const variants = s.variants ?? 1;
  const seq = ourTiles;
  ourTiles += variants;
  const ahead = tilesInFlight;
  tilesInFlight += variants;
  // Wait until Flow has put the new tile(s) in the grid, so the next submission lands above them.
  const until = Date.now() + 45_000;
  while (Date.now() < until && (await above(before)) < was + variants) await pause(page, 1000);
  await pause(page, 1500);
  return { page, seq, variants, ahead };
}
'''

QUEUE_WORK_START = "  private async work(): Promise<void> {"
QUEUE_WORK_NEW = '''  private inflight = new Set<Promise<void>>();

  // Generations are submitted one after another (a short pause between clicks) and then render in Flow at the
  // same time; each job resolves when its own files are downloaded. Jobs that drive Flow in other ways (edit,
  // continue, agent) or need an earlier job's output wait until everything in flight has finished.
  private async work(): Promise<void> {
    if (this.working) return;
    this.working = true;
    try {
      for (;;) {
        const job = this.list().find((j) => j.status === "queued");
        if (!job) return;
        const p = job.params;
        if (p.chain_from || p.reference_from || p.continue_from || p.agent_scenes || p.edit_asset) {
          while (this.inflight.size) await Promise.all([...this.inflight]);
        }
        if (this.lastFinished) {
          const pause = PAUSE_MIN_MS + Math.random() * (PAUSE_MAX_MS - PAUSE_MIN_MS);
          const remaining = this.lastFinished + pause - Date.now();
          if (remaining > 0) {
            this.pausedReason = `pacing: next submission in ${Math.ceil(remaining / 1000)}s`;
            await new Promise((r) => setTimeout(r, remaining));
            this.pausedReason = null;
          }
        }
        if (job.status !== "queued") continue;
        job.status = "running";
        job.attempts++;
        const submitted = new Promise<void>((r) => SUBMITTED.set(job.id, r));
        const run: Promise<void> = this.runner(job)
          .then((files) => {
            job.files = files;
            job.status = "done";
            job.error = undefined;
          })
          .catch((err) => {
            job.error = err instanceof Error ? err.message : String(err);
            // Failed tiles are already retried inside Flow (its own Retry button); only an agent that produced
            // nothing, or a tile Flow failed without charging, is re-queued. Timeouts are never retried
            // automatically: they may still have spent credits.
            const retryable = /agent finished without creating|failed to generate/i.test(job.error);
            job.status = retryable && job.attempts <= (job.params.retries ?? 1) ? "queued" : "failed";
          })
          .finally(() => {
            SUBMITTED.delete(job.id);
            if (job.status !== "queued") job.finishedAt = new Date().toISOString();
            this.inflight.delete(run);
            if (job.status === "queued") void this.work();
          });
        this.inflight.add(run);
        await Promise.race([submitted, run]);
        this.lastFinished = Date.now();
      }
    } finally {
      this.working = false;
    }
  }
}
'''
QUEUE_HELPER = MARK2 + '''
const SUBMITTED = new Map<string, () => void>();
// Called by a runner once its generation is in Flow's hands; the queue then moves on to the next job.
export function markSubmitted(id: string): void {
  SUBMITTED.get(id)?.();
}

'''
QUEUE_PAUSE = [("FLOW_MCP_PAUSE_MIN_S ?? 25", "FLOW_MCP_PAUSE_MIN_S ?? 3"), ("FLOW_MCP_PAUSE_MAX_S ?? 70", "FLOW_MCP_PAUSE_MAX_S ?? 8")]
QUEUE_ANCHOR = "export class JobQueue {"
IMPORT_OLD = 'import type { Job } from "./queue.js";'
IMPORT_NEW = 'import { markSubmitted, type Job } from "./queue.js";'


def applied(flow: str, queue: str) -> bool:
    return MARK2 in flow and MARK2 in queue


def matches(flow: str, queue: str) -> bool:
    return all(x in flow for x in (FLOW_HEAD_OLD, FLOW_TAIL_START, IMPORT_OLD)) and all(
        x in queue for x in (QUEUE_WORK_START, QUEUE_ANCHOR, *(o for o, _ in QUEUE_PAUSE))
    )


def apply(flow: str, queue: str) -> tuple[str, str]:
    """Both texts with \\n line endings; returns the patched texts."""
    flow = flow.replace(IMPORT_OLD, IMPORT_NEW).replace(FLOW_HEAD_OLD, FLOW_HEAD_NEW, 1)
    a = flow.index(FLOW_TAIL_START)
    b = flow.index(FLOW_TAIL_END, a) + len(FLOW_TAIL_END)
    flow = flow[:a] + FLOW_TAIL_NEW + flow[b:]
    queue = queue[: queue.index(QUEUE_WORK_START)] + QUEUE_WORK_NEW
    for o, n in QUEUE_PAUSE:
        queue = queue.replace(o, n)
    queue = queue.replace(QUEUE_ANCHOR, QUEUE_HELPER + QUEUE_ANCHOR, 1)
    return flow, queue
