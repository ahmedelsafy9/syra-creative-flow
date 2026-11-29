#!/usr/bin/env python3
"""Local fixes for flow-mcp (https://github.com/GTAI-1/flow-mcp), applied to the user's own checkout.

  python flow_mcp_patch.py <flow-mcp folder> [--check] [--no-build]

Idempotent: re-running it changes nothing; run it again after updating flow-mcp (setup.py does). It edits
src/flow.ts and src/queue.ts and rebuilds dist/ with `npm run build`. --check only reports whether the fixes are in.

Fix 1 · download-while-rendering
  flow-mcp treats a clip as finished as soon as its tile appears in the grid, then opens the tile menu to
  download it. While Flow is still rendering, that menu has only "Delete", so the job failed with "Flow's
  tile menu has no Download item" although the clip was paid for and finished a minute later. The fix
  retries the download (Escape, wait 10 s, try again) until Flow's own video time limit, so the job ends
  with the file instead of a false failure. Nothing is generated twice: only the download is retried.

Fix 2 · concurrent generations (flow_mcp_concurrent.py)
  Every generation is submitted as soon as the previous one is in Flow's hands, and all render at once.
"""
from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import flow_mcp_concurrent as concurrent  # noqa: E402

MARK = "/* reels-auto patch: downloadWhenReady */"
CALL_OLD = "files.push(...(await downloadMedia(page, id, stem, s.download_quality)));"
CALL_NEW = "files.push(...(await downloadWhenReady(page, id, stem, s.download_quality, job)));"
HELPER = MARK + '''
// A new tile shows up in the grid before Flow has finished rendering it; until then its menu offers only
// Delete. Retry the download (never the generation) until the video time limit instead of failing the job.
async function downloadWhenReady(page: Page, id: string, stem: string, quality: DownloadQuality | undefined, job?: Job): Promise<string[]> {
  const deadline = Date.now() + VIDEO_TIMEOUT_MS;
  for (;;) {
    try {
      return await downloadMedia(page, id, stem, quality);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/no Download item|menu did not open/i.test(msg) || Date.now() > deadline) throw err;
      if (job) job.progress = "still rendering in Flow";
      await page.keyboard.press("Escape").catch(() => {});
      await pause(page, 10_000);
    }
  }
}

'''
ANCHOR = "export async function downloadMedia("


def _read(path: Path) -> tuple[str, bool]:
    raw = path.read_bytes().decode("utf-8")
    return raw.replace("\r\n", "\n"), "\r\n" in raw


def _write(path: Path, text: str, crlf: bool) -> None:
    path.write_text(text.replace("\n", "\r\n") if crlf else text, encoding="utf-8", newline="")


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    root = Path(sys.argv[1]).resolve()
    src, qsrc = root / "src" / "flow.ts", root / "src" / "queue.ts"
    if not src.exists() or not qsrc.exists():
        print(f"[patch] {src} not found — is this a flow-mcp checkout?")
        return 1
    s, crlf = _read(src)
    q, qcrlf = _read(qsrc)
    fix1 = MARK in s
    fix2 = concurrent.applied(s, q)
    if "--check" in sys.argv:
        print(f"[patch] download-while-rendering fix: {'applied' if fix1 else 'NOT applied'}")
        print(f"[patch] concurrent generations fix: {'applied' if fix2 else 'NOT applied'}")
        return 0 if fix1 and fix2 else 1
    if fix1 and fix2:
        print("[patch] flow-mcp already patched")
        return 0
    if not fix1:
        if CALL_OLD not in s or ANCHOR not in s:
            print("[patch] flow-mcp's code has changed and the fix no longer matches — check whether upstream fixed it")
            return 1
        s = s.replace(CALL_OLD, CALL_NEW).replace(ANCHOR, HELPER + ANCHOR, 1)
    if not fix2:
        if not concurrent.matches(s, q):
            print("[patch] flow-mcp's queue has changed and the concurrent fix no longer matches")
            return 1
        s, q = concurrent.apply(s, q)
    _write(src, s, crlf)
    _write(qsrc, q, qcrlf)
    if "--no-build" in sys.argv:  # tests, or a build you run yourself
        print("[patch] applied to src/ (not rebuilt)")
        return 0
    npm = shutil.which("npm.cmd") or shutil.which("npm")
    r = subprocess.run([npm, "run", "build"], cwd=root, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stdout[-1500:], r.stderr[-1500:])
        print("[patch] build failed — restoring the original files")
        subprocess.run(["git", "checkout", "--", "src/flow.ts", "src/queue.ts"], cwd=root)
        return 1
    print("[patch] applied and rebuilt: generations run in parallel and downloads wait for Flow to finish")
    return 0


if __name__ == "__main__":
    sys.exit(main())
