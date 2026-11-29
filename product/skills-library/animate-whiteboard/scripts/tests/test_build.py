"""The builder's contract with the marker: python -m unittest scripts.tests.test_build (from the skill folder)."""
from __future__ import annotations

import contextlib
import io
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from build_composition import build, expand_sketches  # noqa: E402
from common import SKILL_DIR  # noqa: E402
from sketch import check  # noqa: E402

SKETCH = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">
  <g data-part="a" stroke="var(--accent-0, #e4572e)"><path d="M0 0 L10 10"/></g>
  <g data-part="b"><path d="M20 20 L30 30"/></g>
</svg>"""
WORDS = [{"i": i, "text": f"w{i}", "start": float(i), "end": i + 0.5, "prob": 1.0, "script": "en", "lang": "en"} for i in range(20)]


class Work:
    """A throwaway work dir with a voice, a transcript and one board."""

    def __init__(self, card: str, board: dict | None = None, canvas: dict | None = None, duration: float = 10.0):
        self.tmp = tempfile.TemporaryDirectory()
        self.wd = Path(self.tmp.name)
        (self.wd / "cards").mkdir()
        (self.wd / "sketches").mkdir()
        (self.wd / "public").mkdir()
        (self.wd / "public" / "voice.m4a").write_bytes(b"")
        (self.wd / "sketches" / "two.svg").write_text(SKETCH, encoding="utf-8")
        (self.wd / "metadata.json").write_text(json.dumps({"duration": duration, "path": "voice.mp3"}), encoding="utf-8")
        (self.wd / "transcript.json").write_text(json.dumps(WORDS), encoding="utf-8")
        sb = {"version": 1, "cards": [{"id": "c01", "start": 0, "end": duration}]}
        if board:
            sb["board"] = board
        if canvas:
            sb["canvas"] = canvas
        (self.wd / "storyboard.json").write_text(json.dumps(sb), encoding="utf-8")
        (self.wd / "cards" / "c01.html").write_text(card, encoding="utf-8")

    def build(self) -> tuple[int, str]:
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            rc = build(self.wd, SKILL_DIR / "design", False)
        return rc, out.getvalue()

    def events(self) -> list[dict]:
        page = (self.wd / "public" / "index.html").read_text(encoding="utf-8")
        return json.loads(re.search(r"events: (\[.*?\]) \}\)\.then", page, re.S).group(1))

    def report(self) -> dict:
        return json.loads((self.wd / "build_report.json").read_text(encoding="utf-8"))


class Sketches(unittest.TestCase):
    def test_parts_take_their_cues_and_the_rest_follow(self):
        w = Work('<svg class="board"><g id="c01-x" data-sketch="two" data-at="100 200 400" data-anim="pen-draw" data-cues=\'{"a": 3}\'></g></svg>')
        rc, out = w.build()
        self.assertEqual(rc, 0, out)
        ev = {e["id"]: e for e in w.events()}
        self.assertEqual(ev["c01-x-a"]["t"], 3.0)
        self.assertIsNone(ev["c01-x-b"]["t"])

    def test_group_cue_times_the_first_part(self):
        w = Work('<svg class="board"><g id="c01-x" data-sketch="two" data-anim="pen-draw" data-anim-word="5"></g></svg>')
        rc, out = w.build()
        self.assertEqual(rc, 0, out)
        ev = {e["id"]: e for e in w.events()}
        self.assertEqual(ev["c01-x-a"]["t"], 5.0)
        self.assertIsNone(ev["c01-x-b"]["t"])

    def test_placement(self):
        errors: list[str] = []
        used: list[dict] = []
        w = Work("x")
        out = expand_sketches('<g id="c01-x" data-sketch="two" data-at="100 200 400" data-anim="pen-draw"></g>', w.wd, "c01", used, errors.append)
        self.assertEqual(errors, [])
        self.assertIn('translate(100.0 200.0) scale(2.00000)', out)
        self.assertEqual(used, [{"name": "two", "card": "c01", "source": "fresh"}])

    def test_the_line_style_on_the_svg_reaches_the_board_and_the_board_can_override_it(self):
        w = Work("x")
        (w.wd / "sketches" / "blue.svg").write_text(
            '<svg viewBox="0 0 10 10" stroke="var(--accent-2)" stroke-width="9"><path d="M0 0 L9 9"/></svg>', encoding="utf-8")
        out = expand_sketches('<g id="c01-b" data-sketch="blue" data-anim="pen-draw"></g>', w.wd, "c01", [], lambda m: self.fail(m))
        self.assertIn('stroke="var(--accent-2)"', out)
        out = expand_sketches('<g id="c01-b" data-sketch="blue" data-anim="pen-draw" stroke="var(--text)"></g>', w.wd, "c01", [], lambda m: self.fail(m))
        self.assertIn('stroke="var(--text)"', out)
        self.assertNotIn("--accent-2", out)
        self.assertIn('stroke-width="9"', out)

    def test_a_duration_and_a_lead_on_the_group_reach_its_parts(self):
        w = Work('<svg class="board"><g id="c01-x" data-sketch="two" data-anim="pen-draw" data-anim-duration="2" data-anim-word="5" data-anim-lead="0.5"></g></svg>')
        rc, out = w.build()
        self.assertEqual(rc, 0, out)
        ev = {e["id"]: e for e in w.events()}
        self.assertEqual(ev["c01-x-a"]["t"], 4.5)
        self.assertEqual(ev["c01-x-b"]["groupDur"], 2.0)
        self.assertEqual(ev["c01-x-b"]["group"], "c01-x")

    def test_unknown_drawing_and_unknown_part_are_errors(self):
        rc, out = Work('<svg class="board"><g id="c01-x" data-sketch="nope" data-anim="pen-draw"></g></svg>').build()
        self.assertEqual(rc, 1)
        self.assertIn("no drawing 'nope'", out)
        rc, out = Work('<svg class="board"><g id="c01-x" data-sketch="two" data-anim="pen-draw" data-cues=\'{"zzz": 1}\'></g></svg>').build()
        self.assertEqual(rc, 1)
        self.assertIn("part 'zzz'", out)

    def test_fresh_drawings_shadow_the_library(self):
        w = Work('<svg class="board"><g id="c01-x" data-sketch="plant" data-anim="pen-draw"></g></svg>')
        (w.wd / "sketches" / "plant.svg").write_text(SKETCH, encoding="utf-8")
        rc, out = w.build()
        self.assertEqual(rc, 0, out)
        self.assertEqual(w.report()["drawings"]["fresh_files"], 1)

    def test_a_video_leaning_on_the_library_is_flagged(self):
        rc, out = Work('<svg class="board"><g id="c01-x" data-sketch="plant" data-anim="pen-draw"></g></svg>').build()
        self.assertEqual(rc, 0, out)
        self.assertIn("draws fresh by default", out)

    def test_check(self):
        with tempfile.TemporaryDirectory() as d:
            good, bad = Path(d, "g.svg"), Path(d, "b.svg")
            good.write_text(SKETCH, encoding="utf-8")
            bad.write_text('<svg><text>hi</text><script>x</script></svg>', encoding="utf-8")
            self.assertEqual(check(good), [])
            self.assertGreaterEqual(len(check(bad)), 3)


class Board(unittest.TestCase):
    def test_canvas_defaults_vertical_and_can_change_per_video(self):
        w = Work('<svg class="board"><path id="c01-l" data-anim="pen-draw" data-anim-at="0" d="M0 0 L9 9"/></svg>')
        self.assertEqual(w.build()[0], 0)
        self.assertEqual((w.report()["width"], w.report()["height"]), (1080, 1920))
        self.assertEqual(w.report()["safe_area"]["bottom"], 480)
        w = Work('<svg class="board"><path id="c01-l" data-anim="pen-draw" data-anim-at="0" d="M0 0 L9 9"/></svg>', canvas={"format": "16:9"})
        self.assertEqual(w.build()[0], 0)
        self.assertEqual((w.report()["width"], w.report()["height"]), (1920, 1080))
        self.assertIn('viewBox="0 0 1920 1080"', (w.wd / "public" / "index.html").read_text(encoding="utf-8"))

    def test_length_is_the_voice_plus_the_tail(self):
        w = Work('<svg class="board"><path id="c01-l" data-anim="pen-draw" data-anim-at="0" d="M0 0 L9 9"/></svg>', board={"tail": 1.0})
        self.assertEqual(w.build()[0], 0)
        self.assertEqual(w.report()["duration"], 11.0)

    def test_a_pen_cue_lands_on_the_word_and_other_kinds_lead_it(self):
        w = Work('<p id="c01-a" data-anim="pen-write" data-anim-word="4">hi</p><p id="c01-b" data-anim="fade-in" data-anim-word="4">yo</p>')
        rc, out = w.build()
        self.assertEqual(rc, 0, out)
        self.assertEqual(w.events()[0]["t"], 4.0)
        self.assertIn("{opacity:0},{opacity:1,duration:", (w.wd / "public" / "index.html").read_text(encoding="utf-8"))
        self.assertIn(",3.8667);", (w.wd / "public" / "index.html").read_text(encoding="utf-8"))

    def test_arabic_safety_still_holds(self):
        rc, out = Work('<p class="ar" id="c01-a" data-anim="typewriter"><span class="char">ب</span></p>').build()
        self.assertEqual(rc, 1)
        self.assertIn("BREAKS Arabic joining", out)
        rc, out = Work('<p class="ar" id="c01-a" data-anim="pen-write" data-anim-word="1">كتابة</p>').build()
        self.assertEqual(rc, 0, out)

    def test_svg_text_cannot_be_drawn(self):
        rc, out = Work('<svg class="board"><g id="c01-g" data-anim="pen-draw"><text>hi</text></g></svg>').build()
        self.assertEqual(rc, 1)
        self.assertIn("no strokes", out)

    def test_the_timeline_is_registered_where_the_hyperframes_lint_can_see_it(self):
        w = Work('<svg class="board"><path id="c01-l" data-anim="pen-draw" d="M0 0 L9 9"/></svg>')
        self.assertEqual(w.build()[0], 0)
        page = (w.wd / "public" / "index.html").read_text(encoding="utf-8")
        inline = page[page.index("gsap.timeline"):]
        self.assertIn('window.__timelines["whiteboard"] = tl;', inline)

    def test_an_id_selector_is_not_a_colour(self):
        _, out = Work('<style>#c02-a { top: 10px; }</style><svg class="board"><path id="c01-l" data-anim="pen-draw" d="M0 0 L9 9"/></svg>').build()
        self.assertNotIn("is not in the design system", out)

    def test_off_palette_is_flagged_but_a_sketch_fallback_is_not(self):
        _, out = Work('<svg class="board"><path id="c01-l" data-anim="pen-draw" stroke="#123456" d="M0 0 L9 9"/></svg>').build()
        self.assertIn("#123456", out)
        _, out = Work('<svg class="board"><path id="c01-l" data-anim="pen-draw" stroke="var(--accent-0, #123456)" d="M0 0 L9 9"/></svg>').build()
        self.assertNotIn("#123456", out)


if __name__ == "__main__":
    unittest.main()
