#!/usr/bin/env python3
"""Unit tests for the clip planner. No FFmpeg, no Flow: python -I tests/test_plan_clips.py"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from plan_clips import gen_length, parse_pauses, plan  # noqa: E402

# A 56 s recording with clear sentence pauses
PAUSES_56 = [(6.9, 0.35), (13.7, 0.6), (21.0, 0.3), (28.5, 0.7), (35.2, 0.3), (42.1, 0.6), (49.0, 0.35)]


class GenLength(unittest.TestCase):
    def test_rounds_up_to_the_next_whole_second_within_range(self):
        self.assertEqual(gen_length(13.62, 3, 15, None, 0), 14)
        self.assertEqual(gen_length(15.0, 3, 15, None, 0), 15)
        self.assertEqual(gen_length(1.2, 3, 15, None, 0), 3)

    def test_refuses_a_segment_longer_than_the_model_takes(self):
        self.assertIsNone(gen_length(15.2, 3, 15, None, 0))
        self.assertIsNone(gen_length(14.8, 3, 15, None, 0.5))

    def test_fixed_choices_pick_the_smallest_that_fits(self):
        self.assertEqual(gen_length(6.5, 0, 0, [4, 6, 8, 10], 0), 8)
        self.assertIsNone(gen_length(10.4, 0, 0, [4, 6, 8, 10], 0))


class Plan(unittest.TestCase):
    def test_56_seconds_with_omni_1_2_limits_recommends_four_clips_in_pauses(self):
        r = plan(56.0, PAUSES_56, 3, 15, rate=3)
        rec = r["recommended"]
        self.assertEqual(r["minimum_clips_by_length"], 4)
        self.assertEqual(rec["clips"], 4)
        self.assertTrue(rec["cuts_verified_in_pauses"])
        self.assertEqual(rec["cuts_at"], [13.7, 28.5, 42.1])       # the three long pauses, not the short ones
        self.assertTrue(all(3 <= g <= 15 for g in rec["generate_seconds"]))
        self.assertAlmostEqual(sum(rec["audio_segments"]), 56.0, places=2)
        self.assertEqual(rec["estimated_credits"], rec["total_generated_seconds"] * 3)
        self.assertGreaterEqual(len(r["alternatives"]), 2)           # alternatives are compared, not just one answer

    def test_it_is_not_six_ten_second_clips(self):
        rec = plan(56.0, PAUSES_56, 3, 15)["recommended"]
        self.assertNotEqual(rec["generate_seconds"], [10, 10, 10, 10, 10, 10])
        self.assertLess(rec["clips"], 6)

    def test_a_long_sentence_forces_one_more_clip(self):
        # No pause between 28.5 and 49.0: that stretch is 20.5 s and cannot be one 15 s clip
        pauses = [(6.9, 0.35), (13.7, 0.6), (21.0, 0.3), (28.5, 0.7), (49.0, 0.35)]
        r = plan(56.0, pauses, 3, 15)
        self.assertTrue(all(not a["cuts_verified_in_pauses"] for a in r["alternatives"]))
        self.assertIsNone(r["recommended"])
        self.assertTrue(any("NOT checked against speech" in n for n in r["notes"]))

    def test_without_pauses_nothing_is_recommended(self):
        r = plan(56.0, [], 3, 15)
        self.assertIsNone(r["recommended"])
        self.assertTrue(r["alternatives"])
        self.assertFalse(r["alternatives"][0]["cuts_verified_in_pauses"])

    def test_fixed_eight_second_model(self):
        r = plan(56.0, PAUSES_56, 0, 0, allowed=[8])
        rec = r["recommended"]
        self.assertEqual(r["minimum_clips_by_length"], 7)
        self.assertTrue(all(g == 8 for g in rec["generate_seconds"]))
        self.assertTrue(all(s <= 8 for s in rec["audio_segments"]))

    def test_short_recording_is_one_clip(self):
        rec = plan(9.4, [(4.0, 0.5)], 3, 15)["recommended"]
        self.assertEqual(rec["clips"], 1)
        self.assertEqual(rec["generate_seconds"], [10])

    def test_cuts_never_land_at_the_very_start_or_end(self):
        rec = plan(29.5, [(0.3, 1.0), (14.9, 0.5), (29.3, 1.0)], 3, 15)["recommended"]
        self.assertEqual(rec["cuts_at"], [14.9])

    def test_parse_pauses(self):
        self.assertEqual(parse_pauses("9.8:0.6, 19.5"), [(9.8, 0.6), (19.5, 0.4)])


if __name__ == "__main__":
    unittest.main(verbosity=1)
