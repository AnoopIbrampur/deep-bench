"""Unit tests for pipeline/build.py on a tiny hand-made raw cache (stdlib only)."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import build  # noqa: E402

LAL, BOS, OKC = 1610612747, 1610612738, 1610612760


def season(pid, sid, team, gp, pts, **kw):
    row = {"PLAYER_ID": pid, "SEASON_ID": sid, "TEAM_ID": team, "GP": gp, "GS": 0,
           "PTS": pts, "MIN": gp * 20, "REB": 0, "AST": 0, "BLK": 0, "STL": 0,
           "FG3M": 0, "FG3A": 0, "FGM": 0, "FGA": 0, "FTM": 0, "FTA": 0, "PLAYER_AGE": 25}
    row.update(kw)
    return row


class BuildTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        raw = Path(self.tmp.name)
        (raw / "career").mkdir()
        (raw / "awards").mkdir()
        players = [
            {"PERSON_ID": 1, "DISPLAY_FIRST_LAST": "Star Guy", "DISPLAY_LAST_COMMA_FIRST": "Guy, Star", "FROM_YEAR": "2000", "TO_YEAR": "2001", "GAMES_PLAYED_FLAG": "Y"},
            {"PERSON_ID": 2, "DISPLAY_FIRST_LAST": "Bench Guy", "DISPLAY_LAST_COMMA_FIRST": "Guy, Bench", "FROM_YEAR": "2000", "TO_YEAR": "2000", "GAMES_PLAYED_FLAG": "Y"},
            {"PERSON_ID": 3, "DISPLAY_FIRST_LAST": "Never Played", "DISPLAY_LAST_COMMA_FIRST": "Played, Never", "FROM_YEAR": "2000", "TO_YEAR": "2000", "GAMES_PLAYED_FLAG": "N"},
            {"PERSON_ID": 4, "DISPLAY_FIRST_LAST": "Missing Data", "DISPLAY_LAST_COMMA_FIRST": "Data, Missing", "FROM_YEAR": "2010", "TO_YEAR": "2010", "GAMES_PLAYED_FLAG": "Y"},
        ]
        (raw / "players.json").write_text(json.dumps(players))
        (raw / "draft.json").write_text(json.dumps([
            {"PERSON_ID": 1, "SEASON": "1999", "ROUND_NUMBER": 1, "OVERALL_PICK": 1, "DRAFT_TYPE": "Draft",
             "TEAM_ID": LAL, "ORGANIZATION": "Duke", "ORGANIZATION_TYPE": "College/University"}]))
        # Star: traded mid-2001 LAL -> BOS, TOT row present
        (raw / "career" / "1.json").write_text(json.dumps({
            "seasons": [
                season(1, "2000-01", LAL, 82, 2460),
                season(1, "2001-02", LAL, 30, 900),
                season(1, "2001-02", BOS, 30, 600),
                season(1, "2001-02", 0, 60, 1500),
            ],
            "career": [{"GP": 142, "PTS": 3960, "MIN": 2840}],
        }))
        (raw / "career" / "2.json").write_text(json.dumps({
            "seasons": [season(2, "2000-01", OKC, 5, 4)],
            "career": [{"GP": 5, "PTS": 4, "MIN": 30}],
        }))
        (raw / "awards" / "1.json").write_text(json.dumps([
            {"DESCRIPTION": "NBA All-Star", "SEASON": "2000-01", "TEAM": None},
            {"DESCRIPTION": "NBA Champion", "SEASON": "2000-01", "TEAM": "Los Angeles Lakers"},
        ]))
        (raw / "awards" / "2.json").write_text("[]")
        self.players = build.load_players(raw)
        build.compute_fame(self.players)
        self.by = {p.pid: p for p in self.players}

    def tearDown(self):
        self.tmp.cleanup()

    def test_skips_players_without_games(self):
        self.assertEqual(sorted(self.by), [1, 2, 4])

    def test_missing_career_loaded_but_never_in_prompts(self):
        p = self.by[4]
        self.assertFalse(p.has_career)
        self.assertEqual((p.name, p.first, p.last, p.from_year, p.to_year), ("Missing Data", "Missing", "Data", 2010, 2010))
        self.assertEqual((p.seasons, p.stints, p.career), ([], [], {}))
        self.assertTrue(self.by[1].has_career)
        prompts = build.build_prompts(self.players)
        self.assertTrue(prompts)
        for pr in prompts:
            self.assertNotIn(4, {m.pid for m in pr["m"]}, pr["t"])

    def test_tot_row_used_for_season_not_double_counted(self):
        s = [x for x in self.by[1].seasons if x.year == 2001]
        self.assertEqual(len(s), 1)
        self.assertEqual(s[0].gp, 60)
        self.assertEqual(len(self.by[1].seasons), 2)

    def test_stints_keep_team_rows(self):
        self.assertEqual(self.by[1].franchises, {LAL, BOS})
        self.assertEqual(self.by[2].franchises, {OKC})

    def test_name_parts(self):
        self.assertEqual(self.by[1].first, "Star")
        self.assertEqual(self.by[1].last, "Guy")

    def test_star_more_famous(self):
        self.assertGreater(self.by[1].fame, self.by[2].fame)

    def test_prompts_membership(self):
        prompts = {p["t"]: {m.pid for m in p["m"]} for p in build.build_prompts(self.players)}
        self.assertEqual(prompts[f"Played for {build.fr(LAL)}"], {1})
        self.assertEqual(prompts["Went to college at Duke"], {1})
        self.assertEqual(prompts["Averaged 25+ points in a season (40+ games)"], {1})
        self.assertEqual(prompts[f"Won a title with {build.fr(LAL)}"], {1})
        self.assertEqual(prompts["Has a last name starting with “G”"], {1, 2})

    def test_player_rows_carry_person_id(self):
        rows = build.player_rows(sorted(self.players, key=lambda p: p.name))
        self.assertEqual([r[4] for r in rows], [2, 4, 1])
        self.assertEqual(rows[2][:4], ["Star Guy", self.by[1].fame, 2000, 2001])

    def _published(self, pids=(2, 4, 1)):
        """A published build holding `pids` in that order; prompts are every candidate."""
        idx = {pid: i for i, pid in enumerate(pids)}
        rows = [[self.by[pid].name, self.by[pid].fame, self.by[pid].from_year, self.by[pid].to_year, pid] for pid in pids]
        prompts = [{"t": pr["t"], "c": pr["c"], "a": sorted(idx[p.pid] for p in pr["m"] if p.pid in idx)}
                   for pr in build.build_prompts(self.players)]
        return rows, prompts, idx

    def test_refresh_keeps_prompt_order_and_count(self):
        rows0, prompts0, _ = self._published()
        rows, prompts = build.refresh(self.players, rows0, prompts0)
        self.assertEqual([(p["t"], p["c"]) for p in prompts], [(p["t"], p["c"]) for p in prompts0])
        self.assertEqual(prompts, prompts0)  # nothing changed -> identical
        self.assertEqual([r[4] for r in rows], [2, 4, 1])

    def test_refresh_remaps_answers_to_published_player_order(self):
        # published order differs from name order; indices must follow the published order
        rows0, prompts0, idx = self._published(pids=(1, 2, 4))
        rows, prompts = build.refresh(self.players, rows0, prompts0)
        self.assertEqual([r[4] for r in rows], [1, 2, 4])
        lal = next(p for p in prompts if p["t"] == f"Played for {build.fr(LAL)}")
        self.assertEqual(lal["a"], [idx[1]])
        g = next(p for p in prompts if p["t"].startswith("Has a last name starting with “G”"))
        self.assertEqual(g["a"], [idx[1], idx[2]])

    def test_refresh_appends_new_players_at_end_sorted_by_name(self):
        rows0, prompts0, idx = self._published(pids=(4, 1))  # players 2 ("Bench Guy") is new
        rows, prompts = build.refresh(self.players, rows0, prompts0)
        self.assertEqual([r[4] for r in rows], [4, 1, 2])
        self.assertEqual(len(prompts), len(prompts0))
        # the new player shows up in prompts with the appended index
        g = next(p for p in prompts if p["t"].startswith("Has a last name starting with “G”"))
        self.assertEqual(g["a"], [1, 2])

    def test_refresh_keeps_vanished_prompt_answers_by_person_id(self):
        rows0, prompts0, idx = self._published(pids=(1, 2, 4))
        gone = {"t": "Retired prompt text", "c": "team", "a": [idx[2], idx[1]]}
        rows, prompts = build.refresh(self.players, rows0, [gone] + prompts0[:2])
        self.assertEqual(len(prompts), 3)
        self.assertEqual(prompts[0], {"t": "Retired prompt text", "c": "team", "a": [idx[1], idx[2]]})

    def test_refresh_vanished_player_stays_with_zero_fame(self):
        rows0, prompts0, _ = self._published()
        ghost = ["Gone Guy", 0.9, 1990, 1995, 999]
        rows, prompts = build.refresh(self.players, rows0 + [ghost], prompts0)
        self.assertEqual(rows[-1], ["Gone Guy", 0, 1990, 1995, 999])
        self.assertEqual(len(rows), 4)
        for pr in prompts:
            self.assertNotIn(3, pr["a"])

    def test_refresh_improved_player_enters_prompt(self):
        text = "Averaged 25+ points in a season (40+ games)"
        rows0, prompts0, idx = self._published()
        self.assertEqual(next(p for p in prompts0 if p["t"] == text)["a"], [idx[1]])
        row = season(2, "2000-01", OKC, 70, 1800)  # 25.7 ppg now
        bench = self.by[2]
        bench.seasons, bench.stints = [build.Season(2000, 70, row)], [(2000, OKC, row)]
        _, prompts = build.refresh(self.players, rows0, prompts0)
        self.assertEqual(next(p for p in prompts if p["t"] == text)["a"], sorted([idx[1], idx[2]]))
        self.assertEqual(len(prompts), len(prompts0))

    def test_views_lead_fame_but_scale_stays(self):
        career = sorted(p.fame for p in self.players)
        build.compute_fame(self.players, {2: 5000, 1: 10})  # the bench guy is the one people look up
        self.assertGreater(self.by[2].fame, self.by[1].fame)
        self.assertEqual(sorted(p.fame for p in self.players), career)

    def test_no_views_is_career_only(self):
        before = {p.pid: p.fame for p in self.players}
        build.compute_fame(self.players, {})
        self.assertEqual({p.pid: p.fame for p in self.players}, before)

    def test_extend_keeps_published_days_and_prompt_order(self):
        prompts = [{"t": f"p{i}", "c": c, "a": [0]} for i, c in enumerate(["team", "college", "season", "awards", "name"] * 6)]
        schedule = build.make_schedule(prompts, days=40)
        new = [{"t": "mate", "c": "teammate", "a": [1]}, {"t": "p0", "c": "team", "a": [9]}]
        out, sched = build.extend([], prompts, schedule, new, keep_days=7)
        self.assertEqual(out[:len(prompts)], prompts)
        self.assertEqual([q["t"] for q in out[len(prompts):]], ["mate"])  # a known text is not added twice
        self.assertEqual(sched[:7], schedule[:7])
        self.assertEqual(len(sched), 40)
        self.assertIn(len(out) - 1, {i for d in sched[7:] for i in d})

    def test_every_category_has_a_group(self):
        cats = {pr["c"] for pr in build.build_prompts(self.players)}
        self.assertLessEqual(cats, set(build.GROUPS))
        self.assertLessEqual(set(build.DAY_SLOTS), set(build.GROUPS.values()))

    def test_pct_rank_ties(self):
        self.assertEqual(build.pct_rank([5, 1, 5, 3]), [5 / 6, 0.0, 5 / 6, 1 / 3])

    def test_validate_drops_small_prompts(self):
        kept, dropped = build.validate([{"t": "x", "m": self.players}])
        self.assertEqual(kept, [])
        self.assertIn("answers", dropped[0][1])

    def test_schedule_is_balanced_and_distinct(self):
        cats = ["team"] * 10 + ["college"] * 5 + ["season"] * 6 + ["awards"] * 4 + ["name"] * 3
        prompts = [{"t": str(i), "c": c} for i, c in enumerate(cats)]
        sched = build.make_schedule(prompts, days=30)
        self.assertEqual(len(sched), 30)
        for day in sched:
            self.assertEqual(len(day), 7)
            self.assertEqual(len(set(day)), 7)
            groups = [build.GROUPS[prompts[i]["c"]] for i in day]
            self.assertEqual(groups.count("team"), 2)
            self.assertEqual(groups.count("name"), 1)
        # names deck (3 prompts) cycles fully before repeating
        names = [next(i for i in d if prompts[i]["c"] == "name") for d in sched[:3]]
        self.assertEqual(len(set(names)), 3)

    def test_schedule_never_repeats_category_in_a_day(self):
        mix = {"team": 10, "team-era": 8, "season": 6, "career": 6, "college": 5,
               "draft": 5, "awards": 4, "era": 4, "name": 5}
        cats = [c for c, n in mix.items() for _ in range(n)]
        prompts = [{"t": str(i), "c": c} for i, c in enumerate(cats)]
        sched = build.make_schedule(prompts, days=60)
        self.assertEqual(len(sched), 60)
        for day in sched:
            dc = [prompts[i]["c"] for i in day]
            self.assertEqual(len(dc), len(set(dc)), dc)
            self.assertEqual(len(set(day)), 7)
            groups = [build.GROUPS[c] for c in dc]
            self.assertEqual(groups.count("team"), 2)
            self.assertEqual(groups.count("name"), 1)

    def test_schedule_deterministic(self):
        prompts = [{"t": str(i), "c": c} for i, c in enumerate(["team", "draft", "career", "era", "name", "team", "season"] * 3)]
        self.assertEqual(build.make_schedule(prompts, 5), build.make_schedule(prompts, 5))

    def test_exclude_is_never_drawn(self):
        cats = ["team"] * 40 + ["team-era"] * 20 + ["college"] * 20 + ["season"] * 20 + ["awards"] * 20 + ["name"] * 20
        prompts = [{"t": str(i), "c": c} for i, c in enumerate(cats)]
        banned = set(range(0, 140, 2))
        sched = build.make_schedule(prompts, days=40, exclude=banned)
        self.assertTrue(banned.isdisjoint({i for d in sched for i in d}))
        # excluded prompts are also kept out of the fallback branch (a group with nothing left)
        tiny = [{"t": str(i), "c": c} for i, c in enumerate(["team"] * 14 + ["name"] * 2)]
        sched = build.make_schedule(tiny, days=10, exclude={14})
        self.assertNotIn(14, {i for d in sched for i in d})
        with self.assertRaises(ValueError):
            build.make_schedule(tiny, days=1, exclude=set(range(14)))

    def test_exclude_default_is_byte_identical(self):
        cats = ["team", "team-era", "college", "season", "awards", "name"] * 12
        prompts = [{"t": str(i), "c": c} for i, c in enumerate(cats)]
        self.assertEqual(build.make_schedule(prompts, 30), build.make_schedule(prompts, 30, exclude=None))
        self.assertEqual(build.make_schedule(prompts, 30), build.make_schedule(prompts, 30, exclude=set()))

    def _deck_prompts(self):
        mix = {"team": 30, "team-era": 30, "two-teams": 30, "team-season": 30, "draft-team": 30,
               "college": 40, "draft": 40, "season": 70, "career": 70, "awards": 70, "era": 70, "name": 70}
        cats = [c for c, n in mix.items() for _ in range(n)]
        return [{"t": str(i), "c": c} for i, c in enumerate(cats)]

    def test_preseason_shape_distinct_and_clear_of_schedule(self):
        prompts = self._deck_prompts()
        sched = build.make_schedule(prompts)
        pre = build.make_preseason(prompts, sched)
        self.assertEqual(len(pre), 30)
        self.assertTrue(all(len(d) == 7 and len(set(d)) == 7 for d in pre))
        for d in pre:
            cats = [prompts[i]["c"] for i in d]
            self.assertEqual(len(cats), len(set(cats)), cats)
        # every group here is big enough, so the whole pack stays clear of days 1-30
        first_month = {i for d in sched[:30] for i in d}
        self.assertTrue(first_month.isdisjoint({i for d in pre for i in d}))
        self.assertEqual(pre, build.make_preseason(prompts, sched))

    def test_preseason_small_groups_may_reuse_first_month(self):
        # 'awards' (history) has too few prompts to stay clear of days 1-30, so it deals
        # normally instead of forcing same-category days; big groups still stay clear.
        mix = {"team": 60, "team-era": 60, "college": 40, "draft": 40, "season": 40, "career": 40,
               "awards": 12, "name": 70}
        prompts = [{"t": str(i), "c": c} for i, c in enumerate(c for c, n in mix.items() for _ in range(n))]
        sched = build.make_schedule(prompts)
        pre = build.make_preseason(prompts, sched)
        first_month = {i for d in sched[:30] for i in d}
        team = [i for d in pre for i in d if build.GROUPS[prompts[i]["c"]] == "team"]
        self.assertTrue(first_month.isdisjoint(team))
        for d in pre:
            self.assertEqual(len({prompts[i]["c"] for i in d}), 7)

    def test_preseason_does_not_change_schedule(self):
        prompts = self._deck_prompts()
        before = build.make_schedule(prompts)
        build.make_preseason(prompts, before)
        self.assertEqual(before, build.make_schedule(prompts))


if __name__ == "__main__":
    unittest.main()
