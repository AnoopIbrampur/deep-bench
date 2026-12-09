"""Resumable fetcher for stats.nba.com (via nba_api).

Writes one cached JSON per player under data/raw/, skipping files that already
exist, so it can be stopped and restarted at any time.

  python pipeline/fetch.py index     # all players + draft history (2 calls)
  python pipeline/fetch.py career    # playercareerstats, one call per player
  python pipeline/fetch.py awards    # playerawards, one call per player
  python pipeline/fetch.py refresh   # nightly: new index, then re-fetch career+awards for active players
                                     # and fetch any played player still missing a file
  add --reverse to run a second worker from the other end of the list
"""
import json
import sys
import time
from pathlib import Path

RAW = Path(__file__).resolve().parent.parent / "data" / "raw"
PAUSE = 0.8
MAX_STREAK = 8


def save(path: Path, obj) -> None:
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj))
    tmp.replace(path)


def fetch_index() -> None:
    from nba_api.stats.endpoints import commonallplayers, drafthistory

    p = commonallplayers.CommonAllPlayers(is_only_current_season=0, timeout=60)
    save(RAW / "players.json", p.get_normalized_dict()["CommonAllPlayers"])
    time.sleep(PAUSE)
    d = drafthistory.DraftHistory(timeout=60)
    save(RAW / "draft.json", d.get_normalized_dict()["DraftHistory"])
    print("index saved")
    time.sleep(PAUSE)
    fetch_colleges()


def fetch_colleges() -> None:
    """One call: every player's school, so undrafted players count for college prompts too."""
    from nba_api.stats.endpoints import playerindex

    try:
        r = playerindex.PlayerIndex(historical_nullable=1, league_id="00", timeout=60)
        rows = r.get_normalized_dict()["PlayerIndex"]
    except Exception as e:  # the saved copy is nearly as good; don't lose the whole refresh over it
        print(f"colleges kept from last fetch ({type(e).__name__})")
        return
    if len(rows) < 5000:
        print(f"colleges kept from last fetch (only {len(rows)} rows)")
        return
    save(RAW / "colleges.json", {str(x["PERSON_ID"]): x["COLLEGE"] for x in rows if x.get("COLLEGE")})


def run_per_player(kind: str, ids: list[int], call, force: frozenset | set = frozenset()) -> None:
    """Fetch `call(pid)` for each id. Existing files are skipped unless the id is in `force`."""
    out = RAW / kind
    out.mkdir(parents=True, exist_ok=True)
    if "--reverse" in sys.argv:  # a second worker can walk from the other end
        ids = ids[::-1]
    todo = [i for i in ids if i in force or not (out / f"{i}.json").exists()]
    print(f"{kind}: {len(ids) - len(todo)} cached, {len(todo)} to fetch", flush=True)
    streak, backoff = 0, PAUSE
    for n, pid in enumerate(todo, 1):
        if pid not in force and (out / f"{pid}.json").exists():  # another worker got it
            continue
        try:
            save(out / f"{pid}.json", call(pid))
            streak, backoff = 0, PAUSE
        except Exception as e:  # network / throttle
            streak += 1
            backoff = min(backoff * 2, 120)
            print(f"  {pid} failed ({type(e).__name__}); streak {streak}, sleeping {backoff:.0f}s", flush=True)
            if streak >= MAX_STREAK:
                print("too many failures in a row; stopping (rerun to resume)")
                sys.exit(2)
        if n % 100 == 0:
            print(f"  {n}/{len(todo)}", flush=True)
        time.sleep(backoff)
    print(f"{kind}: done")


def career(pid: int):
    from nba_api.stats.endpoints import playercareerstats

    d = playercareerstats.PlayerCareerStats(player_id=pid, per_mode36="Totals", timeout=30)
    nd = d.get_normalized_dict()
    return {
        "seasons": nd["SeasonTotalsRegularSeason"],
        "career": nd["CareerTotalsRegularSeason"],
    }


def awards(pid: int):
    from nba_api.stats.endpoints import playerawards

    return playerawards.PlayerAwards(player_id=pid, timeout=30).get_normalized_dict()["PlayerAwards"]


def player_ids() -> list[int]:
    players = json.loads((RAW / "players.json").read_text())
    return [p["PERSON_ID"] for p in players if p.get("GAMES_PLAYED_FLAG") == "Y"]


def active_ids() -> list[int]:
    players = json.loads((RAW / "players.json").read_text())
    return [p["PERSON_ID"] for p in players
            if p.get("GAMES_PLAYED_FLAG") == "Y" and int(p.get("ROSTERSTATUS") or 0) == 1]


def refresh() -> None:
    """Re-fetch the index, then overwrite career + awards for active players.

    Played players that have no file yet are fetched too. Exits 2 (from
    run_per_player) if the failure streak stop triggers.
    """
    fetch_index()
    time.sleep(PAUSE)
    force = set(active_ids())
    run_per_player("career", player_ids(), career, force)
    run_per_player("awards", player_ids(), awards, force)


if __name__ == "__main__":
    RAW.mkdir(parents=True, exist_ok=True)
    cmd = sys.argv[1] if len(sys.argv) > 1 else "all"
    if cmd == "refresh":
        refresh()
        sys.exit(0)
    if cmd in ("index", "all"):
        fetch_index()
    if cmd in ("career", "all"):
        run_per_player("career", player_ids(), career)
    if cmd in ("awards", "all"):
        run_per_player("awards", player_ids(), awards)
