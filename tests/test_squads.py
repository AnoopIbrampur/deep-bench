import json
import sys
import unittest
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
import squads as s  # noqa: E402


def fake():
    """4 criteria over 40 players; players 0-9 fit A only, 10-19 B only, 20-29 C only, 30-39 D only."""
    players = [[f"P{i:02d}", 0.9, 1990, 2010, 1000 + i] for i in range(40)]
    cats = ["team", "college", "titles", "college"]  # generator allows at most 2 per category
    prompts = [{"t": t, "c": cats[k], "a": list(range(k * 10, k * 10 + 10))} for k, t in enumerate("ABCD")]
    return prompts, players


class RulesTest(unittest.TestCase):
    def test_valid_needs_exactly_one_group(self):
        prompts, players = fake()
        d = s.Data(prompts, players)
        good = [("A", [1000, 1001, 1002, 1003]), ("B", [1010, 1011, 1012, 1013]),
                ("C", [1020, 1021, 1022, 1023]), ("D", [1030, 1031, 1032, 1033])]
        self.assertTrue(s.valid(good, d))
        d.sets["B"].add(1000)  # player 1000 now also fits B: two possible answers
        self.assertFalse(s.valid(good, d))

    def test_recognizable(self):
        self.assertTrue(s.recognizable(["x", 0.55, 2000, 2015, 1]))
        self.assertFalse(s.recognizable(["x", 0.55, 1970, 1980, 1]))   # old and not a legend
        self.assertTrue(s.recognizable(["x", 0.85, 1960, 1972, 1]))    # legend
        self.assertFalse(s.recognizable(["x", 0.4, 2010, 2024, 1]))

    def test_label(self):
        self.assertEqual(s.label("Played for the Atlanta Hawks (incl. St. Louis, Milwaukee & Tri-Cities Hawks)"),
                         "Played for the Atlanta Hawks")
        self.assertEqual(s.label("Has the first name “Kevin”"), "First name “Kevin”")

    def test_pack_roundtrip(self):
        day = [["A", 1, [1, 2, 3, 4]], ["B", 2, [5, 6, 7, 8]], ["C", 3, [9, 10, 11, 12]], ["D", 4, [13, 14, 15, 16]]]
        p = s.pack([day], [day])
        self.assertEqual(s.unpack_day(p, "days", 1), day)
        self.assertEqual(len(p["criteria"]), 4)


class RepairTest(unittest.TestCase):
    def test_redraws_only_future_broken_days(self):
        prompts, players = fake()
        d = s.Data(prompts, players)
        day = [["A", 1, [1000, 1001, 1002, 1003]], ["B", 2, [1010, 1011, 1012, 1013]],
               ["C", 3, [1020, 1021, 1022, 1023]], ["D", 4, [1030, 1031, 1032, 1033]]]
        sched = s.pack([day, day, day], [])
        prompts[1]["a"].append(0)  # player 1000 starts fitting B: every day breaks
        new, notes = s.repair(sched, prompts, players, today=date(2026, 12, 9))  # day 1, and day 2 east of here, are live
        self.assertEqual(s.unpack_day(new, "days", 1), day)
        self.assertEqual(s.unpack_day(new, "days", 2), day)
        self.assertTrue(s.valid([(t, ids) for t, _, ids in s.unpack_day(new, "days", 3)], s.Data(prompts, players)))
        self.assertIn("redrew future days [3]", notes[0])
        self.assertIn("day 1 (already live)", notes[1])


class RealDataTest(unittest.TestCase):
    def test_saved_schedule_is_unambiguous(self):
        prompts, players = s.load()
        d = s.Data(prompts, players)
        sched = json.loads((s.OUT / "squads-schedule.json").read_text())
        self.assertEqual((len(sched["days"]), len(sched["preseason"])), (s.DAYS, s.PRESEASON))
        # days already live are never redrawn, so a trade may leave one stale; future days must be clean
        live = s.live_days(date.today())
        self.assertEqual([n for n in s.problems(sched, d, "days") if n > live], [])
        for n in (1, 50, 730):
            day = s.unpack_day(sched, "days", n)
            self.assertEqual(sorted(lvl for _, lvl, _ in day), [1, 2, 3, 4])
            if n > live:  # a live board keeps its tiles even if fame has since moved
                self.assertTrue(all(i in d.eligible for _, _, ids in day for i in ids))


if __name__ == "__main__":
    unittest.main()
