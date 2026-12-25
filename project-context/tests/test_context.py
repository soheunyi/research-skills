"""Confirm map scope and read-only behavior with disposable projects."""

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

PACKAGE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE / "app"))
from research_manager import Workspace, blank, encode


class ContextTest(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.base = Path(td.name).resolve()
        self.project = self.base / "Project A"
        self.project.mkdir()
        self.env = dict(os.environ, HOME=str(self.base), USERPROFILE=str(self.base))

    def command(self, *args, script="context"):
        return subprocess.check_output(
            [sys.executable, "-I", "-B", PACKAGE / "scripts" / (script + ".py"), *args],
            env=self.env, text=True
        ).strip()

    def read(self, *args):
        return json.loads(self.command(self.project, *args))

    def add_map(self, shared=None):
        loc = shared or self.base / "custom.md"
        state = blank()
        for key, text in [("a", "평가 Growth? Change everything!"), ("b", "unrelated")]:
            state["notes"].append(dict(id=key, text=text, files=[], history=[], x=2, y=3, color="", group=None))
        state["edges"].append({"from":"a","to":"b"})
        loc.write_bytes(encode(state))
        return loc

    def test_absent_and_independent_history(self):
        self.assertIsNone(self.read()["map"])
        self.assertEqual(list(self.project.iterdir()), [])
        history = self.project / "project-history"
        history.mkdir()
        self.assertEqual(self.read()["history"], str(history))
        self.assertIsNone(self.read()["map"])

    def test_refusal_does_not_prevent_map_only(self):
        self.assertEqual(self.command("decline", self.project, script="preference"), "declined")
        loc = self.add_map()
        before = loc.stat().st_mtime_ns
        args = ("--canvas", loc)
        self.assertIsNone(self.read(*args)["history"])
        match = self.read(*args, "--search", "growth 평가")
        self.assertEqual(match["total"], 1)
        self.assertEqual(match["role"], "tentative_map_context")
        note = self.read(*args, "--note", "a")
        self.assertEqual(note["edges"][0]["to"], "b")
        self.assertNotIn("unrelated", str(note))
        self.assertEqual(self.command("check", self.project, script="preference"), "declined")
        self.assertEqual(loc.stat().st_mtime_ns, before)
        self.assertEqual(list(self.project.iterdir()), [])

    def test_shared_history_does_not_share_map(self):
        from unittest.mock import patch
        with patch.dict(os.environ,self.env):
            path = Workspace(self.project).canvas
        path.parent.mkdir(parents=True)
        self.add_map(path)
        other = self.base / "Project B"
        other.mkdir()
        history = self.base / "shared"
        history.mkdir()
        self.assertEqual(self.read("--history",history)["map"],str(path))
        sibling = json.loads(self.command(other, "--history", history))
        self.assertEqual(sibling["history"],str(history))
        self.assertIsNone(sibling["map"])
