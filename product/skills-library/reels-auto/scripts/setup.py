#!/usr/bin/env python3
"""Automated setup for the reels-auto skill.

  python setup.py [--login] [--mcp-dir <path>]

Handles all automated installations so the agent can set up the environment directly:
  1. Installs Python dependencies (requirements.txt: numpy, faster-whisper)
  2. Verifies / attempts install of system tools (ffmpeg, Node 22+, Chrome)
  3. Clones and builds flow-mcp (if not already built)
  4. Configures config.local.json (this machine's python path and flow.mcp_dir; config.json stays shared)
  5. Prepares HyperFrames (npx hyperframes doctor)
  6. Optionally starts `npm run login` in flow-mcp so the user can sign in.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import LOCAL_CONFIG_PATH, SKILL_DIR, load_config, save_json  # noqa: E402


def banner(msg: str) -> None:
    print(f"\n=== {msg} ===")


def run_cmd(cmd: list[str], cwd: Path | None = None, check: bool = True) -> bool:
    print(f"[setup] $ {' '.join(str(c) for c in cmd)}")
    try:
        r = subprocess.run(cmd, cwd=str(cwd) if cwd else None, text=True, check=check)
        return r.returncode == 0
    except (subprocess.CalledProcessError, FileNotFoundError) as e:
        print(f"[setup] command failed: {e}")
        return False


def install_python_deps() -> bool:
    banner("1. Python dependencies")
    req = SKILL_DIR / "requirements.txt"
    if not req.exists():
        print(f"[setup] {req} not found; skipping pip install")
        return True
    print(f"[setup] installing requirements from {req} with {sys.executable}...")
    return run_cmd([sys.executable, "-m", "pip", "install", "-r", str(req)])


def check_and_install_system_tools(allow_install: bool) -> dict[str, bool]:
    banner("2. System tools (ffmpeg, Node.js, npx)")
    status = {
        "ffmpeg": bool(shutil.which("ffmpeg") and shutil.which("ffprobe")),
        "node": False,
        "npx": bool(shutil.which("npx") or shutil.which("npx.cmd")),
    }
    if shutil.which("node"):
        try:
            ver = subprocess.run(["node", "--version"], capture_output=True, text=True).stdout.strip()
            if ver.startswith("v") and int(ver[1:].split(".")[0]) >= 22:  # HyperFrames needs Node 22+
                status["node"] = True
        except Exception:
            pass

    for tool, ok in status.items():
        print(f"  [{'ok' if ok else '!!'}] {tool}")

    if not allow_install:
        missing = [k for k, v in status.items() if not v]
        if missing:
            print(f"[setup] missing: {', '.join(missing)}. Installing them uses winget/brew and accepts their package "
                  "agreements, so it needs the user's OK: ask them in chat, then run setup.py --install-system")
        return status

    # Attempt automated fixes via platform package managers (only with --install-system: the user agreed in chat)
    if not status["ffmpeg"]:
        if os.name == "nt" and shutil.which("winget"):
            print("[setup] attempting to install ffmpeg via winget...")
            if run_cmd(["winget", "install", "--id", "Gyan.FFmpeg", "-e",
                        "--accept-source-agreements", "--accept-package-agreements"], check=False):
                status["ffmpeg"] = True
        elif sys.platform == "darwin" and shutil.which("brew"):
            print("[setup] attempting to install ffmpeg via brew...")
            if run_cmd(["brew", "install", "ffmpeg"], check=False):
                status["ffmpeg"] = True

    if not status["node"]:
        if os.name == "nt" and shutil.which("winget"):
            print("[setup] attempting to install Node.js LTS via winget...")
            run_cmd(["winget", "install", "--id", "OpenJS.NodeJS.LTS", "-e",
                     "--accept-source-agreements", "--accept-package-agreements"], check=False)
        elif sys.platform == "darwin" and shutil.which("brew"):
            print("[setup] attempting to install node via brew...")
            run_cmd(["brew", "install", "node"], check=False)

    return status


def setup_flow_mcp(target_dir: Path | None = None) -> Path | None:
    banner("3. flow-mcp (Google Flow MCP server)")
    cfg = load_config()
    existing_mcp = cfg.get("flow", {}).get("mcp_dir")
    
    flow_dir = target_dir
    if not flow_dir:
        if existing_mcp and Path(existing_mcp).exists():
            flow_dir = Path(existing_mcp)
        else:
            flow_dir = Path.home() / "flow-mcp"

    print(f"[setup] target flow-mcp directory: {flow_dir}")
    if not (flow_dir / "package.json").exists():
        if not shutil.which("git"):
            print("[setup] git is not installed; cannot clone flow-mcp automatically.")
            return None
        print(f"[setup] cloning flow-mcp into {flow_dir}...")
        flow_dir.parent.mkdir(parents=True, exist_ok=True)
        if not run_cmd(["git", "clone", "https://github.com/GTAI-1/flow-mcp.git", str(flow_dir)]):
            return None

    npm_bin = shutil.which("npm.cmd") if os.name == "nt" else shutil.which("npm")
    if not npm_bin:
        print("[setup] npm not found; install Node.js 22+ first.")
        return None

    if not (flow_dir / "node_modules").exists():
        print("[setup] running npm install in flow-mcp...")
        if not run_cmd([npm_bin, "install"], cwd=flow_dir):
            return None

    if not (flow_dir / "dist" / "index.js").exists():
        print("[setup] running npm run build in flow-mcp...")
        if not run_cmd([npm_bin, "run", "build"], cwd=flow_dir):
            return None

    print(f"[setup] flow-mcp is built and ready at {flow_dir}")
    return flow_dir


def update_config(flow_dir: Path | None) -> None:
    """Write this machine's settings (python, flow.mcp_dir) to config.local.json; config.json stays shared."""
    banner("4. Configuring config.local.json")
    cfg = load_config()
    local = json.loads(LOCAL_CONFIG_PATH.read_text(encoding="utf-8")) if LOCAL_CONFIG_PATH.exists() else {}
    py_exec = str(Path(sys.executable).as_posix())
    old = cfg.get("python") or ""
    # never replace a working interpreter (e.g. a venv with faster-whisper + CUDA) with whatever ran setup.py
    if old and Path(old).exists() and Path(old).resolve() != Path(sys.executable).resolve() and _has_whisper(old):
        local["python"] = old
        print(f"[setup] keeping python = {old} (it has faster-whisper); setup ran with {py_exec}")
    else:
        local["python"] = py_exec
        print(f"[setup] set python = {py_exec}")

    if flow_dir:
        local.setdefault("flow", {})["mcp_dir"] = str(flow_dir.as_posix())
        print(f"[setup] set flow.mcp_dir = {flow_dir.as_posix()}")

    save_json(LOCAL_CONFIG_PATH, local)
    print(f"[setup] saved {LOCAL_CONFIG_PATH}")


def _has_whisper(python: str) -> bool:
    try:
        return subprocess.run([python, "-c", "import faster_whisper, numpy"], capture_output=True, timeout=120).returncode == 0
    except Exception:
        return False


def patch_flow_mcp(flow_dir: Path) -> None:
    banner("3b. Local fixes for flow-mcp")
    run_cmd([sys.executable, str(SKILL_DIR / "scripts" / "patches" / "flow_mcp_patch.py"), str(flow_dir)], check=False)


def setup_hyperframes() -> None:
    banner("5. HyperFrames CLI & Browser")
    npx_bin = shutil.which("npx.cmd") if os.name == "nt" else shutil.which("npx")
    if npx_bin:
        print("[setup] running npx hyperframes doctor to ensure CLI & browser are ready...")
        run_cmd([npx_bin, "hyperframes", "doctor"], check=False)
    else:
        print("[setup] npx not found; skipped hyperframes doctor.")


def ensure_flow_ready(flow_dir: Path, no_browser: bool = False) -> None:
    banner("6. Google Flow Browser Check")
    # Check if flow session is already active
    try:
        import flowapi
        if flowapi.health():
            sess = flowapi.session()
            if sess.get("ok"):
                print(f"[setup] Flow session is already active ({sess.get('credits')} credits left). No browser login needed!")
                return
    except Exception:
        pass

    if no_browser:
        print("[setup] --no-browser specified; skipping opening Flow Chrome window.")
        return

    # Automatically open the dedicated Chrome window on screen
    login_js = flow_dir / "dist" / "login.js"
    node_bin = shutil.which("node")
    if login_js.exists() and node_bin:
        print("[setup] Automatically opening Google Flow in Chrome for you...")
        run_cmd([node_bin, str(login_js)], cwd=flow_dir, check=False)
        print("\n[setup] -> Google Flow is now open in Chrome on your screen.")
        print("[setup] -> Simply sign in to your Google account in that window, open/create a Flow project, and leave it open.")
        print("[setup] -> (No terminal commands needed: all interactions happen in the browser!)")
    else:
        npm_bin = shutil.which("npm.cmd") if os.name == "nt" else shutil.which("npm")
        if npm_bin:
            run_cmd([npm_bin, "run", "login"], cwd=flow_dir, check=False)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--no-browser", action="store_true", help="Don't automatically open the Flow Chrome browser window")
    parser.add_argument("--mcp-dir", default="", help="Custom target directory for flow-mcp (default: ~/flow-mcp)")
    parser.add_argument("--install-system", action="store_true",
                        help="also install missing ffmpeg/Node via winget/brew (accepts their agreements: only after the user said yes)")
    args = parser.parse_args()

    install_python_deps()
    check_and_install_system_tools(args.install_system)
    target = Path(args.mcp_dir).resolve() if args.mcp_dir else None
    flow_dir = setup_flow_mcp(target)
    if flow_dir:
        patch_flow_mcp(flow_dir)
    update_config(flow_dir)
    setup_hyperframes()

    if flow_dir:
        ensure_flow_ready(flow_dir, no_browser=args.no_browser)

    banner("Setup Summary")
    # Run doctor to give final verification
    doc = SKILL_DIR / "scripts" / "doctor.py"
    if doc.exists():
        subprocess.run([sys.executable, str(doc)])


if __name__ == "__main__":
    main()
