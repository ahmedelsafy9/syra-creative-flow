"""Tests for the 2026-10-11 fixes: logo-only closing, no sound mark, dull-beat checks, characters only when
needed, the flow-mcp download patch, and setup.py keeping a working interpreter.

Run from the scripts folder:  python -m unittest tests.test_fixes
"""
from __future__ import annotations

import contextlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "tests"))

import build_reel  # noqa: E402
import memory  # noqa: E402
import reellib  # noqa: E402
from common import load_brand  # noqa: E402
from test_reels import AI, CARD, FFMPEG, MG, make_reel, quiet  # noqa: E402


class Base(unittest.TestCase):
    def setUp(self):
        self.wd = Path(tempfile.mkdtemp()) / "reel-fix"
        self.wd.mkdir()
        memory.HISTORY = self.wd.parent / "history.jsonl"
        build_reel.load_history.__globals__["HISTORY"] = memory.HISTORY

    def tearDown(self):
        shutil.rmtree(self.wd.parent, ignore_errors=True)

    def build(self, beats, frags, closing=None):
        make_reel(self.wd, beats, closing, audio=FFMPEG)
        if not FFMPEG:
            (self.wd / "vo" / "original.wav").write_bytes(b"0")
        for k, v in frags.items():
            (self.wd / "cards" / f"{k}.html").write_text(v, encoding="utf-8")
        return quiet(build_reel.build, self.wd, True, False)


class ClosingTests(Base):
    def test_logo_is_the_finale_even_when_the_body_hides_the_brand(self):
        rc, out = self.build([AI, MG], {"b02": CARD}, closing={"lines": [], "transition": "zoom", "hold": 3.0})
        self.assertEqual(rc, 0, out)
        tl = reellib.timeline(self.wd)
        self.assertIsNotNone(tl["closing"]["image_at"])
        self.assertAlmostEqual(tl["closing"]["end"] - tl["closing"]["start"], 3.0, places=2)
        page = (self.wd / "public" / "index.html").read_text(encoding="utf-8")
        self.assertIn("scale:1.06", page)  # the chosen transition
        self.assertTrue((self.wd / "public" / "assets" / "closing.png").exists())

    def test_brand_without_a_logo_falls_back_to_lines(self):
        plain = load_brand("syra")
        plain["closing"] = {k: v for k, v in plain["closing"].items() if k != "image"}
        plain["material"] = {k: v for k, v in plain["material"].items() if k != "closing_card"}
        with mock.patch.object(build_reel, "load_brand", return_value=plain), \
                mock.patch.object(reellib, "load_brand", return_value=plain):
            rc, out = self.build([AI, MG], {"b02": CARD}, closing={"lines": []})
            self.assertEqual(rc, 1)
            self.assertIn("closing.lines is empty", out)
            rc, out = self.build([AI, MG], {"b02": CARD}, closing={"lines": ["Still here."]})
            self.assertEqual(rc, 0, out)
            self.assertIn('id="closing-l1"', (self.wd / "public" / "index.html").read_text(encoding="utf-8"))


class LivelinessTests(Base):
    def test_a_long_still_beat_and_fade_only_beats_are_flagged(self):
        rc, out = self.build([AI, MG], {"b02": CARD})
        self.assertEqual(rc, 0, out)
        self.assertIn("nothing new happens", out)
        self.assertIn("only fades", out)

    def test_a_lively_beat_passes(self):
        lively = ('<style>.t{position:absolute;left:120px;top:700px;font-family:var(--font-display);font-size:140px;'
                  'color:var(--text)}</style>'
                  '<div class="t" id="b02-a" data-anim="slide-in" data-anim-at="0.1">It</div>'
                  '<div class="t" id="b02-b" data-anim="scale-pop" data-anim-word="5">stops</div>'
                  '<div class="t" id="b02-c" data-anim="morph-to" data-anim-word="6" data-anim-props=\'{"scale":1.2}\'>.</div>'
                  '<div class="t" id="b02-d" data-anim="grow-x" data-anim-at="2.0">—</div>')
        rc, out = self.build([AI, MG], {"b02": lively})
        self.assertEqual(rc, 0, out)
        self.assertNotIn("nothing new happens", out)
        self.assertNotIn("only fades", out)

    def test_two_beats_built_the_same_way_are_flagged(self):
        def three(bid, w):
            return (f'<div id="{bid}-a" data-anim="slide-in" data-anim-at="0.1">A</div>'
                    f'<div id="{bid}-b" data-anim="scale-pop" data-anim-word="{w}">B</div>'
                    f'<div id="{bid}-c" data-anim="draw-path" data-anim-at="1.0">C</div>')
        mg2 = {"id": "b03", "from_word": 7, "medium": "mg", "treatment": "a single question mark hangs in empty space"}
        card, twin = three("b02", 5), three("b03", 7)
        rc, out = self.build([AI, MG, mg2], {"b02": card, "b03": twin})
        self.assertEqual(rc, 0, out)
        self.assertIn("built almost exactly like b02", out)


@unittest.skipUnless(FFMPEG, "ffmpeg needed")
class SignatureOffTests(Base):
    def test_no_sound_mark_at_the_end(self):
        import numpy as np
        import sound
        make_reel(self.wd, [AI, MG])
        sys.argv = ["sound.py", str(self.wd)]
        rc, out = quiet(sound.main)
        self.assertIn("No signature", out)
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(self.wd / "sound" / "stems" / "signature.wav"),
                              "-f", "f32le", "-ac", "1", "-"], capture_output=True).stdout
        self.assertEqual(float(np.abs(np.frombuffer(raw, dtype=np.float32)).max()), 0.0)


class PatchTests(unittest.TestCase):
    def test_patch_applies_once_and_is_idempotent(self):
        """On flow-mcp's own, unpatched sources (from its git history), with Windows line endings."""
        d = Path.home() / "flow-mcp"
        if not (d / ".git").exists():
            self.skipTest("flow-mcp checkout not installed here")
        root = Path(tempfile.mkdtemp())
        (root / "src").mkdir()
        for f in ("flow.ts", "queue.ts"):
            src = subprocess.run(["git", "show", f"HEAD:src/{f}"], cwd=d, capture_output=True).stdout
            (root / "src" / f).write_bytes(src.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n"))

        script = HERE / "patches" / "flow_mcp_patch.py"
        run = lambda *a: subprocess.run([sys.executable, str(script), str(root), *a], capture_output=True, text=True)  # noqa: E731
        self.assertEqual(run("--check").returncode, 1)
        self.assertIn("applied to src/", run("--no-build").stdout)
        flow = (root / "src" / "flow.ts").read_bytes().decode("utf-8")
        queue = (root / "src" / "queue.ts").read_bytes().decode("utf-8")
        self.assertNotIn("\n", flow.replace("\r\n", ""))  # line endings kept
        self.assertEqual(flow.count("async function submitGeneration"), 1)
        self.assertIn("markSubmitted(job.id)", flow)
        self.assertIn("export function markSubmitted", queue)
        self.assertIn("FLOW_MCP_PAUSE_MAX_S ?? 8", queue)
        self.assertIn("already patched", run("--no-build").stdout)
        self.assertEqual((root / "src" / "flow.ts").read_bytes().decode("utf-8"), flow)
        self.assertEqual(run("--check").returncode, 0)
        shutil.rmtree(root, ignore_errors=True)

    def test_installed_flow_mcp_is_patched(self):
        d = Path.home() / "flow-mcp"
        if not (d / "src" / "flow.ts").exists():
            self.skipTest("flow-mcp not installed here")
        r = subprocess.run([sys.executable, str(HERE / "patches" / "flow_mcp_patch.py"), str(d), "--check"],
                           capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertIn("downloadWhenReady", (d / "dist" / "flow.js").read_text(encoding="utf-8"))


class SetupTests(unittest.TestCase):
    def test_a_working_interpreter_is_kept(self):
        import setup
        tmp = Path(tempfile.mkdtemp())
        cfgp = tmp / "config.local.json"
        venv_py = tmp / "venv-python.exe"
        venv_py.write_text("x")
        cfgp.write_text(json.dumps({"python": str(venv_py), "flow": {}}))
        with mock.patch.object(setup, "LOCAL_CONFIG_PATH", cfgp), \
                mock.patch.object(setup, "load_config", lambda: json.loads(cfgp.read_text())), \
                mock.patch.object(setup, "_has_whisper", return_value=True), \
                contextlib.redirect_stdout(io.StringIO()):
            setup.update_config(Path("C:/flow-mcp"))
        self.assertEqual(json.loads(cfgp.read_text())["python"], str(venv_py))
        with mock.patch.object(setup, "LOCAL_CONFIG_PATH", cfgp), \
                mock.patch.object(setup, "load_config", lambda: json.loads(cfgp.read_text())), \
                mock.patch.object(setup, "_has_whisper", return_value=False), \
                contextlib.redirect_stdout(io.StringIO()):
            setup.update_config(None)
        self.assertEqual(json.loads(cfgp.read_text())["python"], Path(sys.executable).as_posix())
        shutil.rmtree(tmp, ignore_errors=True)

    def test_system_installs_need_consent(self):
        import setup
        with mock.patch.object(setup.shutil, "which", return_value=None), \
                mock.patch.object(setup, "run_cmd") as rc, contextlib.redirect_stdout(io.StringIO()) as out:
            setup.check_and_install_system_tools(allow_install=False)
        rc.assert_not_called()
        self.assertIn("needs the user's OK", out.getvalue())


@unittest.skipUnless(FFMPEG, "ffmpeg needed")
class CharacterTests(unittest.TestCase):
    def setUp(self):
        from mock_flow import MockFlow
        self.tmp = Path(tempfile.mkdtemp())
        self.flow = MockFlow(self.tmp / "flowhome", self.tmp / "flow-out")
        os.environ["FLOW_MCP_HOME"] = str(self.tmp / "flowhome")
        os.environ["FLOW_MCP_PORT"] = str(self.flow.port)
        self.wd = self.tmp / "reel-chars"
        self.wd.mkdir()

    def tearDown(self):
        self.flow.stop()
        for k in ("FLOW_MCP_HOME", "FLOW_MCP_PORT"):
            os.environ.pop(k, None)
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_no_flow_character_when_every_shot_starts_from_a_still(self):
        import autopilot
        from test_autopilot import CAST, shot
        beats = [{"id": "b01", "from_word": 0, "medium": "ai", "shot": shot("s01", "i2v", 4)},
                 {"id": "b02", "from_word": 4, "medium": "mg", "treatment": "a frozen grid of tiles stops mid-play"},
                 {"id": "b03", "from_word": 7, "medium": "ai", "shot": shot("s02", "i2v", 4)}]
        make_reel(self.wd, beats)
        r = json.loads((self.wd / "reel.json").read_text())
        r["cast"] = CAST
        (self.wd / "reel.json").write_text(json.dumps(r))
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            try:
                autopilot.cmd_stills(self.wd, "", False)
            except SystemExit:
                pass
        self.assertEqual([a for m, a in self.flow.calls if m == "character"], [])
        self.assertIn("no Flow character needed", out.getvalue())
        self.assertIn("CHECKPOINT 1", out.getvalue())
        self.assertNotIn("not ready", out.getvalue())


class MotionInstrumentTests(Base):
    def test_keyframes_targets_stagger_and_repeat_compile(self):
        card = ("<div id=\"b02-g\" data-anim=\"morph-to\" data-anim-targets=\".d\" data-anim-at=\"0.1\" "
                "data-anim-stagger='{\"each\":0.03,\"from\":\"center\"}' data-anim-from-props='{\"scale\":0}' "
                "data-anim-props='{\"scale\":1}'><i class=\"d\"></i><i class=\"d\"></i><i class=\"d\"></i></div>"
                "<div id=\"b02-q\" data-anim=\"morph-to\" data-anim-word=\"5\" data-anim-repeat=\"2\" data-anim-yoyo=\"true\" "
                "data-anim-keys='[{\"y\":-40},{\"rotation\":12,\"duration\":0.3},{\"y\":0}]'>?</div>")
        rc, out = self.build([AI, MG], {"b02": card})
        self.assertEqual(rc, 0, out)
        page = (self.wd / "public" / "index.html").read_text(encoding="utf-8")
        self.assertIn('tl.set("#b02-g .d",{"scale": 0}', page)
        self.assertIn('"stagger": {"each": 0.03, "from": "center"}', page)
        self.assertIn('"keyframes": [{"y": -40, "duration"', page)
        self.assertIn('{"rotation": 12, "duration": 0.3}', page)
        self.assertIn('"repeat": 2, "yoyo": true', page)

    def test_bad_keyframes_are_an_error(self):
        card = "<div id=\"b02-q\" data-anim=\"morph-to\" data-anim-at=\"0.2\" data-anim-keys='{\"y\":1}'>?</div>"
        rc, out = self.build([AI, MG], {"b02": card})
        self.assertEqual(rc, 1)
        self.assertIn("data-anim-keys must be a JSON list", out)


if __name__ == "__main__":
    unittest.main()
