"""Squads: 16 players, 4 hidden groups of 4. Find what links each group.

Reads only site/data (prompts.json + players.json), so it runs anywhere, CI included.

The rule that makes a puzzle fair: every one of the 16 players fits EXACTLY ONE of the day's
four criteria (checked against each criterion's full answer set). So there is one solution.

Active players' records change (trades, titles, awards), so a future day can go stale and
let a player fit a second group. Every run re-checks the days that have not gone live yet
and redraws any that broke. Days already live are never touched.

Usage:  python pipeline/squads.py            # create, or re-check and repair future days
        python pipeline/squads.py --check    # report problems only
"""
from __future__ import annotations

import collections
import json
import random
import re
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "site" / "data"

DAYS = 730
PRESEASON = 30
SEED = 31
LAUNCH = date(2026, 12, 9)       # #1 for every Deep Bench game
MIN_POOL = 6                     # a group needs some choice beyond its 4 tiles

# criterion text -> difficulty class (1 = most familiar link, 4 = trickiest)
NARROW = {
    "awards": {"Won Rookie of the Year", "Won Most Improved Player", "Won Defensive Player of the Year",
               "Won an Olympic gold medal", "Won 3+ NBA championships"},
    "career": {"Made 1,000+ career threes", "Blocked 1,000+ career shots", "Grabbed 10,000+ career rebounds",
               "Dished 5,000+ career assists", "Recorded 1,500+ career steals",
               "Spent his whole career (5+ seasons) with one franchise",
               "Played in the NBA in three different decades", "Played in the NBA after turning 38",
               "Played in the NBA as a teenager (age 19 or younger)"},
    "season": {"Averaged 25+ points in a season (40+ games)", "Averaged 12+ rebounds in a season (40+ games)",
               "Averaged 8+ assists in a season (40+ games)", "Averaged 2+ blocks in a season (40+ games)",
               "Averaged 2+ steals in a season (40+ games)", "Made 200+ threes in a season",
               "Shot 90%+ from the line in a season (200+ attempts)",
               "Averaged a double-double in points and assists for a season (40+ games)"},
    "draft": {"Was a No. 1 overall draft pick", "Was a second-round draft pick (since 1989, when the draft went to 2 rounds)",
              "Went undrafted and debuted in 1990 or later",
              "Was drafted from a pro club outside the NCAA (overseas, G League, etc.)"},
}
CLASS = {"team": 1, "college": 2, "titles": 2, "draft": 3, "awards": 3, "career": 3, "season": 4, "name": 4}


def usable(p: dict) -> bool:
    c, t = p["c"], p["t"]
    if c in ("team", "college", "titles"):
        return True
    if c == "name":
        return t.startswith("Has the first name")
    return t in NARROW.get(c, set())


def label(t: str) -> str:
    """Readable group title shown when a group is found."""
    t = re.sub(r"\s*\(incl\. [^)]*\)", "", t)
    t = t.replace("Has the first name “", "First name “")
    return t


def recognizable(row: list) -> bool:
    """Tiles must be names a fan can place: recent regulars, 80s stars, or all-time legends."""
    _, fame, _, last, _ = row
    return (last >= 1992 and fame >= 0.5) or (last >= 1985 and fame >= 0.65) or fame >= 0.8


def load(out: Path = OUT) -> tuple[list[dict], list[list]]:
    return (json.loads((out / "prompts.json").read_text()),
            json.loads((out / "players.json").read_text()))


class Data:
    def __init__(self, prompts: list[dict], players: list[list]):
        self.sets = {p["t"]: {players[i][4] for i in p["a"]} for p in prompts}
        self.cat = {p["t"]: p["c"] for p in prompts}
        names = collections.Counter(r[0] for r in players)
        self.fame = {r[4]: r[1] for r in players}
        self.eligible = {r[4] for r in players if recognizable(r) and names[r[0]] == 1}
        self.crits = sorted(p["t"] for p in prompts if usable(p))


def valid(groups: list[tuple[str, list[int]]], d: Data) -> bool:
    """Each tile fits exactly its own group's criterion among the four; 16 distinct tiles."""
    tiles = [i for _, ids in groups for i in ids]
    if len(tiles) != 16 or len(set(tiles)) != 16:
        return False
    for t, ids in groups:
        for pid in ids:
            fits = [u for u, _ in groups if u in d.sets and pid in d.sets[u]]
            if fits != [t]:
                return False
    return True


def make_day(rng: random.Random, d: Data, tries: int = 3000) -> list[list] | None:
    for _ in range(tries):
        picks = rng.sample(d.crits, 4)
        cats = collections.Counter(d.cat[t] for t in picks)
        if cats["name"] > 1 or max(cats.values()) > 2:
            continue
        groups = []
        for t in picks:
            others = set().union(*(d.sets[u] for u in picks if u != t))
            pool = sorted((d.sets[t] - others) & d.eligible)
            if len(pool) < MIN_POOL:
                break
            groups.append((t, rng.sample(pool, 4)))
        if len(groups) != 4 or not valid(groups, d):
            continue
        # difficulty: by class, then by how famous the four players are (more famous = easier)
        ranked = sorted(groups, key=lambda g: (CLASS[d.cat[g[0]]], -sum(d.fame[i] for i in g[1])))
        return [[t, lvl + 1, sorted(ids)] for lvl, (t, ids) in enumerate(ranked)]
    return None


def day_seed(kind: str, n: int, attempt: int) -> int:
    return SEED * 1_000_003 + (0 if kind == "days" else 500_000) + n * 101 + attempt


def build_one(kind: str, n: int, d: Data, start: int = 0) -> tuple[list[list], int]:
    for attempt in range(start, start + 50):
        g = make_day(random.Random(day_seed(kind, n, attempt)), d)
        if g:
            return g, attempt
    raise RuntimeError(f"could not build squads {kind} {n}")


def pack(days: list[list[list]], pre: list[list[list]]) -> dict:
    """Criterion text stored once in `criteria` ([text, label]); a group is [criterionIndex, level, id, id, id, id]."""
    crit: list[list[str]] = []
    pos: dict[str, int] = {}

    def g(group: list) -> list[int]:
        t, lvl, ids = group
        if t not in pos:
            pos[t] = len(crit)
            crit.append([t, label(t)])
        return [pos[t], lvl, *ids]

    return {"criteria": crit, "days": [[g(x) for x in day] for day in days],
            "preseason": [[g(x) for x in day] for day in pre]}


def unpack_day(schedule: dict, kind: str, n: int) -> list[list]:
    return [[schedule["criteria"][x[0]][0], x[1], x[2:]] for x in schedule[kind][n - 1]]


def make_schedule(prompts: list[dict], players: list[list], days: int = DAYS, preseason: int = PRESEASON) -> dict:
    d = Data(prompts, players)
    return pack([build_one("days", n, d)[0] for n in range(1, days + 1)],
                [build_one("preseason", n, d)[0] for n in range(1, preseason + 1)])


def live_days(today: date) -> int:
    """Days anyone can have played: tomorrow's board is already up east of here."""
    return max(0, (today - LAUNCH).days + 2)


def problems(schedule: dict, d: Data, kind: str) -> list[int]:
    bad = []
    for n in range(1, len(schedule[kind]) + 1):
        groups = [(t, ids) for t, _, ids in unpack_day(schedule, kind, n)]
        if (any(t not in d.sets for t, _ in groups) or not valid(groups, d)
                or not all(i in d.eligible for _, ids in groups for i in ids)):  # fame moved: a tile nobody knows
            bad.append(n)
    return bad


def repair(schedule: dict, prompts: list[dict], players: list[list], today: date) -> tuple[dict, list[str]]:
    """Redraw broken days that have not gone live. Preseason is all live (it opened at launch)."""
    d = Data(prompts, players)
    days = [unpack_day(schedule, "days", n) for n in range(1, len(schedule["days"]) + 1)]
    pre = [unpack_day(schedule, "preseason", n) for n in range(1, len(schedule["preseason"]) + 1)]
    live = live_days(today)
    fixed, stuck = [], []
    for n in problems(schedule, d, "days"):
        if n <= live:
            stuck.append(f"day {n} (already live)")
            continue
        days[n - 1], _ = build_one("days", n, d, start=100)
        fixed.append(n)
    stuck += [f"preseason {n} (already live)" for n in problems(schedule, d, "preseason")]
    notes = ([f"redrew future days {fixed}"] if fixed else []) + ([f"stale but kept: {stuck}"] if stuck else [])
    return pack(days, pre), notes


def dumps(obj) -> str:
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False)


def main(argv: list[str]) -> int:
    prompts, players = load()
    path = OUT / "squads-schedule.json"
    if not path.exists():
        s = make_schedule(prompts, players)
        path.write_text(dumps(s) + "\n", encoding="utf-8")
        print(f"squads: wrote {len(s['days'])} days + {len(s['preseason'])} preseason")
        return 0
    old = json.loads(path.read_text())
    if "--check" in argv:
        d = Data(prompts, players)
        bad = {k: problems(old, d, k) for k in ("days", "preseason")}
        print(f"squads: stale days {bad['days']}, preseason {bad['preseason']}" if any(bad.values()) else "squads schedule OK")
        return 0
    new, notes = repair(old, prompts, players, date.today())
    if new != old:
        path.write_text(dumps(new) + "\n", encoding="utf-8")
    print("squads: " + ("; ".join(notes) if notes else "schedule OK"))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
