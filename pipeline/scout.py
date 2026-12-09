"""Data pipeline for "Scouting Report": guess today's mystery NBA player in 8 tries.

  site/data/scout-players.json   {"season", "asOf", "teams": {abbr: [name, conf, div]},
                                  "players": [[id, name, team, pos, inches, birth, num], ...]}
  site/data/scout-schedule.json  {"pool": N, "days": [ids], "preseason": [ids]}  (written once, then fixed)

  python pipeline/scout.py          # fetch, then build
  python pipeline/scout.py fetch    # rosters + standings into data/raw/scout/
  python pipeline/scout.py build    # compile the site files from the raw cache
"""
from __future__ import annotations

import json
import random
import sys
import time
from datetime import date, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch import MAX_STREAK, PAUSE, RAW, run_per_player, save  # noqa: E402,F401

ROOT = Path(__file__).resolve().parent.parent
SCOUT_RAW = RAW / "scout"
OUT = ROOT / "site" / "data"

POOL = None  # None: every current player with full data can be the mystery player
LAUNCH = date(2026, 12, 9)  # Scouting Report #1, same launch day as Deep Cuts
DAYS = 730
PRESEASON = 30
DAYS_SEED = 11
PRESEASON_SEED = 2026
MIN_PLAYERS = 400

MONTHS = {m: i for i, m in enumerate(
    ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"], 1)}


def season_for(d: date) -> str:
    y = d.year
    if d.month >= 10:
        return f"{y}-{(y + 1) % 100:02d}"
    return f"{y - 1}-{y % 100:02d}"


def parse_height(s) -> int | None:
    """'6-10' -> 82 inches."""
    try:
        ft, inch = str(s).strip().split("-")
        ft, inch = int(ft), int(inch)
    except (ValueError, AttributeError):
        return None
    if ft < 3 or ft > 8 or not 0 <= inch <= 11:
        return None
    return ft * 12 + inch


def parse_birth(s) -> str | None:
    """'DEC 01, 1992' -> '1992-12-01'."""
    try:
        mon, rest = str(s).strip().split(" ", 1)
        day, year = rest.replace(",", " ").split()
        return date(int(year), MONTHS[mon.upper()], int(day)).isoformat()
    except (ValueError, KeyError, AttributeError):
        return None


# ---------- fetch ----------

def save_teams(raw: Path = SCOUT_RAW) -> None:
    """Copy nba_api's bundled team list (ids, abbreviations, names) into raw/, so build() needs no nba_api."""
    from nba_api.stats.static import teams as static_teams

    rows = [{"id": t["id"], "abbreviation": t["abbreviation"], "full_name": t["full_name"]}
            for t in static_teams.get_teams()]
    save(raw / "teams.json", sorted(rows, key=lambda t: t["id"]))


def fetch() -> None:
    from nba_api.stats.endpoints import commonteamroster, leaguestandingsv3

    season = season_for(date.today())
    SCOUT_RAW.mkdir(parents=True, exist_ok=True)
    save_teams()
    st = leaguestandingsv3.LeagueStandingsV3(season=season, timeout=60)
    save(SCOUT_RAW / "standings.json", st.get_normalized_dict()["Standings"])
    print(f"standings saved ({season})")
    time.sleep(PAUSE)

    team_ids = sorted(r["TeamID"] for r in json.loads((SCOUT_RAW / "standings.json").read_text()))

    def call(tid):
        r = commonteamroster.CommonTeamRoster(team_id=tid, season=season, timeout=60)
        return r.get_normalized_dict()["CommonTeamRoster"]

    run_per_player("scout/rosters", team_ids, call, force=set(team_ids))


# ---------- pure helpers ----------

def build_days(pool: list[int], n: int = DAYS, seed: int = DAYS_SEED, pinned: list[int] = ()) -> list[int]:
    """Consecutive seeded shuffles of the pool; a cycle never opens with the id that closed the last.

    `pinned` days (already played) come first, and the first cycle skips them, so nobody repeats early."""
    rng = random.Random(seed)
    days: list[int] = list(pinned)
    first = True
    while len(days) < n:
        cycle = [i for i in pool if not (first and i in set(pinned))]
        first = False
        rng.shuffle(cycle)
        if days and len(cycle) > 1 and cycle[0] == days[-1]:
            cycle[0], cycle[1] = cycle[1], cycle[0]
        days.extend(cycle)
    return days[:n]


def build_preseason(pool: list[int], days: list[int], n: int = PRESEASON, seed: int = PRESEASON_SEED) -> list[int]:
    avail = sorted(set(pool) - set(days[:n]))
    return random.Random(seed).sample(avail, n)


def pick_pool(players: list[list], fame: dict[int, float], size: int | None = POOL) -> list[int]:
    """Fully-specified players. size=None: all of them, by id (the shuffle does the randomising).
    A size keeps the top `size` by fame (ties by id)."""
    ok = [p for p in players if p[3] and p[6] and p[4] is not None and p[5] is not None]
    if size is None:
        return sorted(p[0] for p in ok)
    ok.sort(key=lambda p: (-fame.get(p[0], 0), p[0]))
    return [p[0] for p in ok[:size]]


def live_days(today: date) -> int:
    """How many daily puzzles have gone live by `today` (day 1 = LAUNCH)."""
    return max(0, (today - LAUNCH).days + 1)


def make_schedule(players: list[list], fame: dict[int, float], size: int | None = POOL,
                  n_days: int = DAYS, n_pre: int = PRESEASON, pinned: list[int] = ()) -> dict:
    pool = pick_pool(players, fame, size)
    days = build_days(pool, n_days, pinned=pinned)
    return {"pool": len(pool), "days": days, "preseason": build_preseason(pool, days, n_pre)}


def compile_players(rosters: list[tuple[str, list[dict]]]) -> list[list]:
    """rosters: [(team_abbr, rows)] in a fixed order. Dedupe by id, last roster wins."""
    by_id: dict[int, list] = {}
    for abbr, rows in rosters:
        for r in rows:
            pid = int(r["PLAYER_ID"])
            by_id[pid] = [pid, str(r["PLAYER"]).strip(), abbr, (r.get("POSITION") or "").strip(),
                          parse_height(r.get("HEIGHT")), parse_birth(r.get("BIRTH_DATE")),
                          str(r.get("NUM") if r.get("NUM") is not None else "").strip()]
    return sorted(by_id.values(), key=lambda p: (p[1], p[0]))


def retain(players: list[list], old_players: list[list] | None, schedule: dict | None) -> list[list]:
    """Keep old rows of scheduled players who have left every roster."""
    if not old_players or not schedule:
        return players
    have = {p[0] for p in players}
    wanted = set(schedule.get("days", [])) | set(schedule.get("preseason", []))
    keep = [p for p in old_players if p[0] in wanted and p[0] not in have]
    return sorted(players + keep, key=lambda p: (p[1], p[0]))


def validate(teams: dict, players: list[list], schedule: dict | None) -> None:
    if len(teams) != 30:
        raise ValueError(f"expected 30 teams, got {len(teams)}")
    confs = [t[1] for t in teams.values()]
    if confs.count("East") != 15 or confs.count("West") != 15:
        raise ValueError(f"expected 15 East and 15 West, got {confs.count('East')} East / {confs.count('West')} West")
    divs: dict[str, int] = {}
    for t in teams.values():
        divs[t[2]] = divs.get(t[2], 0) + 1
    if len(divs) != 6 or any(c != 5 for c in divs.values()):
        raise ValueError(f"expected 6 divisions of 5, got {divs}")
    if len(players) < MIN_PLAYERS:
        raise ValueError(f"expected at least {MIN_PLAYERS} players, got {len(players)}")
    ids = [p[0] for p in players]
    if len(set(ids)) != len(ids):
        dup = sorted({i for i in ids if ids.count(i) > 1})
        raise ValueError(f"duplicate player ids: {dup[:5]}")
    for p in players:
        if p[2] not in teams:
            raise ValueError(f"player {p[1]} has unknown team {p[2]}")
    if schedule:
        have = set(ids)
        missing = sorted((set(schedule["days"]) | set(schedule["preseason"])) - have)
        if missing:
            raise ValueError(f"schedule ids missing from players: {missing[:5]}")


def dumps(obj) -> str:
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False)


# ---------- build ----------

def load_raw(raw: Path = SCOUT_RAW) -> tuple[dict, list[tuple[str, list[dict]]], str]:
    static = json.loads((raw / "teams.json").read_text())  # written by fetch() via save_teams()
    abbr = {t["id"]: t["abbreviation"] for t in static}
    standings = json.loads((raw / "standings.json").read_text())
    teams = {abbr[int(r["TeamID"])]: [f"{r['TeamCity']} {r['TeamName']}".strip(), r["Conference"], r["Division"]]
             for r in standings}
    # full_name from the static list is the canonical display name
    full = {t["abbreviation"]: t["full_name"] for t in static}
    for a in teams:
        teams[a][0] = full.get(a, teams[a][0])
    rosters, newest = [], 0.0
    for tid in sorted(abbr):
        f = raw / "rosters" / f"{tid}.json"
        if not f.exists():
            continue
        rosters.append((abbr[tid], json.loads(f.read_text())))
        newest = max(newest, f.stat().st_mtime)
    as_of = datetime.fromtimestamp(newest).date().isoformat() if newest else ""
    return dict(sorted(teams.items())), rosters, as_of


def build(raw: Path = SCOUT_RAW, out: Path = OUT, fame_path: Path | None = None,
          season: str | None = None, pool_size: int | None = POOL, reschedule: bool = False,
          today: date | None = None) -> None:
    fame_path = fame_path or (out / "players.json")
    teams, rosters, as_of = load_raw(raw)
    players = compile_players(rosters)
    pfile, sfile = out / "scout-players.json", out / "scout-schedule.json"
    old = json.loads(pfile.read_text())["players"] if pfile.exists() else None
    schedule = json.loads(sfile.read_text()) if sfile.exists() else None
    pinned: list[int] = []
    if reschedule and schedule is not None:
        # puzzles that already went live stay exactly as played; everything after is redrawn
        pinned = schedule["days"][:live_days(today or date.today())]
        schedule = None
    players = retain(players, old, {"days": pinned, "preseason": []} if pinned else None) if reschedule else retain(players, old, schedule)
    if schedule is None:
        fame = {}
        if fame_path.exists():
            fame = {int(r[4]): r[1] for r in json.loads(fame_path.read_text())}
        rostered = [p for p in players]
        schedule = make_schedule(rostered, fame, pool_size, pinned=pinned)
        write_sched = True
    else:
        write_sched = False
    validate(teams, players, schedule)
    out.mkdir(parents=True, exist_ok=True)
    pfile.write_text(dumps({"season": season or season_for(date.today()), "asOf": as_of,
                            "teams": teams, "players": players}) + "\n", encoding="utf-8")
    if write_sched:
        sfile.write_text(dumps(schedule) + "\n", encoding="utf-8")
    print(f"scout: {len(teams)} teams, {len(players)} players, pool {schedule['pool']}"
          f"{' (schedule written)' if write_sched else ''}")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else "all"
    if cmd in ("fetch", "all"):
        fetch()
    if cmd in ("build", "all"):
        build(reschedule="--reschedule" in sys.argv)
