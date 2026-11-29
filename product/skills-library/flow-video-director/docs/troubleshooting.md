# Troubleshooting

Logs and screenshots: `%USERPROFILE%\.google-flow-mcp\logs` and `\screenshots`. Every tool error names a screenshot when one was taken; look at it first.

| Symptom | Cause | Fix |
|---|---|---|
| No `flow_*` tools in the session | Server added after the session started, or the app was not restarted | Fully quit and reopen Claude Desktop; start a new session |
| `flow_capabilities` missing, other `flow_*` present | The upstream server is still configured | Run the fork's installer; check the `google-flow` entry points at `…\google-flow-mcp-fvd\dist\cli.js` |
| `CHROME_LAUNCH_FAILED` | No browser at the configured path | Set `FLOW_MCP_CHROME_PATH` (installer: `-BrowserPath`) to `chrome.exe` or `msedge.exe` |
| `NOT_LOGGED_IN`, or `logged_in: false` | The dedicated profile is not signed in | Sign in in the Flow browser window; do not sign in anywhere else for this |
| `BROWSER_NOT_CONNECTED` | The browser was closed | Call `flow_connect` |
| `MODEL_NOT_AVAILABLE` | Flow does not list that model for the account | Use `flow_capabilities` and choose from what is listed, with the user |
| `SETTING_NOT_AVAILABLE` (length) | Outside the model's range, or a video reference fixed the length | Use the length named in the message, or drop the video reference |
| `SETTING_NOT_AVAILABLE` (resolution) | The model shows no resolution control (Veo) | Omit `resolution` |
| `SETTINGS_NOT_VERIFIED` | Flow shows something other than what was set | Look at the screenshot; run `flow_capabilities`; Flow's page may have changed |
| `REFERENCE_NOT_ATTACHED` | Title not found, file missing, or a file type Flow's dialog does not take | Check the exact title in the project (the error lists some); audio files cannot be attached |
| `APPROVAL_REQUIRED` `no_token` | Paid call without a token | Dry run, approval message, then the paid call with the token |
| `APPROVAL_REQUIRED` `request_changed` | Any argument differs from the dry run | New dry run for the changed request |
| `APPROVAL_REQUIRED` `token_expired` / `token_used` | Older than 30 minutes, or already used | New dry run |
| `APPROVAL_REQUIRED` "Flow now quotes N credits" | The cost changed since the dry run | New dry run; tell the user the new cost |
| `SEND_FAILED` after a paid call | Flow gave no sign it accepted the request | Do **not** send again. Check the project, `flow_status` and the credit balance; use `resume: true` if a job exists |
| `GENERATION_TIMEOUT` | The clip did not appear in time | `flow_project_open` to see if it is there; `resume: true` with the `job_id` |
| `flow_scene_extend` returns `manual_required` | Automatic extension is off (default) | Follow MANUAL_SCENE_EXTENSION |
| `flow_scene_status` reports 0 clips | The timeline did not render, or Flow changed the scene page | Retry once; then screenshot and `flow_inspect` |
| `SCENE_NOT_FOUND` after `flow_scene_add` | The scene was created but did not open | `flow_scene_list` and open it by title |
| Scene view closes during manual work | Escape was pressed with nothing open | Reopen the scene from Scenes; leave Extend with the "Extend ✕" chip |
| Composer in Agent mode afterwards | The agent path was used, or the user switched it | Direct mode switches back by itself on the next call |
| Mouth does not match the voice | Expected with the original audio laid over generated video | See `references/audio-and-lipsync.md`; this is a limit, not a fault |
| `assemble_video.ps1`: "picture would run out" | A clip is shorter than its audio segment | Regenerate that clip longer (new approval) or re-plan the cut |
| `compare_frames.py` asks for Pillow | Not installed | `python -m pip install pillow` |
| `python` opens the Microsoft Store | The Store alias, not Python | Install Python or disable the alias in "App execution aliases" |

## When Flow's page changes

The server reads Flow's own page; Google changes it without notice. Signs: `UI_NOT_FOUND`, `SETTINGS_NOT_VERIFIED`, empty lists.

1. Stop. Do not retry a paid call.
2. `flow_screenshot`, then `flow_inspect` with `action: "none"` to list what is on the page.
3. Tell the user what no longer matches. The manual route always remains: give them the prompt and the settings to enter by hand.

Selectors were verified on 2026-11-15 with the English interface only.

## Doctor

```powershell
node "$env:USERPROFILE\.flow-video-director\mcp\google-flow-mcp-fvd\dist\cli.js" doctor
```

Checks the browser path, the debugging port, the state folder, hung tabs and the Flow sign-in.
