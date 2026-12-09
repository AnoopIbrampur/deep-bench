"""Unit tests for pipeline/scout.py on synthetic fixtures (no network)."""
import json
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import scout  # noqa: E402

DIVS = [("East", "Atlantic"), ("East", "Central"), ("East", "Southeast"),
        ("West", "Northwest"), ("West", "Pacific"), ("West", "Southwest")]


def fake_teams():
    return {f"T{i:02d}": [f"Team {i}", DIVS[i // 5][0], DIVS[i // 5][1]] for i in range(30)}


def fake_players(n=450):
    return [[1000 + i, f"Player {i:04d}", f"T{i % 30:02d}", "G", 78, "1999-01-01", str(i % 100)] for i in range(n)]


class ParseTest(unittest.TestCase):
    def test_season_for(self):
        self.assertEqual(scout.season_for(date(2026, 12, 9)), "2026-27")
        self.assertEqual(scout.season_for(date(2027, 1, 5)), "2026-27")
        self.assertEqual(scout.season_for(date(2027, 9, 30)), "2026-27")
        self.assertEqual(scout.season_for(date(2027, 10, 1)), "2027-28")
        self.assertEqual(scout.season_for(date(2099, 11, 1)), "2099-00")

    def test_parse_height(self):
        self.assertEqual(scout.parse_height("6-10"), 82)
        self.assertEqual(scout.parse_height("5-11"), 71)
        for bad in ("", None, "tall", "6", "6-", "x-y", "6-12"):
            self.assertIsNone(scout.parse_height(bad), bad)

    def test_parse_birth(self):
        self.assertEqual(scout.parse_birth("DEC 01, 1992"), "1992-12-01")
        self.assertEqual(scout.parse_birth("JAN 5, 2001"), "2001-01-05")
        for bad in ("", None, "1992-12-01", "FOO 01, 1992", "FEB 30, 2000", "DEC 01"):
            self.assertIsNone(scout.parse_birth(bad), bad)


class ScheduleTest(unittest.TestCase):
    pool = list(range(1, 13))

    def test_days(self):
        days = scout.build_days(self.pool, 100)
        self.assertEqual(len(days), 100)
        self.assertTrue(set(days) <= set(self.pool))
        for a, b in zip(days, days[1:]):
            self.assertNotEqual(a, b)
        for c in range(0, 96, 12):
            self.assertEqual(sorted(days[c:c + 12]), self.pool)
        self.assertEqual(days, scout.build_days(self.pool, 100))

    def test_boundary_swap_many_seeds(self):
        for seed in range(200):
            d = scout.build_days([1, 2, 3], 60, seed)
            for a, b in zip(d, d[1:]):
                self.assertNotEqual(a, b)
            for c in range(0, 60, 3):
                self.assertEqual(sorted(d[c:c + 3]), [1, 2, 3])

    def test_preseason(self):
        pool = list(range(1, 61))
        days = scout.build_days(pool, 200)
        pre = scout.build_preseason(pool, days, 30)
        self.assertEqual(len(pre), 30)
        self.assertEqual(len(set(pre)), 30)
        self.assertTrue(set(pre) <= set(pool))
        self.assertTrue(set(pre).isdisjoint(days[:30]))
        self.assertEqual(pre, scout.build_preseason(pool, days, 30))

    def test_pool_ranks_by_fame_and_skips_incomplete(self):
        ps = [[1, "A", "T00", "G", 70, "1990-01-01", "1"],
              [2, "B", "T00", "", 70, "1990-01-01", "2"],       # no position
              [3, "C", "T00", "F", None, "1990-01-01", "3"],    # no height
              [4, "D", "T00", "F", 80, None, "4"],              # no birth
              [5, "E", "T00", "F", 80, "1990-01-01", ""],       # no number
              [6, "F", "T00", "C", 80, "1990-01-01", "6"],
              [7, "G", "T00", "C", 80, "1990-01-01", "7"]]
        fame = {1: 0.5, 2: 0.99, 6: 0.5}
        self.assertEqual(scout.pick_pool(ps, fame, 10), [1, 6, 7])  # tie 1/6 by id, 7 has fame 0
        self.assertEqual(scout.pick_pool(ps, fame, 2), [1, 6])


class RetainValidateTest(unittest.TestCase):
    def test_retain(self):
        cur = fake_players(450)
        gone_sched = [9001, "Gone Scheduled", "T00", "G", 70, "1990-01-01", "1"]
        gone_pre = [9002, "Gone Preseason", "T00", "G", 70, "1990-01-01", "2"]
        gone_other = [9003, "Gone Other", "T00", "G", 70, "1990-01-01", "3"]
        old = cur + [gone_sched, gone_pre, gone_other]
        sched = {"pool": 1, "days": [9001, 1000], "preseason": [9002]}
        out = scout.retain(cur, old, sched)
        ids = {p[0] for p in out}
        self.assertIn(9001, ids)
        self.assertIn(9002, ids)
        self.assertNotIn(9003, ids)
        self.assertEqual(len(out), 452)
        self.assertEqual(scout.retain(cur, None, sched), cur)
        self.assertEqual(scout.retain(cur, old, None), cur)

    def test_validate_ok(self):
        scout.validate(fake_teams(), fake_players(), {"days": [1000], "preseason": [1001]})

    def test_validate_failures(self):
        teams = fake_teams()
        t29 = dict(list(teams.items())[:29])
        with self.assertRaisesRegex(ValueError, "30 teams"):
            scout.validate(t29, fake_players(), None)
        lopsided = {k: list(v) for k, v in teams.items()}
        lopsided["T00"][1] = "West"
        with self.assertRaisesRegex(ValueError, "15 East"):
            scout.validate(lopsided, fake_players(), None)
        baddiv = {k: list(v) for k, v in teams.items()}
        baddiv["T00"][2] = "Pacific"
        with self.assertRaisesRegex(ValueError, "divisions"):
            scout.validate(baddiv, fake_players(), None)
        with self.assertRaisesRegex(ValueError, "at least"):
            scout.validate(teams, fake_players(50), None)
        dup = fake_players() + [fake_players()[0]]
        with self.assertRaisesRegex(ValueError, "duplicate"):
            scout.validate(teams, dup, None)
        with self.assertRaisesRegex(ValueError, "schedule ids"):
            scout.validate(teams, fake_players(), {"days": [5], "preseason": []})


class CompileTest(unittest.TestCase):
    def test_compile_dedupes_and_sorts(self):
        def row(pid, name, num="7"):
            return {"PLAYER_ID": pid, "PLAYER": name, "NUM": num, "POSITION": "G",
                    "HEIGHT": "6-2", "BIRTH_DATE": "DEC 01, 1992"}
        out = scout.compile_players([("AAA", [row(2, "Zed"), row(1, "Álvaro", None)]),
                                     ("BBB", [row(2, "Zed", " 9 ")])])
        self.assertEqual([p[0] for p in out], [2, 1])  # plain codepoint sort: "Á" after "Z"
        self.assertEqual(out[1][6], "")
        self.assertEqual(out[0][2:], ["BBB", "G", 74, "1992-12-01", "9"])


class ByteStabilityTest(unittest.TestCase):
    def test_build_twice_identical(self):
        tmp = Path(tempfile.mkdtemp())
        raw, out = tmp / "raw", tmp / "out"
        (raw / "rosters").mkdir(parents=True)
        out.mkdir()
        # synthetic stand-in for the teams.json that fetch() copies from nba_api (CI has no nba_api)
        real = [{"id": 1610612700 + i, "abbreviation": f"T{i:02d}", "full_name": f"Team {i}",
                 "city": f"City {i}", "nickname": f"Nick {i}"} for i in range(30)]
        (raw / "teams.json").write_text(json.dumps(real))
        standings = [{"TeamID": t["id"], "TeamCity": t["city"], "TeamName": t["nickname"],
                      "Conference": DIVS[i // 5][0], "Division": DIVS[i // 5][1]} for i, t in enumerate(real)]
        (raw / "standings.json").write_text(json.dumps(standings))
        pid = 1
        fame_rows = []
        for t in real:
            rows = []
            for k in range(15):
                rows.append({"PLAYER_ID": pid, "PLAYER": f"Pléyer {pid:04d}", "NUM": str(k),
                             "POSITION": "G", "HEIGHT": "6-5", "BIRTH_DATE": "JAN 02, 1995"})
                fame_rows.append([f"Player {pid}", (pid % 97) / 100, 2015, 2026, pid])
                pid += 1
            (raw / "rosters" / f"{t['id']}.json").write_text(json.dumps(rows))
        (out / "players.json").write_text(json.dumps(fame_rows))
        scout.build(raw, out, season="2026-27", pool_size=60)
        # schedule is size 730 days from a pool of 60: fine
        a = ((out / "scout-players.json").read_bytes(), (out / "scout-schedule.json").read_bytes())
        sched = json.loads(a[1])
        self.assertEqual((len(sched["days"]), len(sched["preseason"]), sched["pool"]), (730, 30, 60))
        scout.build(raw, out, season="2026-27", pool_size=60)
        b = ((out / "scout-players.json").read_bytes(), (out / "scout-schedule.json").read_bytes())
        self.assertEqual(a, b)
        self.assertIn("Pléyer".encode(), a[0])  # ensure_ascii=False
        self.assertNotIn(b", ", a[0])  # compact separators


if __name__ == "__main__":
    unittest.main()


class FullPoolTest(unittest.TestCase):
    def test_pool_none_is_every_complete_player_by_id(self):
        ps = [[3, "C", "AAA", "G", 75, "1995-01-01", "1"], [1, "A", "AAA", "G", 75, "1995-01-01", "2"],
              [2, "B", "AAA", "", 75, "1995-01-01", "3"]]  # 2 has no position
        self.assertEqual(scout.pick_pool(ps, {}, None), [1, 3])

    def test_pinned_days_stay_first_and_skip_the_first_cycle(self):
        pool = list(range(1, 21))
        days = scout.build_days(pool, 50, pinned=[7])
        self.assertEqual(days[0], 7)
        self.assertNotIn(7, days[1:20])           # first cycle is the other 19
        self.assertEqual(sorted(days[1:20]), [i for i in pool if i != 7])
        self.assertEqual(days, scout.build_days(pool, 50, pinned=[7]))

    def test_live_days(self):
        from datetime import date
        self.assertEqual(scout.live_days(date(2026, 12, 9)), 1)
        self.assertEqual(scout.live_days(date(2026, 12, 12)), 4)
        self.assertEqual(scout.live_days(date(2026, 12, 1)), 0)
