"""Resumable fetcher for stats.nba.com (via nba_api).

Writes one cached JSON per player under data/raw/, skipping files that already
exist, so it can be stopped and restarted at any time.

  python pipeline/fetch.py index     # all players + draft history (2 calls)
  python pipeline/fetch.py career    # playercareerstats, one call per player
  python pipeline/fetch.py awards    # playerawards, players with >=200 career GP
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


def run_per_player(kind: str, ids: list[int], call) -> None:
    out = RAW / kind
    out.mkdir(parents=True, exist_ok=True)
    todo = [i for i in ids if not (out / f"{i}.json").exists()]
    print(f"{kind}: {len(ids) - len(todo)} cached, {len(todo)} to fetch", flush=True)
    streak, backoff = 0, PAUSE
    for n, pid in enumerate(todo, 1):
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


def career_gp(pid: int) -> int:
    f = RAW / "career" / f"{pid}.json"
    if not f.exists():
        return 0
    c = json.loads(f.read_text())["career"]
    return (c[0].get("GP") or 0) if c else 0


if __name__ == "__main__":
    RAW.mkdir(parents=True, exist_ok=True)
    cmd = sys.argv[1] if len(sys.argv) > 1 else "all"
    if cmd in ("index", "all"):
        fetch_index()
    if cmd in ("career", "all"):
        run_per_player("career", player_ids(), career)
    if cmd in ("awards", "all"):
        ids = [i for i in player_ids() if career_gp(i) >= 200]
        run_per_player("awards", ids, awards)
