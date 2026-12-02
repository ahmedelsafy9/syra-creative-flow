#!/usr/bin/env python3
"""A course: its lessons, where each one's files are, and how far each one has got.

  python course.py init <course folder> [--title "..."] [--category <slug>] [--subcategory <slug>]
                       [--language en|ar|auto]
      Finds the voiceovers and scripts in the folder, pairs them by lesson number (1.1, 01, "Lesson 3"…, else by
      order), extracts each script's text to _course/scripts/LNN.txt (txt, md, docx; pdf when pypdf is there), and
      writes _course/course.json. CHECK THE PAIRING it prints and fill each lesson's code, chapter and title from the
      course overview: course.json is the source every lesson session reads.

  python course.py show <course folder>          the lessons as course.json has them
  python course.py palette <course folder>       the course's colours: the category's primary palette + the
                                                 subcategory's secondary (support) palette, merged into the
                                                 `colors` block for the course style's tokens.json; or the
                                                 course's own colours when _course/palette.json exists
  python course.py prepare-all <course folder>   prepare.py for every lesson (needs the course style): master sound
                                                 track, timeline, transcript moved from raw/
  python course.py status <course folder>        one line per lesson: transcript, prepared, storyboard, build, the
                                                 lesson session's own step, render
  python course.py mark <course folder> <n> --step <step> [--note "..."] [--project-id ID] [--render PATH]
      What a lesson session writes as it goes (steps: started, storyboard, cards, built, checked, in-syra, sound,
      rendering, rendered, qa-ok, done, failed). _course/status/LNN.json; the course session reads it.

  python course.py fields <course folder> <n>     the words the course frame shows for lesson n (storyboard chrome.fields)
  python course.py idea <course folder> <n> "<idea> · <time>"   add a scene idea to _course/ideas.md (safe while
                                                 other lessons write too)
  python course.py wait <course folder> [--stall-min 45] [--max-hours 24]
      For the course session, in the background: returns when every lesson is done or failed (exit 0), or when a
      lesson has gone --stall-min minutes without a step (exit 2, naming it), so the course session wakes up to act.
  python course.py wait-raw <course folder> <n>   for a lesson session whose lesson isn't prepared yet: returns when
                                                 its background transcript exists (0), still running (3), missing (1)
  python course.py phase <course folder> [--set <phase>] [--note ".."] [--waiting "what the user must do" | ""]
      The course session's own progress (inputs, look, plan, style, frame, sample, preflight, lessons, checking,
      done, failed), and what it waits for from the user. _course/status/_course.json; the root session reads it.
  python course.py look <course folder> [--set <style id> ...] [--note ".."]
      The SYRA Studio style(s) the user picked for the course: _course/style/look.json (+ look/<id>.md copies).
  python course.py slot take|free|list [styles-view|syra] --owner <course folder> [--part L03|sample|frame]
                       [--max-wait 0]
      A place held across turns, for the whole PC (exit 3: all taken, and by whom). styles-view: SYRA Studio's Styles
      view is one for every course, so one course session at a time shows its suggestions there. syra: at most
      syra_projects_at_once (config, default 12) SYRA Studio projects open at once across every course; a lesson
      holds one from its handoff until close_project (course.py mark keeps it fresh).

Many courses at once (the root session):
  python course.py fleet <course> <course> ...     one line per course: phase, what it waits for, lessons done; RAM
  python course.py wait-fleet <course> ... [--stall-min 90] [--max-hours 30]
      In the background: returns when every course is done or failed (0), or when a course running its lessons has
      been quiet too long (2, naming it).

  python course.py sheet <course folder>          output/_course-sheet.png: the same moments of every finished
                                                 lesson side by side (intro, body, outro), to check they match
  python course.py report <course folder>         _course/report.md: every lesson's video, length, notes

The course folder is the user's: voiceovers, scripts, the overview. Everything this skill makes goes in
<course>/_course/ (course.json, style/, plan.md, ideas.md, lessons/LNN/ work dirs, status/, logs) and the finished
videos in <course>/output/.
"""
from __future__ import annotations

import argparse
import datetime as _dt
import json
import os
import re
import subprocess
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_config, load_json, save_json, tc  # noqa: E402

HERE = Path(__file__).resolve().parent
AUDIO = {".wav", ".mp3", ".m4a", ".aac", ".flac", ".ogg", ".opus", ".wma"}
TEXT = {".txt", ".md", ".docx", ".pdf", ".rtf"}
STEPS = ["started", "storyboard", "cards", "built", "checked", "in-syra", "sound", "rendering", "rendered", "qa-ok",
         "done", "failed"]


def cdir(course: Path) -> Path:
    return course / "_course"


def load_course(course: Path) -> dict:
    p = cdir(course) / "course.json"
    if not p.exists():
        sys.exit(f"[error] {p} missing — run `course.py init {course}` first")
    return load_json(p)


def lesson_key(name: str) -> tuple | None:
    """'V1.2 Projection.wav' -> (1, 2); 'Lesson 03.mp3' -> (3,); '07-script.docx' -> (7,). None when no number."""
    stem = Path(name).stem
    m = re.search(r"(\d{1,2})\s*[._\-]\s*(\d{1,2})(?!\d)", stem)
    if m:
        return int(m.group(1)), int(m.group(2))
    m = re.search(r"(\d{1,3})", stem)
    return (int(m.group(1)),) if m else None


def natural(name: str) -> list:
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", name)]


def docx_text(path: Path) -> str:
    with zipfile.ZipFile(path) as z:
        xml = z.read("word/document.xml").decode("utf-8", "replace")
    xml = re.sub(r"</w:p>", "\n", xml)
    xml = re.sub(r"<w:tab/>", "\t", xml)
    text = re.sub(r"<[^>]+>", "", xml)
    for a, b in (("&amp;", "&"), ("&lt;", "<"), ("&gt;", ">"), ("&quot;", '"'), ("&apos;", "'")):
        text = text.replace(a, b)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def script_text(path: Path) -> str | None:
    ext = path.suffix.lower()
    try:
        if ext in (".txt", ".md", ".rtf"):
            return path.read_text(encoding="utf-8-sig", errors="replace").replace("\ufeff", "")
        if ext == ".docx":
            return docx_text(path)
        if ext == ".pdf":
            try:
                from pypdf import PdfReader  # optional
            except ImportError:
                return None
            return "\n".join((pg.extract_text() or "") for pg in PdfReader(str(path)).pages)
    except Exception as e:  # pragma: no cover
        print(f"[course] could not read {path.name}: {e}")
    return None


def find_files(course: Path) -> tuple[list[Path], list[Path], list[Path]]:
    files = [p for p in course.rglob("*") if p.is_file() and "_course" not in p.parts and "output" not in p.parts]
    audio = sorted((p for p in files if p.suffix.lower() in AUDIO), key=lambda p: natural(p.name))
    texts = [p for p in files if p.suffix.lower() in TEXT]
    overview = [p for p in texts if re.search(r"overview|outline|syllabus|brief", p.name, re.I)]
    scripts = sorted((p for p in texts if p not in overview), key=lambda p: natural(p.name))
    return audio, scripts, overview


def pair(audio: list[Path], scripts: list[Path]) -> list[tuple[Path, Path | None]]:
    by_key = {}
    for s in scripts:
        k = lesson_key(s.name)
        if k is not None and k not in by_key:
            by_key[k] = s
    keys = [lesson_key(a.name) for a in audio]
    if all(k is not None for k in keys) and len(set(keys)) == len(keys) and all(k in by_key for k in keys):
        return [(a, by_key[k]) for a, k in zip(audio, keys)]
    # fall back to order
    return [(a, scripts[i] if i < len(scripts) else None) for i, a in enumerate(audio)]


def cmd_init(a) -> None:
    course = Path(a.course).resolve()
    if not course.is_dir():
        sys.exit(f"[error] not a folder: {course}")
    audio, scripts, overview = find_files(course)
    if not audio:
        sys.exit(f"[error] no voiceovers ({', '.join(sorted(AUDIO))}) in {course}")
    pairs = pair(audio, scripts)
    old = load_json(cdir(course) / "course.json") if (cdir(course) / "course.json").exists() else {}
    (cdir(course) / "scripts").mkdir(parents=True, exist_ok=True)
    lessons = []
    for n, (vo, sc) in enumerate(pairs, 1):
        prev = next((l for l in old.get("lessons", []) if l.get("vo") == str(vo)), {})
        txt = None
        if sc is not None:
            t = script_text(sc)
            if t:
                txt = cdir(course) / "scripts" / f"L{n:02d}.txt"
                txt.write_text(t, encoding="utf-8")
        key = lesson_key(vo.name)
        lessons.append({
            "n": n,
            "id": f"L{n:02d}",
            "code": prev.get("code") or (f"V{key[0]}.{key[1]}" if key and len(key) == 2 else ""),
            "chapter": prev.get("chapter") or (key[0] if key and len(key) == 2 else None),
            "chapter_title": prev.get("chapter_title", ""),
            "title": prev.get("title") or re.sub(r"^[\sVv]*\d+([._\-]\d+)?[\s._\-]*", "", vo.stem).strip() or vo.stem,
            "vo": str(vo),
            "script": str(sc) if sc else "",
            "script_text": str(txt) if txt else "",
            "workdir": str(cdir(course) / "lessons" / f"L{n:02d}"),
        })
    data = {
        "title": a.title or old.get("title") or course.name,
        "subtitle": old.get("subtitle", ""),
        "category": a.category or old.get("category", ""),
        "subcategory": a.subcategory or old.get("subcategory", ""),
        "language": a.language or old.get("language", "auto"),
        "glossary": old.get("glossary", []),
        "folder": str(course),
        "overview": [str(p) for p in overview],
        "style": str(cdir(course) / "style"),
        "output": str(course / "output"),
        "lessons": lessons,
        "created": old.get("created") or _dt.datetime.now().isoformat(timespec="seconds"),
    }
    save_json(cdir(course) / "course.json", data)
    print(f"[course] {len(lessons)} lessons in {course}")
    for l in lessons:
        sc = Path(l["script"]).name if l["script"] else "— NO SCRIPT —"
        flag = "" if l["script_text"] or not l["script"] else "  (text not extracted: read it yourself)"
        print(f"  {l['id']}  {l['code'] or '?':6s} {Path(l['vo']).name}  <->  {sc}{flag}")
    if len(scripts) != len(audio):
        print(f"[course] WARNING: {len(audio)} voiceovers but {len(scripts)} scripts — check the pairing")
    if overview:
        print(f"[course] overview: {', '.join(p.name for p in overview)}")
    print(f"[course] wrote {cdir(course) / 'course.json'} — check the pairing, then fill code / chapter / "
          "chapter_title / title for every lesson, the course title, subtitle, category and glossary")


def cmd_show(a) -> None:
    c = load_course(Path(a.course).resolve())
    print(f"{c['title']} — {c.get('subtitle', '')}\ncategory: {c.get('category')} / {c.get('subcategory') or '-'}  "
          f"language: {c.get('language')}")
    for l in c["lessons"]:
        print(f"  {l['id']} {l.get('code', ''):6s} ch{l.get('chapter')} {l['title']}")


def cmd_palette(a) -> None:
    import json
    from common import SKILL_DIR
    course = Path(a.course).resolve()
    c = load_course(course)
    own = cdir(course) / "palette.json"
    if own.exists():  # the user gave this course its own colours (not saved for the category)
        print(f"[course] this course's own colours: {own}", file=sys.stderr)
        print(json.dumps({"colors": load_json(own)["colors"]}, ensure_ascii=False, indent=2))
        return
    cat, sub = c.get("category"), c.get("subcategory")
    if not cat:
        sys.exit("[error] course.json has no category")
    prim = SKILL_DIR / "categories" / cat / "palette.json"
    if not prim.exists():
        sys.exit(f"[error] no primary palette for category '{cat}' ({prim}) — the user gives it (categories/README.md)")
    colors = dict(load_json(prim)["colors"])
    if sub:
        sec = SKILL_DIR / "categories" / cat / sub / "palette.json"
        if not sec.exists():
            sys.exit(f"[error] no secondary palette for subcategory '{sub}' ({sec}) — the user gives it "
                     "(categories/README.md)")
        sp = load_json(sec)["colors"]
        colors["support"] = list(sp.get("support", []))
        if sp.get("support_surface"):
            colors["support_surface"] = sp["support_surface"]
    else:
        print("[course] no subcategory in course.json: primary palette only", file=sys.stderr)
    print(json.dumps({"colors": colors}, ensure_ascii=False, indent=2))


def output_base(c: dict, l: dict) -> str:
    title = re.sub(r'[<>:"/\\|?*\x00-\x1f]', " ", l["title"]).strip().rstrip(".")
    code = f"{l['code']} " if l.get("code") else ""
    return str(Path(c["output"]) / f"{l['id']} {code}{title}"[:120].strip())


def cmd_prepare_all(a) -> None:
    course = Path(a.course).resolve()
    c = load_course(course)
    style = Path(c["style"])
    if not (style / "style.json").exists() or not (style / "tokens.resolved.json").exists():
        sys.exit(f"[error] the course style isn't ready ({style}): style.json and design.py build first")
    py = load_config().get("python") or sys.executable
    bad = 0
    for l in c["lessons"]:
        if a.lesson and l["n"] not in a.lesson:
            continue
        if not (Path(l["workdir"]) / "raw" / "transcript.json").exists() and not (Path(l["workdir"]) / "transcript.json").exists()                 and not (cdir(course) / "transcribe.done").exists():
            print(f"[course] {l['id']}: not transcribed yet (the background job is still running): skipped; its lesson "
                  "session prepares it (course.py wait-raw, then prepare-all --lesson)")
            continue
        cmd = [py, str(HERE / "prepare.py"), l["vo"], "--style", str(style), "--workdir", l["workdir"],
               "--output-base", output_base(c, l)]
        if a.retranscript:
            cmd.append("--retranscript")
        print(f"[course] {l['id']}: prepare")
        rc = subprocess.call(cmd)
        bad += rc != 0
    sys.exit(1 if bad else 0)


def read_status(course: Path, lid: str) -> dict:
    p = cdir(course) / "status" / f"{lid}.json"
    return load_json(p) if p.exists() else {}


def cmd_status(a) -> None:
    course = Path(a.course).resolve()
    c = load_course(course)
    rows = []
    for l in c["lessons"]:
        wd = Path(l["workdir"])
        st = read_status(course, l["id"])
        meta = load_json(wd / "metadata.json") if (wd / "metadata.json").exists() else {}
        rows.append({
            "id": l["id"], "raw": (wd / "raw" / "transcript.json").exists(), "prep": bool(meta),
            "tr": (wd / "transcript.json").exists(), "sb": (wd / "storyboard.json").exists(),
            "built": (wd / "public" / "index.html").exists(), "len": tc(meta.get("duration", 0), ms=False) if meta else "",
            "step": st.get("step", ""), "when": st.get("updated", "")[11:16], "render": st.get("render", ""),
            "note": st.get("note", ""), "project": st.get("project_id", ""),
        })
    y = lambda b: "✓" if b else "·"  # noqa: E731
    print(f"{c['title']} — {len(rows)} lessons")
    print("  id   raw prep tr  sb  built len    step         at     render / note")
    for r in rows:
        tail = Path(r["render"]).name if r["render"] else r["note"][:60]
        print(f"  {r['id']}  {y(r['raw'])}   {y(r['prep'])}    {y(r['tr'])}   {y(r['sb'])}   {y(r['built'])}     "
              f"{r['len']:6s} {r['step']:12s} {r['when']:6s} {tail}")
    done = sum(r["step"] == "done" for r in rows)
    failed = [r["id"] for r in rows if r["step"] == "failed"]
    print(f"  done {done}/{len(rows)}" + (f"   failed: {', '.join(failed)}" if failed else ""))
    if a.json:
        save_json(cdir(course) / "status.json", rows)


def cmd_mark(a) -> None:
    course = Path(a.course).resolve()
    c = load_course(course)
    l = next((x for x in c["lessons"] if x["n"] == a.n), None)
    if not l:
        sys.exit(f"[error] no lesson {a.n}")
    if a.step not in STEPS:
        sys.exit(f"[error] step must be one of {', '.join(STEPS)}")
    st = read_status(course, l["id"])
    hist = st.get("history", [])
    now = _dt.datetime.now().isoformat(timespec="seconds")
    hist.append({"step": a.step, "at": now, "note": a.note or ""})
    st.update({"id": l["id"], "step": a.step, "updated": now, "history": hist[-40:]})
    if a.note is not None:
        st["note"] = a.note
    if a.project_id:
        st["project_id"] = a.project_id
    if a.project_dir:
        st["project_dir"] = a.project_dir
    if a.render:
        st["render"] = a.render
    if a.session:
        st["session"] = a.session
    save_json(cdir(course) / "status" / f"{l['id']}.json", st)
    refresh_slots(slot_owner(str(course), l["id"]))
    print(f"[course] {l['id']}: {a.step}" + (f" — {a.note}" if a.note else ""))


def lesson_of(c: dict, n: int) -> dict:
    l = next((x for x in c["lessons"] if x["n"] == n), None)
    if not l:
        sys.exit(f"[error] no lesson {n}")
    return l


def fields_for(c: dict, n: int) -> dict:
    """The frame's words for lesson n. style.json -> fields names which ones the frame shows."""
    l = lesson_of(c, n)
    total = len(c["lessons"])
    nxt = next((x for x in c["lessons"] if x["n"] == n + 1), None)
    ch = l.get("chapter")
    return {
        "course_title": c["title"],
        "course_subtitle": c.get("subtitle", ""),
        "chapter": f"Chapter {ch}" if ch else "",
        "chapter_number": str(ch or ""),
        "chapter_title": l.get("chapter_title", ""),
        "lesson_code": l.get("code", ""),
        "lesson_number": str(n),
        "lesson_count": str(total),
        "lesson_label": f"Lesson {n} of {total}",
        "lesson_title": l["title"],
        "next_label": "Next lesson" if nxt else "Course complete",
        "next_title": nxt["title"] if nxt else c["title"],
    }


def cmd_fields(a) -> None:
    import json
    c = load_course(Path(a.course).resolve())
    f = fields_for(c, a.n)
    style = Path(c["style"]) / "style.json"
    if style.exists():
        wanted = (load_json(style).get("fields") or {}).keys()
        if wanted:
            f = {k: f.get(k, "") for k in wanted}
    print(json.dumps(f, ensure_ascii=False, indent=2))


def cmd_idea(a) -> None:
    from common import heavy_slot
    course = Path(a.course).resolve()
    c = load_course(course)
    l = lesson_of(c, a.n)
    p = cdir(course) / "ideas.md"
    with heavy_slot(cdir(course), "ideas", 1, stale_min=2):
        if not p.exists():
            p.write_text("# Scene ideas used in this course\n\nOne line each: lesson · idea · time. Read it before "
                         "designing; an idea already here needs a different form.\n\n", encoding="utf-8")
        with open(p, "a", encoding="utf-8") as f:
            for idea in a.text:
                f.write(f"- {l['id']} · {idea.strip()}\n")
    print(f"[course] {len(a.text)} idea(s) added for {l['id']}")


def cmd_wait(a) -> None:
    import time
    course = Path(a.course).resolve()
    c = load_course(course)
    t0 = time.time()
    while True:
        now = _dt.datetime.now()
        open_, stalled = [], []
        for l in c["lessons"]:
            st = read_status(course, l["id"])
            step = st.get("step", "")
            if step in ("done", "failed"):
                continue
            open_.append(l["id"])
            upd = st.get("updated")
            last = _dt.datetime.fromisoformat(upd) if upd else _dt.datetime.fromtimestamp(t0)
            # waiting in the render queue is quiet by nature: allow it 4x longer
            limit = a.stall_min * (4 if step in ("rendering",) else 1)
            if (now - last).total_seconds() > limit * 60:
                stalled.append(f"{l['id']} ({step or 'no step yet'} since {last:%H:%M})")
        if not open_:
            print("[wait] every lesson is done or failed")
            cmd_status(argparse.Namespace(course=a.course, json=True))
            sys.exit(0)
        if stalled:
            print("[wait] stalled: " + ", ".join(stalled))
            cmd_status(argparse.Namespace(course=a.course, json=True))
            sys.exit(2)
        if time.time() - t0 > a.max_hours * 3600:
            print(f"[wait] still open after {a.max_hours} h: {', '.join(open_)}")
            sys.exit(3)
        time.sleep(60)


def latest_render(course: Path, l: dict) -> Path | None:
    st = read_status(course, l["id"])
    if st.get("render") and Path(st["render"]).exists():
        return Path(st["render"])
    wd = Path(l["workdir"])
    if (wd / "last_render.txt").exists():
        p = Path((wd / "last_render.txt").read_text(encoding="utf-8").strip())
        if p.exists():
            return p
    return None


def cmd_sheet(a) -> None:
    from common import probe, require_bin, run
    require_bin("ffmpeg")
    course = Path(a.course).resolve()
    c = load_course(course)
    tmp = cdir(course) / "sheet"
    tmp.mkdir(parents=True, exist_ok=True)
    rows = []
    for l in c["lessons"]:
        mp4 = latest_render(course, l)
        if not mp4:
            continue
        wd = Path(l["workdir"])
        ch = load_json(wd / "chrome.json") if (wd / "chrome.json").exists() else {}
        dur = probe(mp4)["duration"]
        b0, b1 = (ch.get("body") or [0, dur])
        times = [(ch.get("intro") or [0, 1.5])[1] * 0.6, b0 + (b1 - b0) * 0.25, b0 + (b1 - b0) * 0.5,
                 b0 + (b1 - b0) * 0.75, (ch.get("outro") or [dur - 2, dur])[0] + 1.2]
        frames = []
        for k, t in enumerate(times):
            fp = tmp / f"{l['id']}_{k}.png"
            run(["ffmpeg", "-y", "-v", "error", "-ss", f"{max(0, min(t, dur - 0.1)):.2f}", "-i", str(mp4),
                 "-frames:v", "1", "-vf", "scale=384:216", str(fp)])
            frames.append(fp)
        row = tmp / f"{l['id']}_row.png"
        run(["ffmpeg", "-y", "-v", "error", *sum([["-i", str(f)] for f in frames], []),
             "-filter_complex", f"hstack=inputs={len(frames)}", str(row)])
        rows.append(row)
    if not rows:
        sys.exit("[error] no finished lesson videos yet")
    out = Path(c["output"]) / "_course-sheet.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    if len(rows) == 1:
        import shutil
        shutil.copy2(rows[0], out)
    else:
        run(["ffmpeg", "-y", "-v", "error", *sum([["-i", str(r)] for r in rows], []),
             "-filter_complex", f"vstack=inputs={len(rows)}", str(out)])
    print(f"[course] {out}  ({len(rows)} lessons: intro · 25% · 50% · 75% · outro)")


def cmd_report(a) -> None:
    from common import probe
    course = Path(a.course).resolve()
    c = load_course(course)
    lines = [f"# {c['title']} — course report", "", f"_{_dt.datetime.now():%Y-%m-%d %H:%M}_", "",
             "| Lesson | Title | Length | Video | Step | Notes |", "|---|---|---|---|---|---|"]
    for l in c["lessons"]:
        st = read_status(course, l["id"])
        mp4 = latest_render(course, l)
        ln = tc(probe(mp4)["duration"], ms=False) if mp4 else ""
        lines.append(f"| {l['id']} {l.get('code', '')} | {l['title']} | {ln} | {mp4.name if mp4 else '—'} | "
                     f"{st.get('step', '')} | {st.get('note', '').replace('|', '/')} |")
    out = cdir(course) / "report.md"
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(out.read_text(encoding="utf-8"))


# ---------------------------------------------------------------- the course session's phase, and many courses
PHASES = ["inputs", "look", "plan", "style", "frame", "sample", "preflight", "lessons", "checking", "done", "failed"]


def phase_file(course: Path) -> Path:
    return cdir(course) / "status" / "_course.json"


def read_phase(course: Path) -> dict:
    p = phase_file(course)
    return load_json(p) if p.exists() else {}


def cmd_phase(a) -> None:
    course = Path(a.course).resolve()
    load_course(course)
    ph = read_phase(course)
    if a.set:
        if a.set not in PHASES:
            sys.exit(f"[error] phase must be one of {', '.join(PHASES)}")
        now = _dt.datetime.now().isoformat(timespec="seconds")
        hist = ph.get("history", [])
        hist.append({"phase": a.set, "at": now, "note": a.note or ""})
        ph.update({"phase": a.set, "updated": now, "history": hist[-60:]})
        if a.note is not None:
            ph["note"] = a.note
        if a.waiting is not None:
            ph["waiting"] = a.waiting
        if a.session:
            ph["session"] = a.session
        save_json(phase_file(course), ph)
    print(f"[course] phase: {ph.get('phase', '-')}" + (f" — waiting for the user: {ph['waiting']}"
                                                     if ph.get("waiting") else "") +
          (f" — {ph['note']}" if ph.get("note") else ""))


def cmd_look(a) -> None:
    """The SYRA Studio style(s) the user picked for this course: _course/style/look.json."""
    import json
    course = Path(a.course).resolve()
    c = load_course(course)
    style = Path(c["style"])
    p = style / "look.json"
    if a.set:
        save_json(p, {"styles": a.set, "note": a.note or "", "picked": _dt.datetime.now().isoformat(timespec="seconds")})
    if not p.exists():
        sys.exit("[course] no look picked yet: the course session asks the user to pick one in SYRA Studio "
                 "(orchestrate.md A2)")
    look = load_json(p)
    missing = [i for i in look["styles"] if not (style / "look" / f"{i}.md").exists()]
    print(json.dumps(look, ensure_ascii=False, indent=2))
    if missing:
        print(f"[course] save each style's DESIGN.md (get_style) as {style / 'look'}/<id>.md: missing "
              f"{', '.join(missing)}", file=sys.stderr)
        sys.exit(1)


def syra_places() -> int:
    """How many SYRA Studio projects this skill keeps open at once, for the whole PC (config syra_projects_at_once)."""
    from common import load_config
    try:
        return max(1, int(load_config().get("syra_projects_at_once") or 12))
    except (TypeError, ValueError):
        return 12


def slot_paths(what: str) -> list[Path]:
    """The lock files of a held place: one for the Styles view, syra_places() for "syra" (the open projects)."""
    from common import machine_locks_dir
    d = machine_locks_dir()
    if what == "syra":
        return [d / f"syra-held-{k:02d}.lock" for k in range(1, syra_places() + 1)]
    return [d / f"{what}-held.lock"]


def slot_owner(owner: str, part: str = "") -> str:
    o = str(Path(owner).resolve()) if owner and Path(owner).exists() else owner
    return f"{o} {part}".strip() if part else o


def _holder(p: Path) -> str:
    try:
        return p.read_text(encoding="utf-8", errors="replace").split("\n")[0].strip()
    except OSError:
        return ""


def refresh_slots(owner: str) -> None:
    """A lesson still at work keeps its SYRA Studio place: course.py mark touches the places it holds."""
    from common import machine_locks_dir
    for p in machine_locks_dir().glob("syra-held-*.lock"):
        if _holder(p) == owner:
            try:
                os.utime(p)
            except OSError:
                pass


def cmd_slot(a) -> None:
    """A place held across turns (not by one process).

    styles-view: one for the PC, while a course session's user picks there.
    syra: syra_projects_at_once places for the PC, one per SYRA Studio project this skill has open (a lesson's from
    its handoff to its close_project, a course's frame or sample while it is being made and shown)."""
    import time
    from common import machine_locks_dir
    if a.action == "list":
        d = machine_locks_dir()
        locks = sorted(d.glob("*.lock"))
        print(f"[slot] {d}" + ("" if locks else ": nothing held"))
        for q in locks:
            age = (time.time() - q.stat().st_mtime) / 60
            who = " · since ".join(q.read_text(encoding="utf-8", errors="replace").strip().splitlines())
            print(f"  {q.stem:20s} {age:5.0f} min  {who}")
        held = sum(1 for p in slot_paths("syra") if p.exists())
        print(f"[slot] syra: {held} of {syra_places()} places held")
        return
    if not a.what or not a.owner:
        sys.exit("[error] take/free need <what> and --owner")
    paths = slot_paths(a.what)
    owner = slot_owner(a.owner, a.part)
    if a.action == "free":
        mine = [p for p in paths if p.exists() and _holder(p) == owner]
        if mine:
            for p in mine:
                p.unlink(missing_ok=True)
        elif len(paths) == 1 and paths[0].exists():
            holder = _holder(paths[0])
            if not a.force:
                sys.exit(f"[slot] {a.what} is held by {holder}, not you: left alone (--force to free it anyway)")
            paths[0].unlink(missing_ok=True)
        print(f"[slot] {a.what}: " + ("free" if len(paths) == 1 else f"{owner} holds none now"))
        return
    t0, said = time.time(), 0.0
    while True:
        holders = []
        for p in paths:
            if p.exists() and _holder(p) == owner:
                os.utime(p)
                print(f"[slot] {a.what}: yours already")
                sys.exit(0)
        for p in paths:
            if p.exists() and time.time() - p.stat().st_mtime > a.stale_min * 60:
                p.unlink(missing_ok=True)
            try:
                fd = os.open(str(p), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
                os.write(fd, f"{owner}\n{_dt.datetime.now():%Y-%m-%d %H:%M}".encode("utf-8"))
                os.close(fd)
                print(f"[slot] {a.what}: yours" + (f" ({p.stem})" if len(paths) > 1 else ""))
                sys.exit(0)
            except FileExistsError:
                holders.append(_holder(p))
        shown = holders[0] if len(holders) == 1 else f"{len(holders)} others ({', '.join(holders[:3])}…)"
        if time.time() - t0 >= a.max_wait:
            print(f"[slot] {a.what} is in use by: {shown}")
            sys.exit(3)
        if time.time() - said > 60:
            print(f"[slot] waiting for {a.what} (in use by {shown})…", flush=True)
            said = time.time()
        time.sleep(5)


def cmd_wait_raw(a) -> None:
    """For a lesson session whose lesson isn't prepared yet: wait for its background transcript."""
    import time
    course = Path(a.course).resolve()
    c = load_course(course)
    l = lesson_of(c, a.n)
    raw = Path(l["workdir"]) / "raw" / "transcript.json"
    done = cdir(course) / "transcribe.done"
    t0 = time.time()
    while time.time() - t0 < a.max_wait:
        if raw.exists():
            print(f"[course] {l['id']}: raw transcript ready")
            sys.exit(0)
        if done.exists():
            print(f"[course] {l['id']}: transcription finished without this lesson ({done.read_text(encoding='utf-8').strip()}): "
                  f"run transcribe_all.py \"{course}\" --lesson {a.n}")
            sys.exit(1)
        time.sleep(10)
    print(f"[course] {l['id']}: still transcribing (other lessons or courses have the GPU): run this again")
    sys.exit(3)


def ram_gb() -> tuple[float, float] | None:
    """(total, free) GB of RAM, or None when this OS doesn't say."""
    try:
        if os.name == "nt":
            import ctypes

            class MS(ctypes.Structure):
                _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                            ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                            ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                            ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                            ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]
            m = MS()
            m.dwLength = ctypes.sizeof(MS)
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
            return m.ullTotalPhys / 2**30, m.ullAvailPhys / 2**30
        info = Path("/proc/meminfo").read_text()
        g = lambda k: int(re.search(rf"{k}:\s+(\d+)", info).group(1)) / 2**20  # noqa: E731
        return g("MemTotal"), g("MemAvailable")
    except Exception:
        return None


def course_summary(course: Path) -> dict:
    c = load_course(course)
    ph = read_phase(course)
    steps = [read_status(course, l["id"]) for l in c["lessons"]]
    ups = [s.get("updated") for s in steps if s.get("updated")] + ([ph["updated"]] if ph.get("updated") else [])
    return {
        "course": str(course), "title": c["title"], "lessons": len(c["lessons"]),
        "phase": ph.get("phase", ""), "waiting": ph.get("waiting", ""), "note": ph.get("note", ""),
        "session": ph.get("session", ""),
        "done": sum(s.get("step") == "done" for s in steps),
        "failed": [l["id"] for l, s in zip(c["lessons"], steps) if s.get("step") == "failed"],
        "last": max(ups) if ups else "",
    }


def cmd_fleet(a) -> None:
    import json
    rows = [course_summary(Path(x).resolve()) for x in a.courses]
    total = sum(r["lessons"] for r in rows)
    print(f"{len(rows)} courses, {total} lessons")
    for r in rows:
        tail = f"waiting for the user: {r['waiting']}" if r["waiting"] else r["note"][:70]
        fail = f"  failed {','.join(r['failed'])}" if r["failed"] else ""
        print(f"  {r['title'][:38]:38s} {r['phase'] or 'not started':10s} {r['done']:2d}/{r['lessons']:<2d}{fail}  "
              f"{r['last'][11:16]:5s}  {tail}")
    ram = ram_gb()
    if ram:
        n = syra_places()
        print(f"PC: {ram[0]:.1f} GB RAM, {ram[1]:.1f} GB free. SYRA Studio: {total + 2 * len(rows)} projects in this run "
              f"(one per lesson, plus each course's frame and sample), opened without a window and closed once each "
              f"render is queued; at most {n} open at once for the whole PC (config syra_projects_at_once), about "
              f"{0.8 + 0.3 * n:.1f} GB for SYRA Studio at the busiest")
    if a.json:
        print(json.dumps(rows, ensure_ascii=False, indent=2))


def cmd_wait_fleet(a) -> None:
    """For the root session, in the background, over every course it started."""
    import time
    courses = [Path(x).resolve() for x in a.courses]
    t0 = time.time()
    while True:
        rows = [course_summary(c) for c in courses]
        open_ = [r for r in rows if r["phase"] not in ("done", "failed")]
        if not open_:
            print("[wait-fleet] every course is done or failed")
            cmd_fleet(argparse.Namespace(courses=a.courses, json=False))
            sys.exit(0)
        now = _dt.datetime.now()
        quiet = []
        for r in open_:
            # before the lessons, a course moves at the user's pace: never "stuck"
            if r["phase"] in ("lessons", "checking") and r["last"]:
                last = _dt.datetime.fromisoformat(r["last"])
                if (now - last).total_seconds() > a.stall_min * 60:
                    quiet.append(f"{r['title']} ({r['phase']}, nothing since {last:%H:%M})")
        if quiet:
            print("[wait-fleet] quiet too long: " + "; ".join(quiet))
            cmd_fleet(argparse.Namespace(courses=a.courses, json=False))
            sys.exit(2)
        if time.time() - t0 > a.max_hours * 3600:
            print(f"[wait-fleet] still open after {a.max_hours} h: {', '.join(r['title'] for r in open_)}")
            sys.exit(3)
        time.sleep(60)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    i = sub.add_parser("init")
    i.add_argument("course")
    i.add_argument("--title", default="")
    i.add_argument("--category", default="")
    i.add_argument("--subcategory", default="")
    i.add_argument("--language", default="")
    s = sub.add_parser("show")
    s.add_argument("course")
    p = sub.add_parser("prepare-all")
    p.add_argument("course")
    p.add_argument("--lesson", type=int, nargs="*", help="only these lesson numbers")
    p.add_argument("--retranscript", action="store_true")
    st = sub.add_parser("status")
    st.add_argument("course")
    st.add_argument("--json", action="store_true", help="also write _course/status.json")
    m = sub.add_parser("mark")
    m.add_argument("course")
    m.add_argument("n", type=int)
    m.add_argument("--step", required=True)
    m.add_argument("--note", default=None)
    m.add_argument("--project-id", default="")
    m.add_argument("--project-dir", default="")
    m.add_argument("--render", default="")
    m.add_argument("--session", default="")
    pa = sub.add_parser("palette")
    pa.add_argument("course")
    f = sub.add_parser("fields")
    f.add_argument("course")
    f.add_argument("n", type=int)
    idp = sub.add_parser("idea")
    idp.add_argument("course")
    idp.add_argument("n", type=int)
    idp.add_argument("text", nargs="+")
    w = sub.add_parser("wait")
    w.add_argument("course")
    w.add_argument("--stall-min", type=float, default=45)
    w.add_argument("--max-hours", type=float, default=24)
    ph = sub.add_parser("phase")
    ph.add_argument("course")
    ph.add_argument("--set", default="")
    ph.add_argument("--note", default=None)
    ph.add_argument("--waiting", default=None, help='what the user must do now; "" when nothing')
    ph.add_argument("--session", default="")
    lk = sub.add_parser("look")
    lk.add_argument("course")
    lk.add_argument("--set", nargs="+", default=None, help="the picked style ids, best first")
    lk.add_argument("--note", default=None)
    sl = sub.add_parser("slot")
    sl.add_argument("action", choices=["take", "free", "list"])
    sl.add_argument("what", nargs="?", default="")
    sl.add_argument("--owner", default="")
    sl.add_argument("--part", default="", help="what of the course holds it: L03, sample, frame (the syra places)")
    sl.add_argument("--max-wait", type=float, default=0)
    sl.add_argument("--stale-min", type=float, default=240)
    sl.add_argument("--force", action="store_true")
    wr = sub.add_parser("wait-raw")
    wr.add_argument("course")
    wr.add_argument("n", type=int)
    wr.add_argument("--max-wait", type=float, default=540)
    fl = sub.add_parser("fleet")
    fl.add_argument("courses", nargs="+")
    fl.add_argument("--json", action="store_true")
    wf = sub.add_parser("wait-fleet")
    wf.add_argument("courses", nargs="+")
    wf.add_argument("--stall-min", type=float, default=90)
    wf.add_argument("--max-hours", type=float, default=30)
    sh = sub.add_parser("sheet")
    sh.add_argument("course")
    r = sub.add_parser("report")
    r.add_argument("course")
    a = ap.parse_args()
    {"init": cmd_init, "show": cmd_show, "prepare-all": cmd_prepare_all, "status": cmd_status, "mark": cmd_mark,
     "fields": cmd_fields, "palette": cmd_palette, "idea": cmd_idea, "wait": cmd_wait, "sheet": cmd_sheet,
     "report": cmd_report, "phase": cmd_phase, "look": cmd_look, "slot": cmd_slot, "wait-raw": cmd_wait_raw,
     "fleet": cmd_fleet, "wait-fleet": cmd_wait_fleet}[a.cmd](a)


if __name__ == "__main__":
    main()
