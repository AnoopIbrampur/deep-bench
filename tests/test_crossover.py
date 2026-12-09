import json
import random
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
import crossover as x  # noqa: E402


class MatchTest(unittest.TestCase):
    def test_distinct_players_needed(self):
        self.assertTrue(x.matchable([{1, 2}, {1}, {2, 3}]))
        self.assertFalse(x.matchable([{1}, {1}, {1, 2}]))  # two squares only take player 1

    def test_cell_rules(self):
        fame = {i: 0.1 for i in range(100)}
        fame[3] = 0.9
        a, b = set(range(0, 20)), set(range(10, 40))
        self.assertTrue(x.cell_ok(a, b, fame | {12: 0.9}))
        self.assertFalse(x.cell_ok(a, b, fame))                    # nobody well known in the overlap
        self.assertFalse(x.cell_ok(set(range(5)), set(range(10)), fame))  # subset: one implies the other
        self.assertFalse(x.cell_ok({1, 2, 3}, {2, 3, 4}, fame))     # under MIN_CELL


class LabelTest(unittest.TestCase):
    def test_labels(self):
        L = lambda t, c: x.short_label({"t": t, "c": c})
        self.assertEqual(L("Played for the Atlanta Hawks (incl. St. Louis, Milwaukee & Tri-Cities Hawks)", "team"), "Hawks")
        self.assertEqual(L("Played for the Portland Trail Blazers", "team"), "Trail Blazers")
        self.assertEqual(L("Was drafted out of North Carolina", "college"), "North Carolina")
        self.assertEqual(L("Was a first-round pick in the 1990s", "draft"), "1st-rounder, 1990s")
        self.assertEqual(L("Made an All-Star team", "awards"), "All-Star")


class PackTest(unittest.TestCase):
    def test_roundtrip(self):
        g1 = {"rows": [["a", "A"], ["b", "B"], ["c", "C"]], "cols": [["d", "D"], ["e", "E"], ["a2", "A2"]]}
        g2 = {"rows": [["d", "D"], ["b", "B"], ["f", "F"]], "cols": [["a", "A"], ["e", "E"], ["c", "C"]]}
        s = x.pack([g1], [g2])
        self.assertEqual(len(s["criteria"]), 7)
        self.assertEqual(x.unpack(s, "days", 1), g1)
        self.assertEqual(x.unpack(s, "preseason", 1), g2)


class RealDataTest(unittest.TestCase):
    """Runs on the committed site/data."""

    @classmethod
    def setUpClass(cls):
        cls.prompts, cls.players = x.load()
        cls.sets = x.answer_sets(cls.prompts, cls.players)

    def test_intersection_matches_two_team_prompt(self):
        hawks = "Played for the Atlanta Hawks (incl. St. Louis, Milwaukee & Tri-Cities Hawks)"
        both = "Played for both the Atlanta Hawks and the Boston Celtics"
        self.assertEqual(self.sets[hawks] & self.sets["Played for the Boston Celtics"], self.sets[both])

    def test_every_side_criterion_has_a_label(self):
        for p in self.prompts:
            if p["c"] in x.SIDE_CATS | x.TEAM_CATS:
                self.assertTrue(x.short_label(p))

    def test_saved_schedule_resolves_and_fills(self):
        s = json.loads((x.OUT / "crossover-schedule.json").read_text())
        self.assertEqual((len(s["days"]), len(s["preseason"])), (x.DAYS, x.PRESEASON))
        self.assertEqual(x.check(s, self.prompts, self.players), [])

    def test_generator_is_deterministic(self):
        teams = sorted((p for p in self.prompts if p["c"] == "team"), key=lambda p: p["t"])
        sides = sorted((p for p in self.prompts if p["c"] in x.SIDE_CATS), key=lambda p: p["t"])
        fame = {r[4]: r[1] for r in self.players}
        a = x.make_grid(random.Random(5), teams, sides, self.sets, fame)
        b = x.make_grid(random.Random(5), teams, sides, self.sets, fame)
        self.assertEqual(a, b)
        self.assertEqual(len({c for c, _ in a["rows"] + a["cols"]}), 6)


if __name__ == "__main__":
    unittest.main()
