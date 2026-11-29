"""A thin client for flow-mcp's local API (https://github.com/GTAI-1/flow-mcp), which drives Google Flow
in its own Chrome window. flow-mcp is installed separately: this skill never drives Flow itself.

flow-mcp serves a JSON API on 127.0.0.1: POST /api/<tool> with the same arguments as its MCP tools,
authorised by the per-run token it writes to ~/.flow-mcp/token. One flow-mcp process owns the Flow window
and its queue: Claude's or Antigravity's flow MCP server if it is running, else the panel-less driver this client starts
from config.local.json → flow.mcp_dir (scripts/flow_owner.mjs). Flow Studio's panel is never opened.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from common import load_config


def cfg() -> dict:
    c = load_config().get("flow", {})
    home = Path(os.environ.get("FLOW_MCP_HOME", Path.home() / ".flow-mcp"))
    return {
        **c,  # first, so empty strings in config.json fall back to the defaults below
        "api": c.get("api") or f"http://127.0.0.1:{os.environ.get('FLOW_MCP_PORT', 8787)}",
        "token_file": Path(c.get("token_file") or home / "token").expanduser(),
        "mcp_dir": c.get("mcp_dir", ""),
    }


class FlowError(RuntimeError):
    pass


def health(timeout: float = 3.0) -> bool:
    try:
        with urllib.request.urlopen(f"{cfg()['api']}/api/health", timeout=timeout) as r:
            return json.loads(r.read().decode()).get("name") == "flow-mcp"
    except Exception:
        return False


def ensure_running() -> None:
    """Make sure a flow-mcp process is driving Flow. If none is (Claude's flow MCP server, when registered,
    is one), start flow-mcp's driver from flow.mcp_dir with no panel (scripts/flow_owner.mjs)."""
    if health():
        return
    d = cfg()["mcp_dir"]
    if not d or not (Path(d) / "dist" / "core.js").exists():
        raise FlowError("flow-mcp is not running and config.local.json → flow.mcp_dir does not point at a built flow-mcp "
                        "(git clone, npm install, npm run build) — set it so this skill can start it.")
    flags = {"creationflags": 0x00000008 | 0x00000200} if os.name == "nt" else {"start_new_session": True}
    log = Path(cfg()["token_file"]).parent / "owner.log"
    log.parent.mkdir(parents=True, exist_ok=True)
    with log.open("ab") as fh:
        subprocess.Popen(["node", str(Path(__file__).resolve().parent / "flow_owner.mjs"), str(Path(d).resolve())],
                         cwd=d, stdout=fh, stderr=fh, **flags)
    for _ in range(40):
        time.sleep(1)
        if health():
            return
    raise FlowError(f"started flow-mcp but it never answered — see {log}")


def stop() -> bool:
    """Stop the panel-less driver this skill started (never Claude's or Antigravity's flow MCP server)."""
    if os.name == "nt":
        cmd = ["powershell", "-NoProfile", "-Command",
               "Get-CimInstance Win32_Process -Filter \"Name = 'node.exe'\" | Where-Object { $_.CommandLine -like "
               "'*flow_owner.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Confirm:$false; 'stopped' }"]
        r = subprocess.run(cmd, capture_output=True, text=True)
        return "stopped" in r.stdout
    cmd = ["pkill", "-f", "flow_owner.mjs"]
    r = subprocess.run(cmd, capture_output=True, text=True)
    return r.returncode == 0


def call(method: str, args: dict | None = None, timeout: float = 150) -> dict:
    c = cfg()
    tf = c["token_file"]
    if not tf.exists():
        raise FlowError(f"no flow-mcp token at {tf} — is flow-mcp running?")
    req = urllib.request.Request(f"{c['api']}/api/{method}", data=json.dumps(args or {}).encode(), method="POST",
                                 headers={"content-type": "application/json", "x-flow-token": tf.read_text().strip()})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        try:
            msg = json.loads(e.read().decode()).get("error")
        except Exception:
            msg = str(e)
        raise FlowError(f"flow-mcp {method}: {msg}") from None
    except urllib.error.URLError as e:
        raise FlowError(f"flow-mcp is not reachable ({e.reason}) — is it running?") from None


def wait(job_ids: list[str], on_progress=None, poll_s: int = 60, max_hours: float = 3.0) -> dict:
    """Wait until every job has finished (done / failed / cancelled). Calls on_progress(jobs) between polls."""
    deadline = time.time() + max_hours * 3600
    while True:
        out = call("wait", {"job_ids": job_ids, "timeout_seconds": poll_s}, timeout=poll_s + 60)
        if on_progress:
            on_progress(out)
        if out.get("finished") or time.time() > deadline:
            return out


def session() -> dict:
    """{'ok': bool, 'hint': str, 'credits': int|None, 'plan': str|None, 'raw': {...}}"""
    st = call("status", {"detailed": True}, timeout=120)
    flow = st.get("flow") or {}  # {url, signedIn, inProject, hint?, plan?, credits_remaining?, composer?}
    credits = flow.get("credits_remaining")
    ok = bool(flow.get("signedIn")) and bool(flow.get("inProject")) and not flow.get("hint")
    return {"ok": ok, "hint": flow.get("hint", ""), "credits": int(credits) if isinstance(credits, (int, float)) else None,
            "plan": flow.get("plan"), "raw": st}


def open_window() -> bool:
    """Open the dedicated Chrome window on Flow for the user so they can sign in or view the project."""
    d = cfg().get("mcp_dir")
    if not d:
        return False
    login_js = Path(d) / "dist" / "login.js"
    if login_js.exists():
        r = subprocess.run(["node", str(login_js)], cwd=d, capture_output=True, text=True)
        return r.returncode == 0
    return False


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "open":
        success = open_window()
        print("Chrome window opened" if success else "Failed to open Chrome window (check flow.mcp_dir)")
        sys.exit(0 if success else 1)
    try:
        ensure_running()
        print(json.dumps(session(), indent=2, ensure_ascii=False))
    except FlowError as e:
        sys.exit(f"[flow] {e}")
