# Continuity between clips

Three ways to make clip N+1 follow clip N. Choose per seam.

| Method | How | Good for | Limits |
|---|---|---|---|
| **Last frame as start frame** | `scripts/extract_frames.py` on clip N, pass `<clip>_last.png` as `start_frame` of clip N+1 | Any model; any length up to the model's range; fully automated with dry run and token | The pose carries over, the motion does not: expect a small hitch at the cut |
| **Scene Extend** | In a Flow scene, extend the last clip | Motion and sound continue from the last frames | 3 to 10 s per extension on this account; sending is manual by default |
| **Planned cut** | New angle or framing on purpose | Hiding a seam where a jump would show | Needs a reason in the edit; identity must still match |

Default: last frame as start frame, because it stays inside the verified, token-protected path. Use Extend when a seam must be invisible and the user is willing to click.

## Using scenes

1. `flow_scene_list` with the project URL. If the scene exists, open it with `open_title`.
2. Otherwise `flow_scene_add` with the title Flow shows for the first clip. It creates a scene in the project (free) and opens it. If it reports `SCENE_NOT_FOUND` after creating, the scene exists: find it with `flow_scene_list`.
3. `flow_scene_status` returns `clips` (index and length), `total_duration_s`, `composing` (the Extend prompt is open) and `generating`.

On the scene view the server never presses Escape unless a settings popover is open: Escape with nothing open leaves the editor.

## Extending

Dry run first, as for any paid action:

```
flow_scene_extend  scene_url, prompt, after_clip_index = last clip, duration, output_dir, auto_confirm: false
```

It opens Extend, sets "Extend Length", reads the model Flow will use and the cost, types the prompt, takes a screenshot, clears the prompt and leaves Extend mode. It returns `hop_seconds`, `model`, `credit_estimate`, `approval_token`, `extend_mode_closed` and `manual_steps`.

Then show the approval message. After the user approves:

- If automatic extension is enabled on the server (`automation_enabled: true`), repeat the call with `auto_confirm: true` and the token.
- Otherwise the paid call returns `manual_required`. Run MANUAL_SCENE_EXTENSION.

## MANUAL_SCENE_EXTENSION

The user clicks; you prepare and verify.

1. Confirm the clips so far are generated, downloaded and passed QA.
2. Identify the scene and the starting clip: `flow_scene_status` gives the count; the clip to extend is always the last one.
3. Prepare the continuation prompt (see `assets/prompt-templates/extension-continuation.txt`) and the length.
4. Dry run `flow_scene_extend` to confirm Extend opens and to get the cost Flow quotes.
5. Send the user the `manual_steps` exactly as returned. They name the scene, the clip, each click, the length, the cost that should appear and the prompt to paste.
6. Wait for the user to say it is done. Do not poll Flow and do not click.
7. `flow_scene_status`: the clip count must be one higher and `generating` false. If it is still rendering, wait and check again when the user says so.
8. Download the new clip: `flow_scene_extend` with the same `scene_url` and `after_clip_index` (no `auto_confirm`) returns `already_exists` with the file. If no file comes back, ask the user to download the clip from Flow and give you the path.
9. Continue with QA on the new clip, then the next extension.

If the count did not change, nothing was generated or it failed: ask the user what Flow showed. Never assume success.

## Checking a seam

`scripts/extract_frames.py` on both clips, then `scripts/compare_frames.py <A_last> <B_first>`. A low difference is necessary, not sufficient: play across the cut and look at the face, hands, logo and light. Record the result in the QA report of clip B.
