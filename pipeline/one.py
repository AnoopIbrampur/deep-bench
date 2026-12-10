"""One of One: a year of five-player days.

The day gives you a player; you name a category he fits. This script only picks who shows up
(prompts.json holds who fits what, and the page works the counts out itself).

Pool: the most looked-up players (lookups.py, weighted by career like starting.py) who fit at least
MIN_FACTS usable facts, so there is always something to say about them. The first STARS are the
famous ones; each day has two of them and three from the rest.

  python3 pipeline/one.py            # writes site/data/one.json only if it is missing
  python3 pipeline/one.py --fresh    # new schedule (only before release; days are frozen after)

site/data/one.json: {days: [365 lists of 5 player ids], preseason: [30 lists of 5]}
Not part of the nightly refresh: a published day never changes.
"""
import json
import random
import sys
import unicodedata
import re
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402

OUT = build.OUT / "one.json"
DAYS, PRESEASON, SEED = 365, 30, 11
POOL, STARS, MIN_FACTS = 300, 75, 18
SKIP = {"name", "two-teams"}
# Gaps are asked of the plan, which has the preseason sets in it; the published days are
# a few entries shorter between two plays, so the plan asks for a little more than the promise.
STAR_GAP, REST_GAP = 30, 58
TABLOID = {"Kris Humphries", "Tristan Thompson", "Iman Shumpert"}
SUFFIXES = {"jr", "sr", "ii", "iii", "iv", "v"}
ORDER = ("star", "rest", "rest", "star", "rest")


def norm(name):
    s = unicodedata.normalize("NFD", name)
    s = "".join(ch for ch in s if not unicodedata.combining(ch)).lower()
    s = re.sub(r"[.'’`]", "", s)
    return " ".join(w for w in re.sub(r"[^a-z0-9]+", " ", s).split() if w not in SUFFIXES)


def pool():
    rows = json.loads((build.OUT / "players.json").read_text())
    prompts = json.loads((build.OUT / "prompts.json").read_text())
    facts = [0] * len(rows)
    for p in prompts:
        if p["c"] in SKIP:
            continue
        for i in p["a"]:
            facts[i] += 1
    looked = {int(k): v for k, v in json.loads((build.RAW / "lookups.json").read_text()).items()}
    rank = []
    for i, (name, fame, _from, _to, pid) in enumerate(rows):
        v = looked.get(pid, 0) * (0.2 if name in TABLOID else 1) * fame ** 2
        if facts[i] >= MIN_FACTS and v > 0:
            rank.append((-v, name, pid))
    rank.sort()
    return [(pid, name) for _, name, pid in rank[:POOL]]


def main():
    if OUT.exists() and "--fresh" not in sys.argv:
        print("one of one: schedule already published; keeping it (use --fresh before release)")
        return
    players = pool()
    assert len(players) == POOL, f"only {len(players)} players have enough facts"
    names = {pid: norm(n) for pid, n in players}
    stars, rest = [pid for pid, _ in players[:STARS]], [pid for pid, _ in players[STARS:]]
    rng = random.Random(SEED)
    last = {}
    plan = []
    for day in range(DAYS + PRESEASON):
        picked, seen, taken = {}, set(), set()
        for slot, kind in enumerate(ORDER):
            group, gap = (stars, STAR_GAP) if kind == "star" else (rest, REST_GAP)
            ok = [p for p in group if p not in taken and names[p] not in seen and day - last.get(p, -10**6) >= gap]
            assert ok, f"day {day}: nobody left for slot {slot}"
            # least recently used first; a little noise keeps the order from becoming a loop
            pid = min(ok, key=lambda p: (last.get(p, -1000) + rng.random() * 12, p))
            picked[slot] = pid
            taken.add(pid)
            seen.add(names[pid])
        for pid in picked.values():
            last[pid] = day
        plan.append([picked[s] for s in range(5)])
    step = len(plan) // PRESEASON
    pre = [plan[k * step + step - 1] for k in range(PRESEASON)]
    days = [d for k, d in enumerate(plan) if not (k % step == step - 1 and k // step < PRESEASON)]
    assert len(days) == DAYS
    for group, gap, label in ((set(stars), 25, "star"), (set(rest), 50, "rest")):
        at = {}
        for n, d in enumerate(days):
            for pid in d:
                if pid in group:
                    assert pid not in at or n - at[pid] >= gap, f"{label} {pid} repeats within {gap} days"
                    at[pid] = n
    OUT.write_text(json.dumps({"days": days, "preseason": pre}, separators=(",", ":")) + "\n")
    print(f"one of one: {len(days)} days, {len(pre)} preseason, pool {len(players)}")


if __name__ == "__main__":
    main()
