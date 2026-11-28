# Revision 1 — Claude is the Director, no API keys (2026-11-27)

The owner's decision, replacing D1 (and parts of D2/D3) of `01-architecture.md`:

> No API keys anywhere in the process. Claude (the owner's own Claude app, on their plan) is the Director. It connects to
> SYRA Creative Flow through MCP and does the work with MCP servers and browsers, as the `reels-auto` skill does with
> Google Flow. The process: open Claude, give it the script, connect SYRA Creative Flow, and let the magic happen.

## What changes

| Before (approved D1) | Now |
|---|---|
| The Flow Server calls Claude's Messages API with an API key and runs the Director's tool loop | **Claude is the Director.** It runs in the Claude app (Code tab or chat with connectors) and calls SYRA Creative Flow's MCP tools |
| The Flow Server calls Fish Audio's REST API with a key | Claude makes the voice with the **Fish Audio connector** (`text_to_speech`), or **Google AI Studio in the browser** (Claude in Chrome), or the person's own recording |
| Images were deferred (D3) | Claude can make stills and clips in **Google Flow** through the local **google-flow MCP** (Flow's own credits, its own Chrome window), when a scene needs them |
| The server executes tasks | The server **tracks** them: it holds the plan, hands Claude one task card at a time, checks what comes back, keeps the event log, shows everything live in the app, and collects the person's answers |
| Keys in Windows Credential Manager | **No keys.** The only secrets are local tokens: SYRA Studio's (already on the PC) and a new SYRA Creative Flow MCP token, both for 127.0.0.1 only |

Unchanged: SYRA Studio is where scenes are built, previewed and rendered (through its own MCP, called by Claude);
productions live in `C:\SYRA\Productions`; the event contract, the reducer and the interface; the Skill Center; one
Director, not many agents; checkpoints the person controls.

## How a production runs now

```
 The person ── script ──► Claude (Director)                       SYRA Creative Flow app (browser)
                           │  flow_start / flow_next / flow_submit      ▲ live progress (SSE)
                           ├──────────────► syra-creative-flow MCP ─────┤ answers to questions
                           │                 (plan, task cards, skills, │ pause / stop / try again
                           │                  checks, assets, events)   │
                           ├──► syra-studio MCP     build · preview · render (the person watches in Studio)
                           ├──► Fish Audio connector   narration          (or Google AI Studio in Chrome,
                           ├──► google-flow MCP        stills / clips       or the person's own voice-over)
                           └──► Claude in Chrome       web tools without an MCP
```

1. The person gives Claude the script (in the chat, or prepared in the app and handed over with one sentence).
2. Claude calls `flow_start` (or `flow_claim` for a prepared one). The app opens the production and shows it live.
3. Loop: `flow_next` returns the next task card: what to do, why, which tools to use, which skills to read, and the
   exact output to submit. Claude does it with the tools named, registers files with `flow_add_asset`, reports with
   `flow_report`, and finishes with `flow_submit` (checked; a bad output is refused with the reason).
4. Questions (`flow_ask`) appear in the app and in the chat; Claude waits with `flow_wait`. The person answers in either.
5. Pause / Stop / Try again in the app reach Claude on its next call.
6. If the chat ends, a new one continues: `flow_status` shows where it stopped; `flow_next` re-issues the open task.

## Consequences

- Phase 4 becomes mostly **task cards and skills** (how to build a scene in SYRA Studio, review, render), because Claude
  does the work with tools it already has. The server needs no executors.
- The parts of Phase 3 that called Claude and Fish with keys are **parked**, not deleted (`server/parked/`).
- Spending is in **credits** (Fish credits, Flow credits) shown by those services; Claude asks before any spend over a
  checkpoint, as `reels-auto` does, and records what it spent with `flow_report`.
- Google Flow automation drives Google's website from the person's own account; Google may change it, and automated use
  may be against Google's terms. The owner runs it by their own choice.
- Claude must be open for a production to move. The app says clearly when it is waiting for Claude.
