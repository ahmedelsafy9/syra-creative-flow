"""Autopilot against a stand-in flow-mcp (tests/mock_flow.py): what is sent to Flow, what comes back,
and that nothing is ever generated or paid for twice. Needs ffmpeg; no Google account, no credits.

Run from the scripts folder:  python -m unittest tests.test_autopilot
"""
from __future__ import annotations

import contextlib
import io
import json
import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "tests"))

FFMPEG = shutil.which("ffmpeg") is not None

CAST = [{"id": "learner", "description": "a photoreal woman in her late twenties with dark wavy hair and a charcoal sweater",
         "image_prompt": "Vertical 9:16 portrait of the woman at a desk"}]
VP = ("Vertical 9:16, in a single continuous shot. The woman at her desk taps the trackpad and leans in. Slow push in, "
      "cool light, shallow depth of field. She stays silent. Sound: quiet room ambience only.")


def shot(sid, mode, length):
    s = {"id": sid, "mode": mode, "length": length, "cast": ["learner"], "purpose": "p", "video_prompt": VP}
    if mode == "i2v":
        s["image_prompt"] = "Vertical 9:16 close view of the woman at her desk, cool light."
    return s


@unittest.skipUnless(FFMPEG, "ffmpeg needed")
class AutopilotTests(unittest.TestCase):
    def setUp(self):
        from mock_flow import MockFlow
        from test_reels import make_reel
        self.tmp = Path(tempfile.mkdtemp())
        self.flow = MockFlow(self.tmp / "flowhome", self.tmp / "flow-out", credits=50, credits_per_video=10)
        os.environ["FLOW_MCP_HOME"] = str(self.tmp / "flowhome")
        os.environ["FLOW_MCP_PORT"] = str(self.flow.port)
        self.wd = self.tmp / "reel-auto-test"
        self.wd.mkdir()
        beats = [{"id": "b01", "from_word": 0, "medium": "ai", "shot": shot("s01", "i2v", 4)},
                 {"id": "b02", "from_word": 4, "medium": "mg", "treatment": "a frozen grid of tiles stops mid-play"},
                 {"id": "b03", "from_word": 7, "medium": "ai", "shot": shot("s02", "t2v", 4)}]
        make_reel(self.wd, beats)
        r = json.loads((self.wd / "reel.json").read_text())
        r["cast"] = CAST
        (self.wd / "reel.json").write_text(json.dumps(r))
        import autopilot
        self.ap = autopilot

    def tearDown(self):
        self.flow.stop()
        for k in ("FLOW_MCP_HOME", "FLOW_MCP_PORT"):
            os.environ.pop(k, None)
        shutil.rmtree(self.tmp, ignore_errors=True)

    def run_cmd(self, fn, *a):
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            try:
                fn(*a)
                code = 0
            except SystemExit as e:
                code = e.code
                if isinstance(e.code, str):  # sys.exit("message") carries its message here
                    out.write(e.code)
        return code, out.getvalue()

    def sent(self, method):
        return [a for m, a in self.flow.calls if m == method]

    def test_full_run_with_checkpoints_and_no_double_spend(self):
        code, out = self.run_cmd(self.ap.cmd_stills, self.wd, "", False)
        self.assertIn("CHECKPOINT 1", out, out)
        self.assertEqual([c["name"] for c in self.sent("character")], ["reel-auto-test-learner"])
        gen = self.sent("generate")
        self.assertEqual(len(gen), 1)
        scenes = gen[0]["scenes"]
        self.assertEqual(len(scenes), 1)  # only the i2v shot needs a still
        self.assertEqual(scenes[0]["type"], "image")
        self.assertEqual(scenes[0]["aspect_ratio"], "9:16")
        self.assertEqual(scenes[0]["reference_images"], ["asset:reel-auto-test-learner"])
        self.assertTrue((self.wd / "inserts" / "stills" / "s01.png").exists())
        page1 = (self.wd / "auto" / "checkpoint-1.html").read_text(encoding="utf-8")
        self.assertIn("the prompt Flow will get", page1)   # the t2v shot shows its prompt
        self.assertIn("taps the trackpad and leans in", page1)

        # spending needs approval that covers the estimate
        code, out = self.run_cmd(self.ap.cmd_clips, self.wd, "", False, 5)
        self.assertIn("only 5 were approved", out)
        self.assertEqual(len(self.sent("generate")), 1)

        code, out = self.run_cmd(self.ap.cmd_clips, self.wd, "", False, 40)
        self.assertIn("CHECKPOINT 2", out, out)
        vid = self.sent("generate")[1]["scenes"]  # every clip in one call: Flow renders them at once
        self.assertEqual([s["duration"] for s in vid], [4, 4])
        self.assertTrue(vid[0]["first_frame"].endswith("s01.png") or vid[0]["first_frame"].startswith("asset:"))
        self.assertNotIn("reference_images", vid[0])  # frames and references never together
        self.assertEqual(vid[1]["reference_images"], ["asset:reel-auto-test-learner"])
        self.assertTrue(all(s["max_credits"] == 15 and s["model"] == "Omni 1.1 Flash" for s in vid))
        for sid in ("s01", "s02"):
            self.assertTrue((self.wd / "inserts" / f"{sid}.mp4").exists())
            self.assertTrue((self.wd / "public" / "inserts" / f"{sid}.mp4").exists())  # ingested
        st = json.loads((self.wd / "auto" / "state.json").read_text())
        self.assertEqual(st["spent"], 20)

        # running it again generates nothing
        n = len(self.sent("generate"))
        self.assertEqual(n, 2)
        self.run_cmd(self.ap.cmd_clips, self.wd, "", False, 40)
        self.assertEqual(len(self.sent("generate")), n)

        # a redo regenerates exactly the named shot
        code, out = self.run_cmd(self.ap.cmd_clips, self.wd, "s02", True, 40)
        self.assertEqual(len(self.sent("generate")), n + 1)
        self.assertEqual(len(self.sent("generate")[-1]["scenes"]), 1)

    def test_clip_made_but_not_downloaded_is_fetched_not_regenerated(self):
        self.run_cmd(self.ap.cmd_stills, self.wd, "", False)
        self.flow.fail_download = True
        code, out = self.run_cmd(self.ap.cmd_clips, self.wd, "", False, 40)
        self.assertIn("recovered", out, out)
        self.assertEqual(len(self.sent("generate")), 2)  # 1 stills call + 1 call for all clips
        self.assertEqual(len(self.sent("download")), 2)
        st = json.loads((self.wd / "auto" / "state.json").read_text())
        self.assertEqual({k: v["status"] for k, v in st["clips"].items()}, {"s01": "done", "s02": "done"})
        self.assertEqual(st["spent"], 20)
        n = len(self.sent("generate"))
        self.run_cmd(self.ap.cmd_clips, self.wd, "", False, 40)  # nothing is paid for twice
        self.assertEqual(len(self.sent("generate")), n)

    def test_clips_need_the_still_first(self):
        code, out = self.run_cmd(self.ap.cmd_clips, self.wd, "", False, 40)
        self.assertIn("needs its first frame", out)
        self.assertEqual(self.sent("generate"), [])

    def test_not_enough_credits_spends_nothing(self):
        self.run_cmd(self.ap.cmd_stills, self.wd, "", False)
        self.flow.credits = 5
        code, out = self.run_cmd(self.ap.cmd_clips, self.wd, "", False, 40)
        self.assertIn("Nothing was spent", out)
        self.assertEqual(len(self.sent("generate")), 1)


if __name__ == "__main__":
    unittest.main()
