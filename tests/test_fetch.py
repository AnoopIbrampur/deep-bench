"""Unit tests for pipeline/fetch.py's refresh selection (no network)."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import fetch  # noqa: E402


class FetchRefreshTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.raw = Path(self.tmp.name)
        self.patch = mock.patch.object(fetch, "RAW", self.raw)
        self.patch.start()
        self.patch_sleep = mock.patch.object(fetch.time, "sleep")
        self.patch_sleep.start()

    def tearDown(self):
        self.patch.stop()
        self.patch_sleep.stop()
        self.tmp.cleanup()

    def test_active_ids_only_active_who_played(self):
        rows = [
            {"PERSON_ID": 1, "ROSTERSTATUS": 1, "GAMES_PLAYED_FLAG": "Y"},
            {"PERSON_ID": 2, "ROSTERSTATUS": 0, "GAMES_PLAYED_FLAG": "Y"},
            {"PERSON_ID": 3, "ROSTERSTATUS": 1, "GAMES_PLAYED_FLAG": "N"},
        ]
        (self.raw / "players.json").write_text(json.dumps(rows))
        self.assertEqual(fetch.active_ids(), [1])

    def test_force_overwrites_existing_others_skipped(self):
        out = self.raw / "career"
        out.mkdir()
        for i in (1, 2):
            (out / f"{i}.json").write_text('"old"')
        calls = []
        fetch.run_per_player("career", [1, 2, 3], lambda pid: calls.append(pid) or "new", {1})
        self.assertEqual(sorted(calls), [1, 3])  # 1 forced, 2 cached, 3 missing
        self.assertEqual(json.loads((out / "1.json").read_text()), "new")
        self.assertEqual(json.loads((out / "2.json").read_text()), "old")
        self.assertEqual(json.loads((out / "3.json").read_text()), "new")

    def test_failed_forced_fetch_keeps_old_file_and_streak_exits_nonzero(self):
        out = self.raw / "career"
        out.mkdir()
        ids = list(range(1, 20))
        for i in ids:
            (out / f"{i}.json").write_text('"old"')

        def boom(pid):
            raise RuntimeError("throttled")

        with self.assertRaises(SystemExit) as cm:
            fetch.run_per_player("career", ids, boom, set(ids))
        self.assertEqual(cm.exception.code, 2)
        self.assertEqual(json.loads((out / "1.json").read_text()), "old")


if __name__ == "__main__":
    unittest.main()
