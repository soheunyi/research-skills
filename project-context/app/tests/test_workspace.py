import http.client
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

from research_manager import Workspace, Conflict, blank, encode, decode, serve


class TestMap(unittest.TestCase):
    def setUp(self):
        area = tempfile.TemporaryDirectory()
        self.addCleanup(area.cleanup)
        self.root = Path(area.name).resolve() / "project"
        self.root.mkdir()
        self.ws = Workspace(self.root, canvas=self.root.parent / "private" / "map.md")
        self.record = dict(
            id="한국",
            text="\n# Forecast\n$X$\n<!-- rm:{} -->\n",
            x=-31,
            y=2.3,
            color="amber",
            group=None,
            files=["a--b.md"],
            history=["2026-12-23_a.md"],
        )

    def test_round_trip(self):
        state = blank()
        state["notes"] = [self.record, dict(self.record, id="B", text="**bold**  \n\n")]
        state["edges"] = [{"from": "한국", "to": "B"}]
        self.assertEqual(decode(encode(state)), state)
        self.assertEqual(decode(encode(blank())), blank())
        self.ws.save("new", state)
        self.assertEqual(self.ws.load()["state"], state)
        self.assertIn("# Forecast", self.ws.canvas.read_text())

    def test_note_sizes(self):
        plain = dict(blank(), notes=[self.record])
        self.assertNotIn("width", decode(encode(plain))["notes"][0])
        sized = dict(blank(), notes=[dict(self.record, width=420, height=180.5)])
        self.ws.save("new", sized)
        self.assertEqual(self.ws.load()["state"], sized)
        for size in ({"width": 0}, {"height": -5}, {"width": "wide"}, {"height": None}):
            self.assertRaises(
                ValueError, encode, dict(blank(), notes=[dict(self.record, **size)])
            )

    def test_reject_invalid(self):
        self.assertRaises(
            ValueError, encode, dict(blank(), edges=[{"from": "absent", "to": "B"}])
        )
        self.assertRaises(
            ValueError, encode, dict(blank(), notes=[self.record, self.record])
        )
        self.assertRaises(ValueError, decode, b"# Unrelated document")
        self.ws.save("new", blank())
        old = self.ws.load()["revision"]
        self.ws.canvas.write_text("manual edit")
        self.assertRaises(Conflict, self.ws.save, old, blank())
        self.assertEqual(self.ws.canvas.read_text(), "manual edit")

    def test_two_writers(self):
        def save(x):
            try:
                self.ws.save("new", dict(blank(), notes=[dict(self.record, x=x)]))
                return x
            except Conflict:
                return None

        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(executor.map(save, [0, 1]))
        self.assertCountEqual(results, [None, self.ws.load()["state"]["notes"][0]["x"]])

    def test_history(self):
        h = self.root.parent / "shared"
        h.mkdir()
        self.ws.history.symlink_to(h, target_is_directory=True)
        self.ws = Workspace(self.root, canvas=self.ws.canvas)
        self.assertEqual(self.ws.records()["records"], [])
        (h / "2026-12-23_a.md").write_text("# Old")
        note = "---\ndate: 2026-12-24\nsignificance: major\nrelated:\n  - 2026-12-23_a.md\n---\n# 새 결과\n$X$"
        (h / "2026-12-24_b.md").write_text(note)
        (h / "2026-12-24_link.md").symlink_to(h / "2026-12-24_b.md")
        result = self.ws.records()
        self.assertEqual(result["skipped"], ["2026-12-24_link.md"])
        first, second = result["records"]
        self.assertEqual(first["title"], "새 결과")
        self.assertEqual(first["significance"], "major")
        self.assertEqual(first["related"], [second["name"]])
        self.assertEqual(second["significance"], "")
        self.assertEqual((h / first["name"]).read_text(), note)
        self.assertRaises(
            ValueError, Workspace, self.root, canvas=h / "2026-12-23_a.md"
        )
        self.assertFalse(self.ws.canvas.exists())

    def test_local_file_boundaries(self):
        (self.root / "local.txt").touch()
        (self.root.parent / "outside.txt").touch()
        (self.root / "link.txt").symlink_to(self.root.parent / "outside.txt")
        (self.root / "run.command").touch()
        for path in ("link.txt", "../outside.txt", "run.command", "missing.txt"):
            self.assertRaises(ValueError, self.ws.api, "/api/check", dict(path=path))
        self.assertEqual(
            self.ws.api("/api/check", dict(path="local.txt")), dict(path="local.txt")
        )
        with (
            patch("research_manager.subprocess.run") as opener,
            patch("research_manager.sys.platform", "darwin"),
        ):
            self.ws.api("/api/open", dict(path="local.txt"))
            opener.assert_called_once_with(
                ["open", str(self.root / "local.txt")], check=True
            )

    def test_http(self):
        with serve(self.ws) as server:
            th = threading.Thread(target=server.serve_forever, daemon=True)
            th.start()
            try:

                def post(**headers):
                    conn = http.client.HTTPConnection(server.host, timeout=2)
                    conn.request(
                        "POST",
                        "/api/load",
                        "{}",
                        {
                            "Content-Type": "application/json",
                            "X-Research-Manager": "1",
                            **headers,
                        },
                    )
                    response = conn.getresponse()
                    response.read()
                    conn.close()
                    return response.status

                origin = "http://" + server.host
                self.assertEqual(post(Origin=origin), 200)
                self.assertEqual(post(Origin="https://other.invalid"), 403)
                self.assertEqual(post(Origin=origin, Host="other.invalid"), 403)
                self.assertEqual(post(), 403)
            finally:
                server.shutdown()
                th.join()
