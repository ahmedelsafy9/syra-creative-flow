# reels-auto: brand reels from script + voiceover to finished MP4, automated

The `reels` skill, plus an autopilot that generates the AI inserts itself in **Google Flow**, through
[flow-mcp](https://github.com/GTAI-1/flow-mcp) running on your own computer. You only check results at
three points:

```
script + VO ─► direct (plan, cards, sound, draft) ─► stills in Flow (free) ─► ✔ 1  plan + stills + credit estimate
                                                                                   │ you approve the spend
                         clips in Flow (Omni 1.1 Flash, your Flow credits) ◄───────┘
                                   │
                    ingest + house grade ─► ✔ 2  clips (redo any shot, with its own approval)
                                   │
                    sound ─► build ─► render ─► QA ─► ✔ 3  the reel + review page ─► notes
```

**Credits:** flow-mcp drives Flow's own web interface in a dedicated Chrome window, so generation spends
**Flow credits**:
- Every Google account gets 50 free a day, and a paid Google AI plan adds more.
- Stills are free. An Omni 1.1 Flash clip costs about 7–15.
- A typical 30–40 s reel with four inserts costs about 40 credits.

Google's pay-per-use video API is never used.

## Automated Setup (One Command)

Whether you are configuring the environment yourself or an AI agent is running the skill, the entire setup can be done automatically:

```bash
python scripts/setup.py
```

This single command:
1. Installs Python packages (`numpy`, `faster-whisper` from `requirements.txt`)
2. Verifies and installs FFmpeg / Node.js (via `winget` on Windows or `brew` on macOS)
3. Clones and builds `flow-mcp` into `~/flow-mcp` (or custom directory)
4. Configures `config.json` with your Python interpreter and `flow.mcp_dir`
5. Initializes HyperFrames CLI and browser (`npx hyperframes doctor`)

### Zero Terminal Work for Non-Technical Users
The user never needs to touch a terminal or write any code:
1. The AI agent runs `python scripts/setup.py` automatically in the background.
2. The agent automatically launches Google Flow in a Chrome window on your screen (via `python scripts/flowapi.py open` or `setup.py`).
3. **The user's only role**:
   - In the Chrome window that opens, sign in to your Google account.
   - Open or create a Flow project and leave the window open.
   - Reply to the agent in chat: *"I'm signed in"*.

The machine must stay awake during a run, because a real Chrome window is being driven.

## Manual Requirements (if preferred)

If you prefer manual setup rather than running `scripts/setup.py`:
- Python 3.10–3.12 with `numpy` and `faster-whisper`
- FFmpeg on PATH
- Node.js 22+ & Chrome
- `flow-mcp` cloned, built, and set in `config.local.json → flow.mcp_dir`:
  ```bash
  git clone https://github.com/GTAI-1/flow-mcp.git
  cd flow-mcp
  npm install && npm run build
  npm run login
  ```

## Install the skill

- **Google Antigravity (AGY)**:
  - Project-specific: copy or link to `<project>/.agents/skills/reels-auto`
  - Machine-global: copy or link to `~/.gemini/config/skills/reels-auto`
- **Claude Code**:
  - Project-specific: `<project>/.claude/skills/reels-auto`
  - Machine-global: `~/.claude/skills/reels-auto`

Then run `python scripts/doctor.py` (with the configured interpreter in `config.json`). In chat say:
*"automate reel-01 from reel-01.md and reel-01-vo.wav"*.

## Settings (`config.json → flow`)

| key | default | meaning |
|---|---|---|
| `mcp_dir` | — | the flow-mcp folder (the autopilot starts its Flow driver from here) |
| `video_model` / `image_model` | Omni 1.1 Flash / Nano Banana 2 | model labels as Flow shows them |
| `resolution` | 720p | Omni's generation resolution |
| `download_quality` | upscaled | 1080p video / 2K stills (free re-download; needs a plan that allows it, otherwise use `original`) |
| `max_credits_per_shot` | 15 | Flow's own quote is checked before each clip; anything above this is skipped, so nothing is spent |
| `credits` | 4 s: 7, 6 s: 10, 8 s: 12, 10 s: 15 | the estimate shown at checkpoint 1 |

## Safety

- Nothing is spent before you approve an amount, and a run never spends more than that amount.
- Every Flow job is recorded before the autopilot waits on it, so a crash or restart resumes; it never
  generates twice.
- A clip that was made but didn't download is fetched from Flow for free, never regenerated.
- flow-mcp never types your password and never solves challenges. If Flow needs you, the run stops and
  says so.
- flow-mcp automates Flow's website. Google can change that site at any time, and automated use may be
  against Google's terms of service. Use it on your own account, at your own risk.

## Tests

`cd scripts && python -m unittest discover tests`. The autopilot tests run against a stand-in for
flow-mcp's local API (`tests/mock_flow.py`): no Google account and no credits needed.

## Licences

As in `reels` (see `LICENSES.md`). flow-mcp is a separate project, installed and licensed on its own,
and none of its code is included here.
