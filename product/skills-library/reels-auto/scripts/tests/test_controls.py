"""Tests for controls.py: stable ids, clickable text and editable controls on card fragments.

The same file lives in the reels-auto and animate skills. Run from the scripts folder:
  python -m unittest tests.test_controls
"""
from __future__ import annotations

import json
import re
import sys
import unittest
from html import unescape
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))

from controls import apply_controls, variables_attr  # noqa: E402

SCOPE = '.card-host[data-card-id="c1"]'
PALETTE = {"--text": "#F4F4F2", "--silver": "#C9CCD1", "--muted": "#8D9096"}


def run(markup: str, at: str | None = None, used: set | None = None):
    errors, warnings = [], []
    out = apply_controls(markup, "c1", SCOPE, PALETTE, used if used is not None else set(),
                         errors.append, warnings.append, at=at)
    return out, errors


class StableIds(unittest.TestCase):
    def test_text_and_media_get_ids_and_are_clickable(self):
        out, errs = run('<div class="a">Hello</div><img src="x.png"><svg><path d="M0 0"/></svg>')
        self.assertEqual(errs, [])
        self.assertIn('<div class="a" id="c1-t1" data-editable>Hello</div>', out["markup"])
        self.assertIn('<img src="x.png" id="c1-img1" data-editable>', out["markup"])
        self.assertIn('<svg id="c1-svg1" data-editable>', out["markup"])
        self.assertEqual(out["selectable"], ["c1-t1", "c1-img1", "c1-svg1"])

    def test_existing_ids_kept_and_word_spans_skipped(self):
        out, _ = run('<div id="c1-q" data-anim="words"><span class="w">a</span> <span class="w">b</span></div>')
        self.assertNotIn('class="w" id=', out["markup"])
        self.assertEqual(out["markup"].count("data-editable"), 0)  # the container has no text of its own

    def test_new_ids_never_collide(self):
        used = {"c1-t1"}
        out, _ = run("<p>one</p><p>two</p>", used=used)
        self.assertIn('id="c1-t2"', out["markup"])
        self.assertIn('id="c1-t3"', out["markup"])
        self.assertTrue({"c1-t2", "c1-t3"} <= used)

    def test_markup_without_editable_parts_is_unchanged(self):
        src = '<div class="bg"><div class="bar"></div></div>'
        out, _ = run(src)
        self.assertEqual(out["markup"], src)


class TextControl(unittest.TestCase):
    def test_declares_string_variable_and_binds_text(self):
        out, errs = run('<h1 id="c1-title" data-control="text" data-control-label="Title">مصر</h1>')
        self.assertEqual(errs, [])
        self.assertIn('data-var-text="c1-title-text"', out["markup"])
        v = out["variables"][0]
        self.assertEqual((v["id"], v["type"], v["default"]), ("c1-title-text", "string", "مصر"))
        self.assertGreaterEqual(v["maxLength"], len("مصر") + 8)

    def test_refused_where_gsap_rewrites_or_children_exist(self):
        _, e1 = run('<div id="c1-a" data-anim="count-up" data-anim-to-value="9" data-control="text">0</div>')
        _, e2 = run('<div id="c1-b" data-control="text">a <b>b</b></div>')
        self.assertTrue(e1 and "count-up" in e1[0])
        self.assertTrue(e2 and "child elements" in e2[0])

    def test_max_build_writes_longest_text_into_markup(self):
        out, _ = run('<h1 id="c1-t" data-control="text" data-control-maxlength="10">ab</h1>', at="max")
        text = re.search(r">([^<]*)</h1>", out["markup"]).group(1)
        self.assertEqual(len(text), 10)
        self.assertEqual(out["variables"][0]["default"], text)


class ColorControl(unittest.TestCase):
    def test_enum_of_palette_and_css_rule(self):
        out, errs = run('<p id="c1-k" data-control="color" data-control-color="silver">x</p>')
        self.assertEqual(errs, [])
        v = out["variables"][0]
        self.assertEqual(v["type"], "enum")
        self.assertEqual(v["default"], "#C9CCD1")
        self.assertEqual([o["label"] for o in v["options"]], ["text", "silver", "muted"])
        self.assertIn(f"{SCOPE} #c1-k{{color:var(--c1-k-color,var(--silver))!important}}", out["css"])

    def test_other_property(self):
        out, _ = run('<i id="c1-bar" data-control="color" data-control-color="--muted" data-control-prop="background-color"></i>')
        self.assertIn("background-color:var(--c1-bar-color,var(--muted))", out["css"])

    def test_refuses_unknown_token_and_animated_property(self):
        _, e1 = run('<p id="c1-k" data-control="color" data-control-color="--pink">x</p>')
        _, e2 = run("""<p id="c1-k" data-anim="morph-to" data-anim-props='{"color":"red"}'
                       data-control="color" data-control-color="--text">x</p>""")
        self.assertTrue(e1 and "palette token" in e1[0])
        self.assertTrue(e2 and "tweens color" in e2[0])


class SizeControl(unittest.TestCase):
    def test_number_variable_and_clamped_css(self):
        out, errs = run('<div id="c1-w" data-control="size" data-control-size="0.9 1.1"><p id="c1-p" data-anim="fade-in">x</p></div>')
        self.assertEqual(errs, [])
        v = [x for x in out["variables"] if x["id"] == "c1-w-size"][0]
        self.assertEqual((v["type"], v["default"], v["min"], v["max"]), ("number", 1, 0.9, 1.1))
        self.assertIn(f"{SCOPE} #c1-w{{scale:clamp(0.9,var(--c1-w-size,1),1.1)}}", out["css"])

    def test_refused_on_elements_gsap_animates(self):
        _, e1 = run('<p id="c1-p" data-anim="slide-in" data-control="size">x</p>')
        _, e2 = run('<div id="c1-g" data-anim="morph-to" data-anim-targets=".dot"><i class="dot" id="c1-d" data-control="size"></i></div>')
        self.assertTrue(e1 and "GSAP resets" in e1[0])
        self.assertTrue(e2 and "data-anim-targets" in e2[0])

    def test_range_limits(self):
        _, errs = run('<div id="c1-w" data-control="size" data-control-size="0.3 3">x</div>')
        self.assertTrue(errs and "0.5 ≤ min < 1 < max ≤ 2" in errs[0])

    def test_extreme_builds_put_the_limit_in_the_css_fallback(self):
        src = '<div id="c1-w" data-control="size">x</div>'
        self.assertIn("var(--c1-w-size,1.25)", run(src, at="max")[0]["css"])
        self.assertIn("var(--c1-w-size,0.8)", run(src, at="min")[0]["css"])


class Declaration(unittest.TestCase):
    def test_unknown_control(self):
        _, errs = run('<p id="c1-k" data-control="glow">x</p>')
        self.assertTrue(errs and "unknown control" in errs[0])

    def test_variables_attr_round_trips_quotes_and_arabic(self):
        attr = variables_attr([{"id": "a", "type": "string", "label": "it's", "default": "مصر & co"}])
        raw = re.match(r" data-composition-variables='(.*)'$", attr).group(1)
        self.assertNotIn("'", raw)
        self.assertEqual(json.loads(unescape(raw))[0]["default"], "مصر & co")
        self.assertEqual(variables_attr([]), "")


if __name__ == "__main__":
    unittest.main()
