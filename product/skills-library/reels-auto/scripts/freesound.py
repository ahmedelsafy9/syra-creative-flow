#!/usr/bin/env python3
"""Optional: real recorded sound effects from Freesound, CC0 only (no attribution, no licence risk).

  python freesound.py search "<words>" [--max 8] [--n 10]
  python freesound.py get <reel> <freesound id> [--name door-close]

Works out of the box: the skill's own Freesound key is built in. To use a different one, set
config.local.json → freesound_api_key or the FREESOUND_API_KEY environment variable. Downloads the high-quality preview (fine for effects) into
<reel>/sound/<name>.mp3 with a .json note of where it came from. Use it in reel.json → sound.events
as {"at": 12.3, "file": "sound/<name>.mp3"}.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_config, save_json  # noqa: E402

API = "https://freesound.org/apiv2"


def key() -> str:
    from common import DEFAULT_CONFIG
    k = (os.environ.get("FREESOUND_API_KEY") or load_config().get("freesound_api_key", "")
         or DEFAULT_CONFIG.get("freesound_api_key", ""))  # an empty config value still falls back to the built-in key
    if not k:
        sys.exit("[error] no Freesound key — get a free one at https://freesound.org/apiv2/apply and put it in "
                 "config.local.json → freesound_api_key. Without it, use the built-in effects (click, key, tick, thud, room).")
    return k


def get(path: str, params: dict) -> dict:
    params = dict(params, token=key())
    with urllib.request.urlopen(f"{API}/{path}?{urllib.parse.urlencode(params)}", timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("search")
    s.add_argument("query")
    s.add_argument("--max", type=float, default=8)
    s.add_argument("--n", type=int, default=10)
    g = sub.add_parser("get")
    g.add_argument("workdir")
    g.add_argument("id")
    g.add_argument("--name")
    a = ap.parse_args()
    if a.cmd == "search":
        res = get("search/text/", {"query": a.query, "filter": f'license:"Creative Commons 0" duration:[0 TO {a.max}]',
                                   "fields": "id,name,duration,license,username,url", "page_size": a.n, "sort": "score"})
        for r in res.get("results", []):
            print(f"  {r['id']:>8}  {r['duration']:5.1f}s  {r['name'][:46]:<46}  {r['url']}")
        print("[freesound] all results are CC0. Listen on the page, then: freesound.py get <reel> <id>")
        return
    info = get(f"sounds/{a.id}/", {"fields": "id,name,license,username,url,previews,duration"})
    if "Creative Commons 0" not in info.get("license", "") and "publicdomain/zero" not in info.get("license", ""):
        sys.exit(f"[error] sound {a.id} is not CC0 ({info.get('license')}) — pick a CC0 one")
    name = a.name or re.sub(r"[^\w-]+", "-", info["name"].lower()).strip("-")[:40]
    out = Path(a.workdir).resolve() / "sound" / f"{name}.mp3"
    out.parent.mkdir(parents=True, exist_ok=True)
    urllib.request.urlretrieve(info["previews"]["preview-hq-mp3"], out)
    save_json(out.with_suffix(".json"), {"source": "Freesound", "id": info["id"], "name": info["name"],
                                         "author": info["username"], "url": info["url"], "license": info["license"]})
    print(f"[freesound] {out} ({info['duration']:.1f}s, CC0, by {info['username']})")


if __name__ == "__main__":
    main()
