#!/usr/bin/env python3
"""Start a QA report for one clip: fill in everything that can be measured, leave every visual
judgement as NEEDS REVIEW for the reviewer to complete after looking at the frames and the playback.

    python qa_report.py renders/clip03.mp4 --clip-id clip03 --expected-duration 14 \
        --reference assets/character_front.png --previous renders/clip02.mp4 \
        --ratio 16:9 --route 1 --out qa/clip03.md

Writes <out>.md and <out>.json. A measured failure makes the overall verdict FAIL; otherwise it is
NEEDS REVIEW until the reviewer edits the visual lines. This script never returns PASS for something
nobody looked at.
"""
import argparse
import json
import sys
import tempfile
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from extract_frames import extract  # noqa: E402
from inspect_video import inspect  # noqa: E402

try:
    from compare_frames import compare  # noqa: E402
except SystemExit:  # Pillow missing: the report still works without frame comparisons
    compare = None

CRITERIA = [
    ("Character identity", "Same person as the reference in every sampled frame"),
    ("Face and proportions", "Eyes, nose, mouth, jaw, head size stay stable"),
    ("Hair and clothing", "Cut, colour, garments, accessories unchanged"),
    ("Hands and gestures", "Finger count, joints; gestures fit the words"),
    ("Lip sync", "Mouth against the audio that will be delivered"),
    ("Dialogue and expression", "Expression fits the meaning and tone of the line"),
    ("Logo", "Lettering, shape, colour, position, legibility"),
    ("Office / background", "Furniture, objects, wall; nothing new, nobody extra"),
    ("Camera", "Height, framing, no unintended move"),
    ("Audio", "Clean; for route 1 the delivered audio is the original"),
    ("Transition in", "Pose, light, framing across the cut into this clip"),
]


def build(a):
    info = inspect(a.video)
    frames_dir = a.frames_dir or Path(tempfile.mkdtemp(prefix="fvd-qa-"))
    frames = extract(a.video, frames_dir, a.samples)
    first = next(f["path"] for f in frames["frames"] if f["label"] == "first")
    last = next(f["path"] for f in frames["frames"] if f["label"] == "last")

    technical, measured = [], {}
    v, au = info.get("video"), info.get("audio")

    def check(name, ok, detail):
        technical.append({"check": name, "verdict": "PASS" if ok else "FAIL", "detail": detail})

    check("Video stream", v is not None, f"{v['codec']} {v['width']}x{v['height']} @ {v['fps']} fps" if v else "none")
    if a.expected_duration is not None:
        d = info["duration_seconds"]
        check("Duration", abs(d - a.expected_duration) <= a.tolerance,
              f"{d:.2f} s; planned {a.expected_duration:.2f} s (tolerance {a.tolerance:.2f} s)")
    if a.ratio and v:
        check("Aspect ratio", v["aspect_ratio"] == a.ratio, f"{v['aspect_ratio']}; planned {a.ratio}")
    if a.min_height and v:
        check("Resolution", (v["height"] or 0) >= a.min_height if v["aspect_ratio"] != "9:16"
              else (v["width"] or 0) >= a.min_height, f"{v['width']}x{v['height']}; planned at least {a.min_height}p")
    technical.append({"check": "Audio stream", "verdict": "PASS" if au else "NEEDS REVIEW",
                      "detail": f"{au['codec']} {au['sample_rate']} Hz, {au['channels']} ch" if au
                      else "none in this clip (fine for route 1: the original is added in assembly)"})

    hints = {}
    if compare and a.reference:
        r = compare(a.reference, first)
        measured["reference_vs_first_frame"] = r
        hints["Character identity"] = (f"reference vs first frame: {r['reading']} "
                                       f"(diff {r['mean_abs_channel_diff']}, structure {r['structure_correlation']})")
    if compare and a.previous:
        prev = extract(a.previous, frames_dir, 2)
        prev_last = next(f["path"] for f in prev["frames"] if f["label"] == "last")
        s = compare(prev_last, first)
        measured["seam_previous_last_vs_first"] = s
        hints["Transition in"] = (f"previous last vs this first: {s['reading']} (diff {s['mean_abs_channel_diff']}, "
                                  f"structure {s['structure_correlation']}, brightness {s['brightness_shift']:+})")
    if compare:
        d = compare(first, last)
        measured["first_vs_last_frame"] = d
        hints["Office / background"] = f"first vs last frame of this clip: {d['reading']} (diff {d['mean_abs_channel_diff']})"
        hints["Camera"] = f"first vs last frame structure correlation {d['structure_correlation']}"
    if a.route == 1:
        hints["Lip sync"] = "route 1: original audio laid over the picture; watch with the original audio before judging"
        hints["Audio"] = "route 1: generated audio is discarded in assembly"
    elif a.route == 2:
        hints["Lip sync"] = "route 2: judge against this clip's own generated audio"

    criteria = [{"criterion": name, "look_for": look, "verdict": "NEEDS REVIEW",
                 "evidence": hints.get(name, ""), "notes": ""} for name, look in CRITERIA]
    if not a.previous:
        criteria[-1]["evidence"] = "first clip: no cut into it" if a.first_clip else "no previous clip given"
        if a.first_clip:
            criteria[-1]["verdict"] = "PASS"
    overall = "FAIL" if any(t["verdict"] == "FAIL" for t in technical) else "NEEDS REVIEW"
    return {
        "clip_id": a.clip_id, "video": info["file"], "created": datetime.now().isoformat(timespec="seconds"),
        "overall": overall, "technical": technical, "criteria": criteria,
        "frames": frames["frames"], "measured": measured, "inspect": info,
    }


def to_markdown(r):
    lines = [f"# QA report: {r['clip_id']}", "",
             f"- File: `{r['video']}`", f"- Created: {r['created']}",
             f"- **Overall: {r['overall']}**  (edit after reviewing: PASS / NEEDS REVIEW / FAIL)", "",
             "## Measured", "", "| Check | Verdict | Detail |", "|---|---|---|"]
    lines += [f"| {t['check']} | {t['verdict']} | {t['detail']} |" for t in r["technical"]]
    lines += ["", "## Review", "",
              "Look at the frames below and play the clip. Replace NEEDS REVIEW with PASS or FAIL and say what you saw.",
              "", "| # | Criterion | Verdict | Look for | Measured hint | Reviewer notes |", "|---|---|---|---|---|---|"]
    lines += [f"| {i} | {c['criterion']} | {c['verdict']} | {c['look_for']} | {c['evidence']} | {c['notes']} |"
              for i, c in enumerate(r["criteria"], 1)]
    lines += ["", "## Frames", ""] + [f"- {f['label']} ({f['time']} s): `{f['path']}`" for f in r["frames"]]
    lines += ["", "## Decision", "",
              "- [ ] Accept", "- [ ] Regenerate (needs a new dry run and a new approval)",
              "- [ ] Edit in Flow", "- [ ] Fix in post", "", "Reason:", ""]
    return "\n".join(lines)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video", type=Path)
    ap.add_argument("--clip-id", required=True)
    ap.add_argument("--out", type=Path, required=True, help="report path (.md); a .json is written beside it")
    ap.add_argument("--expected-duration", type=float)
    ap.add_argument("--tolerance", type=float, default=0.35, help="seconds the duration may differ from the plan")
    ap.add_argument("--ratio", choices=["16:9", "9:16", "1:1", "4:3"])
    ap.add_argument("--min-height", type=int, help="e.g. 720")
    ap.add_argument("--reference", type=Path, help="character reference frame")
    ap.add_argument("--previous", type=Path, help="the clip before this one, to measure the seam")
    ap.add_argument("--first-clip", action="store_true", help="this clip opens the video (no cut into it)")
    ap.add_argument("--route", type=int, choices=[1, 2], default=1, help="1 original audio, 2 generated voice")
    ap.add_argument("--samples", type=int, default=5, help="frames to extract for review")
    ap.add_argument("--frames-dir", type=Path)
    a = ap.parse_args()
    for p in (a.video, a.reference, a.previous):
        if p is not None and not p.is_file():
            raise SystemExit(f"Not found: {p}")
    report = build(a)
    a.out.parent.mkdir(parents=True, exist_ok=True)
    a.out.write_text(to_markdown(report), encoding="utf-8")
    a.out.with_suffix(".json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({"clip_id": report["clip_id"], "overall": report["overall"],
                      "technical": report["technical"], "report": str(a.out.resolve())}, indent=2))


if __name__ == "__main__":
    main()
