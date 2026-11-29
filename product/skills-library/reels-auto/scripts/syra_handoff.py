#!/usr/bin/env python3
"""Hand the built project (<workdir>/public) to SYRA Studio: copy it into SYRA Studio's projects folder as a project of
its own, before SYRA Studio opens it. From then on every change to it goes through SYRA Studio's tools
(SKILL.md -> Working in SYRA Studio), and this skill's scripts never write into it.

  python syra_handoff.py <workdir> --name "<title>"                # -> <SYRA Studio's projects folder>/<title>
  python syra_handoff.py <workdir> --name "<title>" --dest <folder>

SYRA Studio's projects folder is read from its settings (%APPDATA%/SYRA Studio/settings.json -> projectsFolder),
else C:/SYRA/Projects. Prints the new project's folder: open it with SYRA Studio's open_project tool. Refuses when
that folder exists already (an earlier handoff is a SYRA Studio project now, and changes only through its tools), and
refuses a QA build (controls at their limits) or a draft with placeholders.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
from pathlib import Path

# Not part of the project: caches, renders, `hyperframes check --snapshots` findings and version control.
SKIP = {".hyperframes", ".syra", ".git", "node_modules", "renders", "snapshots", "__pycache__"}


def projects_folder() -> Path:
    appdata = os.environ.get("APPDATA")
    if appdata:
        settings = Path(appdata) / "SYRA Studio" / "settings.json"
        try:
            folder = json.loads(settings.read_text(encoding="utf-8")).get("projectsFolder")
            if folder:
                return Path(folder)
        except (OSError, ValueError):
            pass
    return Path("C:/SYRA/Projects") if os.name == "nt" else Path.home() / "SYRA" / "Projects"


def folder_name(title: str) -> str:
    """A folder name Windows accepts, as close to the title as possible."""
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', " ", title).strip().rstrip(".")
    return re.sub(r"\s+", " ", name)[:80]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("workdir")
    ap.add_argument("--name", required=True, help="the project's title in SYRA Studio (its folder gets the same name)")
    ap.add_argument("--dest", default="", help="the folder to put it in (default: SYRA Studio's projects folder)")
    a = ap.parse_args()
    wd = Path(a.workdir).resolve()
    pub = wd / "public"
    if not (pub / "index.html").exists():
        sys.exit("[error] public/index.html missing: build the project first")
    report = wd / "build_report.json"
    if report.exists():
        rep = json.loads(report.read_text(encoding="utf-8"))
        if rep.get("controls_at"):
            sys.exit(f"[error] this is a QA build (every control at its {rep['controls_at']}): build again without --controls first")
        if rep.get("placeholders"):
            sys.exit(f"[error] {rep['placeholders']} beat(s) still use placeholders: ingest the clips and build without --draft first")
    name = folder_name(a.name)
    if not name:
        sys.exit("[error] give the project a name that can be a folder name")
    dest = (Path(a.dest) if a.dest else projects_folder()).resolve()
    target = dest / name
    if target.exists():
        sys.exit(f"[error] {target} exists already. If it is this reel's SYRA Studio project, open it with open_project "
                 "and change it through SYRA Studio's tools; otherwise pick another --name.")
    dest.mkdir(parents=True, exist_ok=True)
    shutil.copytree(pub, target, ignore=lambda _d, names: [n for n in names if n in SKIP])
    files = sum(1 for p in target.rglob("*") if p.is_file())
    size = sum(p.stat().st_size for p in target.rglob("*") if p.is_file())
    print(f"[handoff] copied {pub} -> {target} ({files} files, {size / 1e6:.1f} MB)")
    print("[handoff] next: open_project with this path, then make every change through SYRA Studio's tools")
    print(json.dumps({"project": str(target)}))


if __name__ == "__main__":
    main()
