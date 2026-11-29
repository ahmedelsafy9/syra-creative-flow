# Installation on Windows

Two parts: the Skill (instructions and scripts) and the MCP server (the `google-flow-mcp-fvd` fork that operates Flow).

## Requirements

- Windows 10 or 11, Claude Desktop
- Node.js 20 or newer
- Google Chrome **or** Microsoft Edge
- A Google account with Flow access
- For post-production: Python 3.10+, FFmpeg (`ffmpeg` and `ffprobe` on PATH), Pillow (`python -m pip install pillow`)

## 1. Skill

**Code tab / Claude Code**: unzip `flow-video-director-skill-2.0.0.zip` so that this file exists:

```
%USERPROFILE%\.claude\skills\flow-video-director\SKILL.md
```

Replace the old folder rather than merging into it. New sessions pick it up.

**Chat tab**: Customize → Skills → upload `flow-video-director-skill-2.0.0.zip`, replacing the earlier version.

## 2. MCP server

Unzip `google-flow-mcp-fvd-0.4.0-fvd.1.zip` anywhere, then from that folder:

```powershell
powershell -ExecutionPolicy Bypass -File fvd\install-flow-mcp-fvd.ps1
```

It installs to `%USERPROFILE%\.flow-video-director\mcp\google-flow-mcp-fvd`, backs up your current configuration to `%USERPROFILE%\.flow-video-director\backups\<time>-mcp-install`, and replaces only the `google-flow` entry in:

- Claude Desktop: `%APPDATA%\Claude\claude_desktop_config.json`
- Claude Code: your user configuration (through `claude mcp`)

To name the browser yourself add `-BrowserPath "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"`. Without it the server uses Chrome if installed, otherwise Edge.

Manual alternative for Claude Desktop (merge into the existing `mcpServers`, keep everything else):

```json
{
  "mcpServers": {
    "google-flow": {
      "command": "node",
      "args": ["C:\\Users\\YOUR_NAME\\.flow-video-director\\mcp\\google-flow-mcp-fvd\\dist\\cli.js"],
      "env": { "FLOW_MCP_CHROME_PATH": "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" }
    }
  }
}
```

Then **fully quit and reopen Claude Desktop** and start a new session.

## 3. Sign in once

```powershell
node "$env:USERPROFILE\.flow-video-director\mcp\google-flow-mcp-fvd\dist\cli.js" doctor
```

A dedicated browser window opens with its own profile (`%USERPROFILE%\.google-flow-chrome`). Sign in to Flow there. If you already signed in with the upstream server, the same profile is used and you stay signed in. Never share that folder: it holds your session.

## 4. Check without spending credits

Ask Claude:

> Use Flow Video Director. Connect, run flow_capabilities on my project and report the models, limits, cost and balance. Do not generate anything.

Local script tests (no Flow involved):

```powershell
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.claude\skills\flow-video-director\tests\run_local_tests.ps1"
```

## Updating

Install a newer zip the same way. The installer overwrites the server files and keeps state, tokens, logs and the browser profile.

## Rolling back

Server configuration (prints nothing destructive; only the `google-flow` entry changes):

```powershell
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.flow-video-director\mcp\google-flow-mcp-fvd\fvd\rollback-flow-mcp.ps1" -BackupDir "<backup folder the installer printed>"
```

Without `-BackupDir` it restores the upstream package (`npx -y @park-sang-gwon/google-flow-mcp`); add `-BrowserPath` to keep Edge.

Skill: copy the saved folder back over `%USERPROFILE%\.claude\skills\flow-video-director`. The 1.0 skill from before this upgrade is in `%USERPROFILE%\.flow-video-director\backups\<time>-pre-v2\skill`.

## Optional: automatic scene extension

Off by default. To let the server send an approved extension itself, add `"FLOW_MCP_SCENE_EXTEND_AUTOMATION": "1"` to the entry's `env`. The paid extension path has not been tested against the current Flow page; watch the first one closely.
