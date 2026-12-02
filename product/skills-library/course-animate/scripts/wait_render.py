#!/usr/bin/env python3
"""Wait for a SYRA Studio render to land on disk, without burning tool calls on job_status.

SYRA Studio renders one job at a time, so with a whole course queued a lesson's render can wait an hour or more
behind the others. A lesson session calls this in the foreground, again and again, until it says the file is done:

  python wait_render.py "<project folder>/renders/<file>.mp4" [--max-wait 540]

Exit codes:
  0  the file exists and its size has not changed for --stable seconds (call job_status once to confirm "complete")
  3  still waiting after --max-wait seconds (default 540, under the shell's 10-minute limit): call job_status to see
     the queue position, then run this again
  4  --give-up-after reached (default 20 h since the first call for this file: with several courses queued, a
     render can wait many hours): the render is stuck; say so
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("file")
    ap.add_argument("--max-wait", type=float, default=540)
    ap.add_argument("--stable", type=float, default=30)
    ap.add_argument("--give-up-after", type=float, default=20 * 3600)
    a = ap.parse_args()
    f = Path(a.file)
    marker = f.with_name(f.name + ".waiting.json")
    first = time.time()
    if marker.exists():
        try:
            first = json.loads(marker.read_text(encoding="utf-8"))["first"]
        except Exception:
            pass
    else:
        try:
            marker.parent.mkdir(parents=True, exist_ok=True)
            marker.write_text(json.dumps({"first": first}), encoding="utf-8")
        except OSError:
            pass
    t0, last_size, since = time.time(), -1, None
    while time.time() - t0 < a.max_wait:
        if f.exists():
            size = f.stat().st_size
            if size > 0 and size == last_size:
                if since and time.time() - since >= a.stable:
                    marker.unlink(missing_ok=True)
                    print(f"[wait_render] done: {f} ({size / 1e6:.1f} MB) after {(time.time() - first) / 60:.0f} min")
                    sys.exit(0)
            else:
                last_size, since = size, time.time()
        if time.time() - first > a.give_up_after:
            print(f"[wait_render] gave up after {(time.time() - first) / 3600:.1f} h: {f}")
            sys.exit(4)
        time.sleep(5)
    print(f"[wait_render] still waiting ({(time.time() - first) / 60:.0f} min so far): call job_status for the queue "
          f"position, then run this again")
    sys.exit(3)


if __name__ == "__main__":
    main()
