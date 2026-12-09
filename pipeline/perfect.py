"""Perfect Season: every draftable player-season, plus a win model fitted to real teams.

  python pipeline/perfect.py            # write site/data/perfect-pool.json
  python pipeline/perfect.py --report   # also print how well the model predicts real records

Needs numpy (.venv). Run by hand once a year when a season ends, NOT nightly: the pool holds
completed seasons only, so a day's spins and everyone's record for it never change.

A player's row for a spin (franchise + decade) is his best season there. Stats are scaled to
that season's league average, so 1962's pace doesn't make everyone Superman.
"""
import argparse
import json
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402

THROUGH = 2025  # last completed season (start year)
DECADES = range(1960, 2030, 10)
MIN_MPG, MIN_GP_SHARE = 12, 0.4
MIN_POOL, MIN_AT_POS = 15, 3
REF = {"PTS": 105, "REB": 43, "AST": 23, "STL": 7.8, "BLK": 5}  # league-average team, per game
CATS = [("sco", "Scoring"), ("eff", "Shooting"), ("ply", "Playmaking"), ("reb", "Rebounding"), ("def", "Defense")]
FLOOR = np.array([0.15, 0.10, 0.12, 0.10, 0.15])  # every category must matter, even if real teams can't show it
ALL_DEF = 1.6  # an All-Defensive season, in steals+blocks per game

# What the team was called for most of that decade, when it isn't today's name.
ERA_NAMES = {
    ("Oklahoma City Thunder", 1960, 2000): "Seattle SuperSonics", ("Washington Wizards", 1960, 1970): "Baltimore Bullets",
    ("Washington Wizards", 1970, 2000): "Washington Bullets", ("Brooklyn Nets", 1970, 2010): "New Jersey Nets",
    ("Sacramento Kings", 1960, 1970): "Cincinnati Royals", ("Sacramento Kings", 1970, 1980): "Kansas City Kings",
    ("LA Clippers", 1970, 1980): "Buffalo Braves", ("Utah Jazz", 1970, 1980): "New Orleans Jazz",
    ("Golden State Warriors", 1960, 1970): "San Francisco Warriors", ("Houston Rockets", 1960, 1970): "San Diego Rockets",
    ("Atlanta Hawks", 1960, 1970): "St. Louis Hawks", ("Memphis Grizzlies", 1990, 2000): "Vancouver Grizzlies",
    ("Charlotte Hornets", 2000, 2010): "Charlotte Bobcats", ("New Orleans Pelicans", 2000, 2010): "New Orleans Hornets",
}


def era_name(tid, dec):
    name = build.FRANCHISES[tid][0]
    for (n, a, b), old in ERA_NAMES.items():
        if n == name and a <= dec < b:
            return old
    return name


def n(v):
    return float(v or 0)


def eligible(pos, height):
    """Lineup spots from the listed position; a few old-timers have none, so go by height."""
    if pos:
        return "".join(c for c in "GFC" if c in pos)
    return "G" if height < 77 else "F" if height < 82 else "C"


class League:
    def __init__(self, players):
        self.tot = defaultdict(lambda: defaultdict(float))
        self.gp = defaultdict(int)  # (team, year) -> team games, taken as the most any player played
        for p in players:
            for y, t, r in p.stints:
                self.gp[t, y] = max(self.gp[t, y], int(n(r["GP"])))
                for k in (*REF, "FGA", "FTA"):
                    self.tot[y][k] += n(r[k])
        self.games = defaultdict(int)
        for (_, y), g in self.gp.items():
            self.games[y] += g

    def avg(self, y, k):
        return self.tot[y][k] / self.games[y]

    def ts(self, y):
        L = self.tot[y]
        return L["PTS"] / (2 * (L["FGA"] + 0.44 * L["FTA"]))


def line(r, y, lg, all_def):
    """Per-game line scaled to a league-average season: pts, eff, ast, reb, stl, blk (None if untracked)."""
    gp = n(r["GP"])
    o = {k: n(r[k]) / gp * REF[k] / lg.avg(y, k) if lg.avg(y, k) > 1 and r[k] is not None else None for k in REF}
    shots = (n(r["FGA"]) + 0.44 * n(r["FTA"])) / gp
    ts = n(r["PTS"]) / (2 * shots * gp) if shots else lg.ts(y)
    o["EFF"] = 2 * shots * (ts - lg.ts(y)) * REF["PTS"] / lg.avg(y, "PTS")  # points an average shooter wouldn't have
    o["AD"] = float(all_def)
    return o


def features(o, p_info, imput):
    stl, blk = o["STL"], o["BLK"]
    if stl is None or blk is None:  # not tracked before 1973-74: estimate from rebounds, assists and size
        x = imput["x"](o, p_info)
        stl, blk = max(0.2, float(x @ imput["stl"])), max(0.05, float(x @ imput["blk"]))
    return np.array([o["PTS"] or 0, o["EFF"], o["AST"] or 0, o["REB"] or 0, stl + blk + ALL_DEF * o["AD"]])


def fit_imputer(rows):
    def x(o, info):
        pos, h = info
        return np.array([1, o["REB"] or 0, o["AST"] or 0, (h - 78), "C" in pos, "G" in pos], float)
    A = np.array([x(o, i) for o, i in rows])
    solve = lambda k: np.linalg.lstsq(A, np.array([o[k] for o, _ in rows]), rcond=None)[0]
    return {"x": x, "stl": solve("STL"), "blk": solve("BLK")}


def fit_model(teams):
    """Logit(win%) ~ the five categories of a team's five most-used players, ridge with a floor."""
    X = np.array([t[0] for t in teams])
    y = np.array([np.log((w + 2) / (l + 2)) for _, w, l in teams])
    mean, sd = X.mean(0), X.std(0)
    Z = (X - mean) / sd
    free = list(range(5))
    beta = np.zeros(5)
    while True:  # pin anything under its floor, refit the rest
        pinned = [i for i in range(5) if i not in free]
        resid = y - y.mean() - Z[:, pinned] @ FLOOR[pinned]
        B = Z[:, free]
        beta = FLOOR.copy()
        beta[free] = np.linalg.solve(B.T @ B + 5 * np.eye(len(free)), B.T @ resid)
        low = [i for i in free if beta[i] < FLOOR[i]]
        if not low:
            return mean, sd, beta, float(y.mean())
        free = [i for i in free if i not in low]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--report", action="store_true")
    args = ap.parse_args()
    raw = build.RAW
    players = build.load_players()
    info = {int(k): (eligible(v[0], v[1]), v[1]) for k, v in json.loads((raw / "positions.json").read_text()).items()}
    record = {(t, y): (w, l) for t, y, w, l, _ in json.loads((raw / "team-seasons.json").read_text())}
    lg = League(players)

    lines, by_team, train = {}, defaultdict(list), []
    for p in players:
        ad = {int(a["SEASON"][:4]) for a in p.awards if a["DESCRIPTION"] == "All-Defensive Team"}
        for y, t, r in p.stints:
            if not 1959 <= y <= THROUGH or not n(r["GP"]) or p.pid not in info:
                continue
            o = line(r, y, lg, y in ad)
            lines[p.pid, y, t] = o
            by_team[t, y].append((n(r["MIN"]), p.pid))
            if 1973 <= y <= 1985 and o["STL"] is not None and o["BLK"] is not None and n(r["MIN"]) / n(r["GP"]) >= MIN_MPG:
                train.append((o, info[p.pid]))
    imput = fit_imputer(train)

    def team_x(t, y):
        top = [pid for _, pid in sorted(by_team[t, y], reverse=True)[:5]]
        return np.sum([features(lines[pid, y, t], info[pid], imput) for pid in top], 0)

    def sample(lo, hi):
        return [(team_x(t, y), *record[t, y], t, y) for (t, y) in by_team if lo <= y <= hi and (t, y) in record]

    fit_on = sample(1976, THROUGH)
    mean, sd, beta, b0 = fit_model([s[:3] for s in fit_on])
    if args.report:
        pred = lambda x, g: g / (1 + np.exp(-(b0 + ((x - mean) / sd) @ beta)))
        print("weights", dict(zip([c for c, _ in CATS], beta.round(3))), "intercept", round(b0, 3))
        print("real-team mean", mean.round(1), "sd", sd.round(1))
        for lab, ss in (("fit 1976+", fit_on), ("unseen 1959-75", sample(1959, 1975))):
            e = [pred(x, w + l) - w for x, w, l, _, _ in ss]
            print(lab, len(ss), "teams; mean miss", round(float(np.mean(np.abs(e))), 1), "bias", round(float(np.mean(e)), 1))
        for t, y in ((1610612741, 1995), (1610612744, 2015), (1610612755, 1966), (1610612747, 1971), (1610612738, 1985), (1610612755, 1972)):
            print(y, build.FRANCHISES[t][0], record[t, y], round(float(pred(team_x(t, y), 82)), 1))

    # ---- the pool
    rows, spins, seen = [], {}, {}
    for tid in build.FRANCHISES:
        for dec in DECADES:
            idx = []
            for p in players:
                best = None
                for y, t, r in p.stints:
                    if t != tid or dec not in build.decades(y) or (p.pid, y, t) not in lines:
                        continue
                    gp = n(r["GP"])
                    if gp < MIN_GP_SHARE * lg.gp[t, y] or n(r["MIN"]) / gp < MIN_MPG:
                        continue
                    z = (features(lines[p.pid, y, t], info[p.pid], imput) - mean / 5) / sd
                    v = float(z @ beta)
                    if best is None or v > best[0]:
                        best = (v, y, r, z)
                if best is None:
                    continue
                _, y, r, z = best
                key = (p.pid, y, tid)
                if key not in seen:
                    gp = n(r["GP"])
                    pg = lambda k: None if r[k] is None else round(n(r[k]) / gp, 1)
                    seen[key] = len(rows)
                    rows.append([p.pid, p.name, info[p.pid][0], r["TEAM_ABBREVIATION"], y, int(gp),
                                 pg("PTS"), pg("REB"), pg("AST"), pg("STL"), pg("BLK"), [round(float(v), 2) for v in z]])
                idx.append(seen[key])
            at = lambda c: sum(c in rows[i][2] for i in idx)
            if len(idx) >= MIN_POOL and min(map(at, "GFC")) >= MIN_AT_POS:
                idx.sort(key=lambda i: (-(rows[i][6] or 0), rows[i][1]))
                spins[f"{tid}-{dec}"] = {"team": era_name(tid, dec), "decade": dec, "rows": idx}
    out = {
        "through": THROUGH,
        "model": {"b0": round(b0, 4), "cats": [{"key": k, "label": lab, "w": round(float(w), 4)} for (k, lab), w in zip(CATS, beta)]},
        "fields": ["id", "name", "pos", "team", "year", "gp", "pts", "reb", "ast", "stl", "blk", "z"],
        "rows": rows, "spins": spins,
    }
    (build.OUT / "perfect-pool.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"perfect season: {len(rows)} player-seasons, {len(spins)} spins")


if __name__ == "__main__":
    main()
