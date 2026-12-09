"""Crossover: a daily 3x3 grid. Each square needs a player who fits its row AND its column.

Reads only site/data (prompts.json + players.json), so it runs anywhere, CI included.
The schedule stores each grid's six criteria by prompt TEXT plus a short header label.
The site intersects the criteria's answer sets at runtime, so players who qualify later
are accepted; the generator guarantees every grid is fillable when it is written.

Usage:  python pipeline/crossover.py            # write the schedule if missing
        python pipeline/crossover.py --check    # verify the saved schedule still resolves
"""
from __future__ import annotations

import json
import random
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "site" / "data"

DAYS = 730
PRESEASON = 30
SEED = 23
PRESEASON_SEED = 2027
MIN_CELL = 4           # at least this many valid players per square
STAR_FAME = 0.5        # ...and at least one of them reasonably well known
TEAM_CATS = {"team"}
SIDE_CATS = {"awards", "season", "career", "draft", "college", "era"}  # atomic criteria only

SHORT = {
    # awards
    "Made an All-Star team": "All-Star",
    "Won an NBA championship": "NBA champ",
    "Won 3+ NBA championships": "3+ titles",
    "Made an All-Defensive team": "All-Defense",
    "Made an All-Rookie team": "All-Rookie",
    "Won Rookie of the Year": "Rookie of the Year",
    "Won Most Improved Player": "Most Improved",
    "Won Defensive Player of the Year": "Def. Player of Year",
    "Won an Olympic gold medal": "Olympic gold",
    "Was named NBA Player of the Week at least once": "Player of the Week",
    "Won a title but never made an All-Star team": "Title, no All-Star",
    # season
    "Averaged 25+ points in a season (40+ games)": "25+ PPG season",
    "Averaged 20+ points in a season (40+ games)": "20+ PPG season",
    "Averaged 10+ rebounds in a season (40+ games)": "10+ RPG season",
    "Averaged 12+ rebounds in a season (40+ games)": "12+ RPG season",
    "Averaged 8+ assists in a season (40+ games)": "8+ APG season",
    "Averaged 2+ blocks in a season (40+ games)": "2+ BPG season",
    "Averaged 2+ steals in a season (40+ games)": "2+ SPG season",
    "Made 200+ threes in a season": "200+ threes season",
    "Made 150+ threes in a season": "150+ threes season",
    "Shot 90%+ from the line in a season (200+ attempts)": "90% FT season",
    "Started every game he played in a season (60+ games)": "Started every game",
    "Averaged a double-double in points and rebounds for a season (40+ games)": "Pts-reb double-double",
    "Averaged a double-double in points and assists for a season (40+ games)": "Pts-ast double-double",
    "Averaged 36+ minutes in a season (40+ games)": "36+ MPG season",
    # career
    "Played 15+ NBA seasons": "15+ seasons",
    "Played 12+ NBA seasons": "12+ seasons",
    "Played 1,000+ career games": "1,000+ games",
    "Scored 15,000+ career points": "15,000+ points",
    "Grabbed 10,000+ career rebounds": "10,000+ rebounds",
    "Dished 5,000+ career assists": "5,000+ assists",
    "Made 1,000+ career threes": "1,000+ threes",
    "Blocked 1,000+ career shots": "1,000+ blocks",
    "Recorded 1,500+ career steals": "1,500+ steals",
    "Spent his whole career (5+ seasons) with one franchise": "One-team career",
    "Played in the NBA in three different decades": "Three decades",
    "Played in the NBA after turning 38": "Played at 38+",
    "Played in the NBA as a teenager (age 19 or younger)": "Played as a teen",
    # draft
    "Was a No. 1 overall draft pick": "No. 1 pick",
    "Was a top-3 draft pick": "Top-3 pick",
    "Was a top-10 draft pick": "Top-10 pick",
    "Was a second-round draft pick (since 1989, when the draft went to 2 rounds)": "2nd-round pick",
    "Went undrafted and debuted in 1990 or later": "Undrafted",
    "Was drafted from a pro club outside the NCAA (overseas, G League, etc.)": "Drafted from pro club",
}


def short_label(prompt: dict) -> str:
    t, c = prompt["t"], prompt["c"]
    if t in SHORT:
        return SHORT[t]
    if c == "team":
        name = re.sub(r"^Played for the ", "", t)
        name = re.sub(r"\s*\(.*\)$", "", name)
        return name.split()[-1] if not name.endswith("Trail Blazers") else "Trail Blazers"
    if c == "college":
        return re.sub(r"^Went to college at ", "", t)
    if c == "era":
        return re.sub(r"^Played in the NBA in the ", "", t)
    m = re.match(r"^Was a first-round pick in the (\d{4}s)$", t)
    if m:
        return f"1st-rounder, {m.group(1)}"
    raise KeyError(f"no short label for: {t}")


def load(out: Path = OUT) -> tuple[list[dict], list[list]]:
    return (json.loads((out / "prompts.json").read_text()),
            json.loads((out / "players.json").read_text()))


def answer_sets(prompts: list[dict], players: list[list]) -> dict[str, set[int]]:
    """prompt text -> set of player ids (prompts.json stores row positions, which shift)."""
    return {p["t"]: {players[i][4] for i in p["a"]} for p in prompts}


def matchable(cells: list[set[int]]) -> bool:
    """Can every square get a different player? (bipartite matching, Kuhn's algorithm)"""
    owner: dict[int, int] = {}

    def place(ci: int, seen: set[int]) -> bool:
        for pid in cells[ci]:
            if pid in seen:
                continue
            seen.add(pid)
            if pid not in owner or place(owner[pid], seen):
                owner[pid] = ci
                return True
        return False

    return all(place(ci, set()) for ci in range(len(cells)))


def cell_ok(a: set[int], b: set[int], fame: dict[int, float]) -> bool:
    both = a & b
    if len(both) < MIN_CELL or len(both) == min(len(a), len(b)):  # too thin, or one criterion implies the other
        return False
    return any(fame.get(i, 0) >= STAR_FAME for i in both)


def make_grid(rng: random.Random, teams: list[dict], sides: list[dict],
              sets: dict[str, set[int]], fame: dict[int, float], tries: int = 4000) -> dict | None:
    for _ in range(tries):
        n_side = rng.choice((1, 2, 3))           # how many non-team columns
        rows = rng.sample(teams, 3)
        rest = [t for t in teams if t not in rows]
        side: list[dict] = []
        cats: set[str] = set()
        for p in rng.sample(sides, len(sides)):
            if p["c"] not in cats:
                side.append(p)
                cats.add(p["c"])
            if len(side) == n_side:
                break
        cols = rng.sample(rest, 3 - n_side) + side
        rng.shuffle(cols)
        if rng.random() < 0.5:                   # half the time the side criteria run down the rows
            rows, cols = cols, rows
        cells = [sets[r["t"]] & sets[c["t"]] for r in rows for c in cols]
        if all(cell_ok(sets[r["t"]], sets[c["t"]], fame) for r in rows for c in cols) and matchable(cells):
            return {"rows": [[r["t"], short_label(r)] for r in rows],
                    "cols": [[c["t"], short_label(c)] for c in cols]}
    return None


def make_schedule(prompts: list[dict], players: list[list], days: int = DAYS,
                  preseason: int = PRESEASON) -> dict:
    sets = answer_sets(prompts, players)
    fame = {r[4]: r[1] for r in players}
    teams = sorted((p for p in prompts if p["c"] in TEAM_CATS), key=lambda p: p["t"])
    sides = sorted((p for p in prompts if p["c"] in SIDE_CATS), key=lambda p: p["t"])

    def run(n: int, seed: int, avoid: set[str]) -> list[dict]:
        rng = random.Random(seed)
        out, seen = [], set(avoid)
        while len(out) < n:
            g = make_grid(rng, teams, sides, sets, fame)
            if g is None:
                raise RuntimeError("could not build a grid; criteria too thin")
            key = json.dumps(g, sort_keys=True)
            if key in seen:
                continue
            seen.add(key)
            out.append(g)
        return out

    d = run(days, SEED, set())
    pre = run(preseason, PRESEASON_SEED, {json.dumps(g, sort_keys=True) for g in d})
    return pack(d, pre)


def pack(days: list[dict], pre: list[dict]) -> dict:
    """Each criterion once in `criteria` ([text, short]); a grid is 6 indexes: 3 rows then 3 cols."""
    crit: list[list[str]] = []
    pos: dict[str, int] = {}

    def ix(item: list[str]) -> int:
        if item[0] not in pos:
            pos[item[0]] = len(crit)
            crit.append(item)
        return pos[item[0]]

    flat = lambda g: [ix(i) for i in g["rows"] + g["cols"]]
    packed_days = [flat(g) for g in days]
    packed_pre = [flat(g) for g in pre]
    return {"criteria": crit, "days": packed_days, "preseason": packed_pre}


def unpack(schedule: dict, kind: str, n: int) -> dict:
    g = [schedule["criteria"][i] for i in schedule[kind][n - 1]]
    return {"rows": g[:3], "cols": g[3:]}


def check(schedule: dict, prompts: list[dict], players: list[list]) -> list[str]:
    """Problems with a saved schedule against today's data (empty list = fine)."""
    sets = answer_sets(prompts, players)
    probs = []
    for kind in ("days", "preseason"):
        for n in range(1, len(schedule[kind]) + 1):
            g = unpack(schedule, kind, n)
            texts = [t for t, _ in g["rows"] + g["cols"]]
            missing = [t for t in texts if t not in sets]
            if missing:
                probs.append(f"{kind} {n}: missing prompt {missing[0]!r}")
                continue
            cells = [sets[r] & sets[c] for r, _ in g["rows"] for c, _ in g["cols"]]
            if not matchable(cells):
                probs.append(f"{kind} {n}: grid no longer fillable")
    return probs


def dumps(obj) -> str:
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False)


def main(argv: list[str]) -> int:
    prompts, players = load()
    path = OUT / "crossover-schedule.json"
    if "--check" in argv:
        probs = check(json.loads(path.read_text()), prompts, players)
        print("\n".join(probs) or "crossover schedule OK")
        return 1 if probs else 0
    if path.exists():
        probs = check(json.loads(path.read_text()), prompts, players)
        print(f"crossover: schedule kept{'; PROBLEMS: ' + '; '.join(probs[:3]) if probs else ''}")
        return 1 if probs else 0
    sched = make_schedule(prompts, players)
    path.write_text(dumps(sched) + "\n", encoding="utf-8")
    print(f"crossover: wrote {len(sched['days'])} days + {len(sched['preseason'])} preseason")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
