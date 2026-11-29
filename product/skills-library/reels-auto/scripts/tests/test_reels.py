"""reels: timeline, re-timing, prompt lint, builder rules, sound, memory.

Run from the scripts folder:  python -m unittest discover tests
Synthetic data only (ffmpeg is needed for the audio tests; they skip without it).
"""
from __future__ import annotations

import contextlib
import io
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))

import brief  # noqa: E402
import build_reel  # noqa: E402
import memory  # noqa: E402
import reellib  # noqa: E402

FFMPEG = shutil.which("ffmpeg") is not None
SR = 48000
WORDS = [("You", 0.10, 0.30), ("open", 0.32, 0.60), ("a", 0.62, 0.70), ("course.", 0.72, 1.20),
         ("Then", 2.20, 2.45), ("it", 2.47, 2.60), ("stops.", 2.62, 3.10),
         ("What", 4.00, 4.20), ("now?", 4.22, 4.70)]


def make_reel(wd: Path, beats: list, closing=None, audio=True) -> None:
    for sub in ("vo", "cards", "inserts", "sound", "public"):
        (wd / sub).mkdir(parents=True, exist_ok=True)
    words = [{"i": i, "text": t, "start": s, "end": e} for i, (t, s, e) in enumerate(WORDS)]
    (wd / "transcript.json").write_text(json.dumps(words), encoding="utf-8")
    reel = {"title": "t", "brand": "syra", "light": 0.3, "accent": None, "show_brand": False,
            "timing": {"lead_in": 0.2, "tail": 0, "pauses": []}, "beats": beats,
            "closing": closing if closing is not None else {"lines": ["Still here."], "hold": 2.2},
            "sound": {"bed": {"root": "D", "scale": "aeolian", "tension": 0.3, "brightness": 0.3, "motion": 0.2},
                      "events": [{"word": 4, "sfx": "click"}], "silence": []}}
    (wd / "reel.json").write_text(json.dumps(reel), encoding="utf-8")
    if audio and FFMPEG:
        import numpy as np
        t = np.arange(int(5.2 * SR)) / SR
        x = np.zeros_like(t)
        for _, s, e in WORDS:  # a tone per "word", silence between
            m = (t >= s) & (t < e)
            x[m] = 0.3 * np.sin(2 * np.pi * 220 * t[m])
        pcm = (np.stack([x, x], axis=1) * 32767).astype("<i2").tobytes()
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "s16le", "-ar", str(SR), "-ac", "2", "-i", "-",
                        str(wd / "vo" / "original.wav")], input=pcm, check=True)


def quiet(fn, *a):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        try:
            rc = fn(*a)
        except SystemExit as e:
            rc = e.code
    return rc, out.getvalue()


MG = {"id": "b02", "from_word": 4, "medium": "mg", "treatment": "the stopped course becomes a frozen grid of tiles"}
AI = {"id": "b01", "from_word": 0, "medium": "ai", "captions": True,
      "shot": {"id": "s01", "mode": "t2v", "length": 4, "purpose": "meet her",
               "video_prompt": "Vertical 9:16, in a single continuous shot. A woman in a grey sweater opens a laptop at a desk at dusk, "
                               "the screen a soft blur on her face. Slow push in, cool window light, shallow depth of field. "
                               "She stays silent. Sound: quiet room ambience only."}}
CARD = '<style>.t{position:absolute;left:120px;top:800px;font-family:var(--font-display);font-size:90px;color:var(--text)}</style>' \
       '<div class="t" id="b02-t" data-anim="fade-in" data-anim-word="5">It stops.</div>'


class Base(unittest.TestCase):
    def setUp(self):
        self.wd = Path(tempfile.mkdtemp()) / "reel-test"
        self.wd.mkdir()
        memory.HISTORY = self.wd.parent / "history.jsonl"
        build_reel.load_history.__globals__["HISTORY"] = memory.HISTORY

    def tearDown(self):
        shutil.rmtree(self.wd.parent, ignore_errors=True)


class TimelineTests(Base):
    def test_beats_are_contiguous_and_closing_follows_the_voice(self):
        make_reel(self.wd, [AI, MG], audio=False)
        tl = reellib.timeline(self.wd)
        self.assertEqual(tl["errors"], [])
        b1, b2 = tl["beats"]
        self.assertEqual(b1["start"], 0.0)
        self.assertEqual(b1["end"], b2["start"])
        self.assertAlmostEqual(b2["start"], 2.20 - reellib.LEAD, places=3)
        self.assertAlmostEqual(tl["closing"]["start"], 4.70 + 0.4, places=3)
        self.assertGreater(tl["duration"], tl["closing"]["start"] + 2.2)

    def test_bad_word_index_is_reported(self):
        make_reel(self.wd, [AI, dict(MG, from_word=99)], audio=False)
        self.assertTrue(any("99" in e for e in reellib.timeline(self.wd)["errors"]))


@unittest.skipUnless(FFMPEG, "ffmpeg needed")
class RetimeTests(Base):
    def test_pauses_move_words_and_the_audio(self):
        import retime
        make_reel(self.wd, [AI, MG])
        reel = json.loads((self.wd / "reel.json").read_text())
        reel["timing"]["pauses"] = [{"after_word": 3, "sec": 0.5}, {"after_word": 6, "sec": -0.4}]
        (self.wd / "reel.json").write_text(json.dumps(reel))
        sys.argv = ["retime.py", str(self.wd)]
        quiet(retime.main)
        new = json.loads((self.wd / "transcript.retimed.json").read_text())
        base = 0.2 - (0.10 - 0.05)  # lead_in minus the trimmed head
        self.assertAlmostEqual(new[0]["start"], 0.10 + base, places=2)
        self.assertAlmostEqual(new[4]["start"], 2.20 + base + 0.5, places=2)
        self.assertAlmostEqual(new[7]["start"], 4.00 + base + 0.5 - 0.4, places=2)
        from common import probe
        self.assertAlmostEqual(probe(self.wd / "vo" / "retimed.wav")["duration"], 5.2 + base + 0.1, delta=0.05)


class LintTests(unittest.TestCase):
    def test_good_prompt_is_clean(self):
        self.assertEqual(brief.lint(AI["shot"]["video_prompt"], "video"), [])

    def test_problems_are_named(self):
        p = 'A man says "hello" at 35mm f/1.8 with no music'
        msgs = " | ".join(brief.lint(p, "video"))
        for k in ("quoted", "lens", "negative", "single continuous shot", "9:16", "lips"):
            self.assertIn(k, msgs)


class BuildTests(Base):
    def build(self, beats, frags, closing=None, draft=True):
        make_reel(self.wd, beats, closing, audio=FFMPEG)
        if not FFMPEG:
            (self.wd / "vo" / "original.wav").write_bytes(b"0")
        for k, v in frags.items():
            (self.wd / "cards" / f"{k}.html").write_text(v, encoding="utf-8")
        return quiet(build_reel.build, self.wd, draft, False)

    def test_draft_builds_with_placeholder_captions_and_closing(self):
        rc, out = self.build([AI, MG], {"b02": CARD})
        self.assertEqual(rc, 0, out)
        page = (self.wd / "public" / "index.html").read_text(encoding="utf-8")
        self.assertIn('id="b01-slate"', page)
        self.assertIn('class="clip cap-host"', page)
        self.assertIn('id="closing-card-img"', page)       # the brand logo is the finale
        self.assertNotIn('id="closing-l1"', page)          # no closing lines
        self.assertNotIn("Still here.", page)
        self.assertIn("closing.lines are ignored", out)
        rep = json.loads((self.wd / "build_report.json").read_text())
        self.assertEqual(rep["placeholders"], 1)

    def test_final_build_needs_the_clip(self):
        rc, out = self.build([AI, MG], {"b02": CARD}, draft=False)
        self.assertEqual(rc, 1)
        self.assertIn("no clip public/inserts/s01.mp4", out)

    def test_rules(self):
        bad_len = json.loads(json.dumps(AI))
        bad_len["shot"]["length"] = 5
        rc, out = self.build([bad_len, dict(MG, treatment="")], {"b02": CARD}, closing={"lines": []})
        self.assertEqual(rc, 1)
        for k in ("the generator makes", "treatment"):
            self.assertIn(k, out)

    def test_brand_is_blocked_when_hidden(self):
        rc, out = self.build([AI, MG], {"b02": CARD.replace("It stops.", "SYRA answers.")})
        self.assertEqual(rc, 1)
        self.assertIn("must not show the brand", out)

    def test_from_props_compiles_to_a_held_start_state(self):
        card = CARD.replace('data-anim="fade-in"', 'data-anim="morph-to" data-anim-from-props=\'{"scale":1.4}\' '
                                                   'data-anim-props=\'{"scale":1}\'')
        rc, out = self.build([AI, MG], {"b02": card})
        self.assertEqual(rc, 0, out)
        page = (self.wd / "public" / "index.html").read_text(encoding="utf-8")
        self.assertIn('tl.set("#b02-t",{"scale": 1.4}', page)

    def test_repeat_of_an_earlier_reel_warns(self):
        memory.append_history("older-reel", [{"beat": "b9", "treatment": MG["treatment"], "shape": []}])
        rc, out = self.build([AI, MG], {"b02": CARD})
        self.assertEqual(rc, 0, out)
        self.assertIn("older-reel", out)


class CaptionTests(unittest.TestCase):
    def test_groups_break_at_sentence_ends_and_length(self):
        ws = [{"text": t, "start": s, "end": e} for t, s, e in WORDS]
        g = build_reel.caption_groups(ws, {"max_chars_per_line": 22, "max_lines": 2}, 6.0)
        self.assertEqual([" ".join(w["text"] for w in x["words"]) for x in g],
                         ["You open a course.", "Then it stops.", "What now?"])


@unittest.skipUnless(FFMPEG, "ffmpeg needed")
class SoundTests(Base):
    def test_mix_is_written_at_the_target_loudness(self):
        import sound
        make_reel(self.wd, [AI, MG])
        sys.argv = ["sound.py", str(self.wd)]
        rc, out = quiet(sound.main)
        mix = self.wd / "public" / "audio" / "mix.wav"
        self.assertTrue(mix.exists(), out)
        r = subprocess.run(["ffmpeg", "-v", "info", "-i", str(mix), "-af", "ebur128", "-f", "null", "-"],
                           capture_output=True, text=True).stderr
        lufs = float(r.rsplit("I:", 1)[1].split("LUFS")[0])
        self.assertAlmostEqual(lufs, -14, delta=1.5)


class MemoryTests(unittest.TestCase):
    def test_similarity(self):
        a = "the stopped course becomes a frozen grid of tiles"
        self.assertGreaterEqual(memory.text_similarity(a, "a stopped course turns into a frozen tile grid"), 0.5)
        self.assertLess(memory.text_similarity(a, "a hand writes a question on glass"), 0.2)


if __name__ == "__main__":
    unittest.main()
