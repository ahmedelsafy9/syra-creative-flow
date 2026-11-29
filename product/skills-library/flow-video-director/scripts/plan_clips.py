#!/usr/bin/env python3
"""Compare ways of splitting a recording into clips and recommend one.

The limits are arguments on purpose: take them from flow_capabilities for the model you will use.

    # Omni 1.2 Flash as Flow showed it on 2026-11-15: any whole second from 3 to 15
    python plan_clips.py --audio-json plan/audio.json --min 3 --max 15 --credits-per-second 3

    # a model with fixed choices (Omni 1.1 Flash: 4, 6, 8 or 10 s)
    python plan_clips.py --duration 56 --pauses 9.8:0.6,19.5:0.4,30.1:0.7,41.0:0.5 --allowed 4,6,8,10

    # a fixed-length model (Veo: 8 s)
    python plan_clips.py --audio-json plan/audio.json --allowed 8

A cut is only ever placed in a pause. Each clip is generated at the next allowed length at or above its
audio segment; the surplus ("trim") is cut off in assembly. With no pauses to cut in, the even splits it
prints are flagged unverified: check them against the transcript before using them.
"""
import argparse
import json
import math
import sys
from pathlib import Path

EDGE = 0.75  # no cut this close to the start or the end


def gen_length(segment, lo, hi, allowed, tail):
    """Length to generate for an audio segment, or None when no allowed length fits."""
    need = segment + tail
    if allowed:
        fits = [a for a in allowed if a >= need - 1e-6]
        return min(fits) if fits else None
    length = max(lo, math.ceil(need - 1e-6))
    return length if length <= hi else None


def score(segments, gens, pause_lens, weights):
    seams = len(segments) - 1
    trim = sum(g - s for g, s in zip(gens, segments))
    mean = sum(segments) / len(segments)
    spread = math.sqrt(sum((s - mean) ** 2 for s in segments) / len(segments))
    weak = sum(1.0 / max(p, 0.05) for p in pause_lens)  # short pauses are risky places to cut
    return (weights["seam"] * seams + weights["trim"] * trim + weights["spread"] * spread + weights["weak"] * weak)


def best_for_k(duration, cands, k, lo, hi, allowed, tail, weights):
    """Best choice of k-1 cut points among the candidate pauses, by exhaustive DP over (candidate, cuts used)."""
    pts = [(0.0, 0.0)] + cands + [(duration, 0.0)]
    n = len(pts)
    INF = float("inf")
    # cost[j][c] = best partial cost with a cut at pts[j] having used c cuts; partial cost sums trim + weak terms
    cost = [[INF] * (k + 1) for _ in range(n)]
    back = [[None] * (k + 1) for _ in range(n)]
    cost[0][0] = 0.0
    for j in range(1, n):
        for i in range(j):
            seg = pts[j][0] - pts[i][0]
            g = gen_length(seg, lo, hi, allowed, tail)
            if g is None:
                continue
            step = weights["trim"] * (g - seg) + (weights["weak"] / max(pts[j][1], 0.05) if j < n - 1 else 0.0)
            for c in range(1, k + 1):
                if cost[i][c - 1] + step < cost[j][c]:
                    cost[j][c] = cost[i][c - 1] + step
                    back[j][c] = i
    if cost[n - 1][k] == INF:
        return None
    idx, j, c = [], n - 1, k
    while j is not None and c >= 0:
        idx.append(j)
        j, c = back[j][c], c - 1
    idx.reverse()
    return [pts[i] for i in idx]


def describe(points, lo, hi, allowed, tail, weights, rate, verified=True):
    times = [p[0] for p in points]
    segments = [round(b - a, 3) for a, b in zip(times, times[1:])]
    gens = [gen_length(s, lo, hi, allowed, tail) for s in segments]
    pauses = [p[1] for p in points[1:-1]]
    total = sum(gens)
    out = {
        "clips": len(segments),
        "seams": len(segments) - 1,
        "cuts_at": [round(t, 2) for t in times[1:-1]],
        "pause_at_each_cut": [round(p, 2) for p in pauses],
        "weakest_pause": round(min(pauses), 2) if pauses else None,
        "audio_segments": segments,
        "generate_seconds": gens,
        "total_generated_seconds": total,
        "trim_seconds": round(total - sum(segments), 2),
        "longest_clip": max(gens),
        "score": round(score(segments, gens, pauses, weights), 3) if verified else None,
        "cuts_verified_in_pauses": verified,
    }
    if rate is not None:
        out["estimated_credits"] = round(total * rate, 1)
    return out


def plan(duration, cut_candidates, lo, hi, allowed=None, tail=0.0, rate=None, extra=2, weights=None):
    weights = weights or {"seam": 4.0, "trim": 1.0, "spread": 0.3, "weak": 1.0}
    allowed = sorted(allowed) if allowed else None
    longest = max(allowed) if allowed else hi
    cands = sorted((float(t), float(p)) for t, p in cut_candidates if EDGE < float(t) < duration - EDGE)
    k_min = max(1, math.ceil((duration + tail) / longest - 1e-9))
    alternatives, notes = [], []
    for k in range(k_min, k_min + extra + 1):
        if k - 1 > len(cands):
            break
        points = best_for_k(duration, cands, k, lo, hi, allowed, tail, weights)
        if points:
            alternatives.append(describe(points, lo, hi, allowed, tail, weights, rate))
    if not alternatives:
        # No pause-respecting plan: show even splits so the size of the job is visible, but mark them unverified
        notes.append("No split with every cut in a detected pause fits the length limits. The even splits below "
                     "are NOT checked against speech: place each cut by hand in the transcript, or re-run "
                     "analyze_audio.py with a higher --noise-db / shorter --min-silence.")
        for k in range(k_min, k_min + extra + 1):
            pts = [(duration * i / k, 0.0) for i in range(k + 1)]
            if all(gen_length(b[0] - a[0], lo, hi, allowed, tail) is not None for a, b in zip(pts, pts[1:])):
                alternatives.append(describe(pts, lo, hi, allowed, tail, weights, rate, verified=False))
    ranked = sorted((a for a in alternatives if a["score"] is not None), key=lambda a: a["score"])
    recommended = ranked[0] if ranked else None
    if recommended:
        why = [f"{recommended['clips']} clips, {recommended['seams']} seams, every cut inside a pause"]
        if recommended["weakest_pause"] is not None:
            why.append(f"shortest pause used {recommended['weakest_pause']} s")
        why.append(f"{recommended['trim_seconds']} s generated beyond the audio")
        fewer = [a for a in alternatives if a["clips"] < recommended["clips"]]
        if fewer:
            why.append(f"preferred over {fewer[0]['clips']} clips, whose cuts fall in shorter pauses or waste more footage")
        notes.append("Recommended: " + "; ".join(why) + ".")
    return {
        "duration_seconds": duration,
        "limits": {"min": lo, "max": hi, "allowed": allowed, "tail_seconds": tail},
        "cut_candidates_used": len(cands),
        "minimum_clips_by_length": k_min,
        "alternatives": alternatives,
        "recommended": recommended,
        "notes": notes,
    }


def parse_pauses(text):
    out = []
    for item in filter(None, (x.strip() for x in text.split(","))):
        t, _, p = item.partition(":")
        out.append((float(t), float(p) if p else 0.4))
    return out


def table(result):
    rows = ["clips  seams  generate (s)                 total  trim   weakest pause  credits  cuts in pauses"]
    for a in result["alternatives"]:
        star = "*" if a is result["recommended"] else " "
        rows.append(f"{star}{a['clips']:<5} {a['seams']:<6} {'+'.join(str(g) for g in a['generate_seconds']):<28} "
                    f"{a['total_generated_seconds']:<6} {a['trim_seconds']:<6} "
                    f"{str(a['weakest_pause']):<14} {str(a.get('estimated_credits', '-')):<8} "
                    f"{'yes' if a['cuts_verified_in_pauses'] else 'NO - unverified'}")
    return "\n".join(rows)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--audio-json", type=Path, help="output of analyze_audio.py --json")
    ap.add_argument("--duration", type=float, help="recording length in seconds (when no --audio-json)")
    ap.add_argument("--pauses", default="", help="cut candidates as time[:pause_seconds], comma separated")
    ap.add_argument("--min", type=int, default=3, dest="lo", help="shortest clip the model takes")
    ap.add_argument("--max", type=int, default=15, dest="hi", help="longest clip the model takes")
    ap.add_argument("--allowed", default="", help="exact lengths the model offers, e.g. 4,6,8,10 (overrides --min/--max)")
    ap.add_argument("--tail", type=float, default=0.0, help="extra seconds of picture to keep after each segment")
    ap.add_argument("--credits-per-second", type=float, help="rate Flow quoted for this setup, for a rough total")
    ap.add_argument("--extra", type=int, default=2, help="how many clip counts above the minimum to compare")
    ap.add_argument("--json", type=Path, help="write the full comparison here")
    a = ap.parse_args()

    if a.audio_json:
        audio = json.loads(a.audio_json.read_text(encoding="utf-8"))
        duration = float(audio["duration_seconds"])
        cands = [(c["time"], c["pause_seconds"]) for c in audio.get("cut_candidates", [])]
    elif a.duration:
        duration, cands = a.duration, parse_pauses(a.pauses)
    else:
        ap.error("give --audio-json or --duration")
    allowed = [int(x) for x in a.allowed.split(",") if x.strip()] or None
    result = plan(duration, cands, a.lo, a.hi, allowed, a.tail, a.credits_per_second, a.extra)
    if a.json:
        a.json.parent.mkdir(parents=True, exist_ok=True)
        a.json.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(f"Recording {duration:.2f} s; {result['cut_candidates_used']} usable pauses; "
          f"minimum {result['minimum_clips_by_length']} clip(s) by length.")
    print(table(result) if result["alternatives"] else "No feasible split.")
    for n in result["notes"]:
        print(n)
    if not result["alternatives"]:
        sys.exit(2)


if __name__ == "__main__":
    main()
