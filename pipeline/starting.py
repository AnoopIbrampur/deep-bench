"""Starting Five: name the five most famous players who fit a prompt.

Fame here is how often people look a player up on Wikipedia (lookups.py), weighted by his career
(build.py's fame score) so a viral rookie or a reality-TV name doesn't outrank an All-Star.
A prompt is used only if its fifth player is well known and clearly ahead of its sixth.

  python3 pipeline/starting.py            # refresh who fits; keep every day as it is (nightly)
  python3 pipeline/starting.py --fresh    # new schedule (only before release)

site/data/starting.json: {prompts: [{t, a: [player ids, most looked-up first]}], days: [[5 prompt indexes]], preseason}
"""
import json
import random
import sys
from collections import Counter, defaultdict
from itertools import combinations
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402

OUT = build.OUT / "starting.json"
DAYS, PRESEASON, PER_DAY, SEED = 365, 30, 5, 5
GAP, FIFTH, POOL = 1.2, 100, 8
SKIP = {"era"}
WEIGHTS = (1, 2, 3)  # career weighting: light, the one we rank by, heavy. The top five must agree.
TABLOID = {"Kris Humphries", "Tristan Thompson", "Iman Shumpert"}  # looked up for who they married
STARS = 100  # teammate prompts for this many of the most looked-up players


def candidates(players, views):
    out = {p["t"]: p["m"] for p in build.build_prompts(players) if p["c"] not in SKIP}
    names = build.FRANCHISES

    def add(t, m):
        out.setdefault(t, list(m))
    for a, b in combinations(names, 2):
        add(f"Played for both the {names[a][0]} and the {names[b][0]}", [p for p in players if {a, b} <= p.franchises])
    by_draft = defaultdict(list)
    for p in players:
        if p.draft:
            by_draft[int(p.draft["SEASON"])].append(p)
    for y, m in by_draft.items():
        if y >= 1979:
            add(f"Was picked in the {y} draft", m)
    for tid in names:
        add(f"Was an All-Star while playing for {build.fr(tid)}",
            [p for p in players if any(
                a["DESCRIPTION"] == "NBA All-Star" and a.get("SEASON") and any(
                    t == tid and y == int(a["SEASON"][:4]) for y, t, _ in p.stints)
                and len({t for y, t, _ in p.stints if y == int(a["SEASON"][:4])}) == 1 for a in p.awards)])
    for dec in range(1960, 2030, 10):
        def ten(a):
            return (a.get("SEASON") or "")[:3] == str(dec)[:3]
        for desc, what in (("NBA All-Star", "Was an All-Star"), ("All-NBA", "Made an All-NBA team"),
                           ("All-Defensive Team", "Made an All-Defensive team")):
            add(f"{what} in the {dec}s", [p for p in players if any(a["DESCRIPTION"] == desc and ten(a) for a in p.awards)])
        add(f"Was a top-10 pick in the {dec}s", [p for p in players if p.draft and dec <= int(p.draft["SEASON"]) < dec + 10
                                                  and 1 <= (p.draft["OVERALL_PICK"] or 0) <= 10])
    for n in range(1, 16):
        add(f"Was the No. {n} overall draft pick", [p for p in players if p.draft and p.draft["OVERALL_PICK"] == n])
    roster = defaultdict(set)
    by_id = {p.pid: p for p in players}
    for p in players:
        for y, t, _ in p.stints:
            roster[t, y].add(p.pid)
    for star in sorted(players, key=lambda p: -views.get(p.pid, 0))[:STARS]:
        s = star.pid
        mates = set().union(*(roster[t, y] for y, t, _ in star.stints)) - {s}
        add(f"Played on the same team in the same season as {star.name}", [by_id[i] for i in sorted(mates)])
    return out


def main():
    players = [p for p in build.load_players() if p.has_career]
    fame = {r[4]: r[1] for r in json.loads((build.OUT / "players.json").read_text())}
    looked_up = json.loads((build.RAW / "lookups.json").read_text())
    looked_up = {int(k): v for k, v in looked_up.items() if int(k) in fame}
    for p in players:
        if p.name in TABLOID and p.pid in looked_up:
            looked_up[p.pid] *= 0.2
    by_weight = [{k: v * fame[k] ** w for k, v in looked_up.items()} for w in WEIGHTS]
    views = by_weight[1]
    fits = candidates(players, views)

    def rank(m, by=views):
        return [p.pid for p in sorted(m, key=lambda p: (-by.get(p.pid, 0), p.name))]

    old = json.loads(OUT.read_text()) if OUT.exists() else None
    if old and "--fresh" not in sys.argv:
        for q in old["prompts"]:
            if q["t"] in fits:
                top = q["a"][:5]  # published: never moves
                q["a"] = top + [i for i in rank(fits[q["t"]]) if i not in top]
        OUT.write_text(json.dumps(old, ensure_ascii=False, separators=(",", ":")) + "\n")
        print(f"starting five: refreshed {len(old['prompts'])} prompts")
        return

    good, seen = [], set()
    for t, m in fits.items():
        a = rank(m)
        v = [views.get(i, 0) for i in a[:6]]
        if len(a) >= POOL and v[4] >= FIFTH and v[4] >= GAP * v[5] and frozenset(a[:5]) not in seen \
                and all(set(rank(m, w)[:5]) == set(a[:5]) for w in by_weight):
            seen.add(frozenset(a[:5]))
            good.append((t, a))
    rng = random.Random(SEED)
    used = Counter()
    last = {}
    plan = []
    for day in range(DAYS + PRESEASON):
        picks, tops = [], Counter()
        order = sorted(range(len(good)), key=lambda i: (used[i], last.get(i, -99) // 20, rng.random()))
        for i in order:
            top = good[i][1][:5]
            kind = good[i][0].split()[0:2]
            if any(tops[x] for x in top) or any(good[j][0].split()[0:2] == kind and kind != ["Played", "for"] for j in picks):
                continue
            picks.append(i)
            tops.update(top)
            if len(picks) == PER_DAY:
                break
        assert len(picks) == PER_DAY
        for i in picks:
            used[i] += 1
            last[i] = day
        plan.append(picks)
    step = len(plan) // PRESEASON
    pre = [plan[k * step + step - 1] for k in range(PRESEASON)]
    days = [d for k, d in enumerate(plan) if not (k % step == step - 1 and k // step < PRESEASON)]
    out = {"prompts": [{"t": t, "a": a} for t, a in good], "days": days, "preseason": pre}
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"starting five: {len(good)} prompts, {len(days)} days, {len(pre)} preseason")


if __name__ == "__main__":
    main()
