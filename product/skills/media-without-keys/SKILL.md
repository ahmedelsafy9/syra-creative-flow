---
name: media-without-keys
description: Making voices, stills and clips with the person's own connected services and browsers - Fish Audio connector, Google AI Studio and Google Flow - with no API keys, and handling credits safely. Use whenever a task needs generated audio or images.
title: Making media without keys
category: core
version: 1.0.0
applies_to: [creative_direction, voice, image]
---

# Making media without keys

SYRA Creative Flow never uses API keys. Media comes from services the person is already signed in to, through their
MCP connectors or their browser. Everything you make is registered with `flow_add_asset` (a file path, an https URL,
or text) and only then brought into SYRA Studio with `import_media` (the path flow_add_asset returned).

## Voice

- **Fish Audio connector** (default): `search_voices(language "ar")` or a query ("egyptian", "مصري", "narrator");
  prefer Arabic voices with high use counts. `text_to_speech(text, voice_id, model)` returns a permanent audio URL
  → `flow_add_asset(url, kind "voice")`. `s2.1-pro` is the steady model; `drama-3` takes short free directions in
  square brackets ([warm and reassuring]) for expressive reads. It costs Fish credits per byte of text: for long texts
  use `dry_run: true` first and tell the person the amount. After a timeout never call it again for the same text:
  find it with `list_speech_history`.
- **Google AI Studio in the browser** (your agent's browser tools): aistudio.google.com → Generate speech; pick a voice, give one
  short style line and the text; run; download. The person signs in themselves. The WAV lands in Downloads →
  `flow_add_asset(path)`.
- **The person's own recording**: ask them to put the file in the production's inbox folder; register it.

## Stills and clips (Google Flow, google-flow MCP)

- `flow_status` first. If Flow is signed out, has no project open, or shows a challenge, ask the person to fix it in
  Flow's own Chrome window. Never sign in, never solve a challenge, never work around Flow's pacing.
- Stills (`flow_generate_image`, Nano Banana) are free: generate into the production's inbox folder
  (`output_dir`), look at every result, redo what's wrong.
- Clips (`flow_generate_video`) spend Flow credits: first `auto_confirm: false` for Flow's own quote, then
  `flow_ask(kind "spend")` with the total, and spend only what the person approved. Never regenerate a clip that was
  made but not downloaded: fetch it free with `flow_media_download`.
- Use a still's Flow asset as a clip's first frame instead of re-uploading it (an upload makes Flow ask the person
  about image rights).
- Flow automation drives Google's website from the person's account; mention once that Google may change it and that
  automated use may be against Google's terms, and that it runs by their choice.

## Credits, always

Say what something will cost before spending, ask at the checkpoint, keep a running total in `flow_report`
("Spent 34 of the 60 Flow credits you approved"), and stop at the approved amount.
