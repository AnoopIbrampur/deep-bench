"""Compile the raw stats.nba.com cache into the static files the site loads.

  site/data/players.json  [[name, fame, fromYear, toYear, personId], ...]  (index = player key)
  site/data/prompts.json  [{"t": text, "c": category, "a": [player keys]}, ...]
  (plus schedule.json and preseason.json: lists of days, each 7 prompt indices)

Every prompt is a predicate computed only from fetched data, so every valid
answer is checkable. Prompts with too few answers or no fame spread are dropped.

  python pipeline/build.py            # build from data/raw
  python pipeline/build.py --out DIR  # write somewhere else
  python pipeline/build.py --refresh  # update stats/fame/answers in place; prompts, order and schedule stay fixed
"""
from __future__ import annotations

import argparse
import json
import string
import sys
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "site" / "data"

MIN_ANSWERS = 25
MIN_SPREAD = 0.15  # fame IQR among valid answers

FRANCHISES = {
    1610612737: ("Atlanta Hawks", "incl. St. Louis, Milwaukee & Tri-Cities Hawks"),
    1610612738: ("Boston Celtics", ""),
    1610612739: ("Cleveland Cavaliers", ""),
    1610612740: ("New Orleans Pelicans", "incl. New Orleans Hornets, 2002–13"),
    1610612741: ("Chicago Bulls", ""),
    1610612742: ("Dallas Mavericks", ""),
    1610612743: ("Denver Nuggets", ""),
    1610612744: ("Golden State Warriors", "incl. Philadelphia & San Francisco Warriors"),
    1610612745: ("Houston Rockets", "incl. San Diego Rockets"),
    1610612746: ("LA Clippers", "incl. Buffalo Braves & San Diego Clippers"),
    1610612747: ("Los Angeles Lakers", "incl. Minneapolis Lakers"),
    1610612748: ("Miami Heat", ""),
    1610612749: ("Milwaukee Bucks", ""),
    1610612750: ("Minnesota Timberwolves", ""),
    1610612751: ("Brooklyn Nets", "incl. New Jersey Nets"),
    1610612752: ("New York Knicks", ""),
    1610612753: ("Orlando Magic", ""),
    1610612754: ("Indiana Pacers", ""),
    1610612755: ("Philadelphia 76ers", "incl. Syracuse Nationals"),
    1610612756: ("Phoenix Suns", ""),
    1610612757: ("Portland Trail Blazers", ""),
    1610612758: ("Sacramento Kings", "incl. Rochester, Cincinnati & Kansas City Royals/Kings"),
    1610612759: ("San Antonio Spurs", ""),
    1610612760: ("Oklahoma City Thunder", "incl. Seattle SuperSonics"),
    1610612761: ("Toronto Raptors", ""),
    1610612762: ("Utah Jazz", "incl. New Orleans Jazz"),
    1610612763: ("Memphis Grizzlies", "incl. Vancouver Grizzlies"),
    1610612764: ("Washington Wizards", "incl. Bullets & Chicago Packers/Zephyrs"),
    1610612765: ("Detroit Pistons", "incl. Fort Wayne Pistons"),
    1610612766: ("Charlotte Hornets", "incl. the 1988–2002 Hornets & Charlotte Bobcats"),
}


# stats.nba.com's player index spells some schools differently from its draft history.
SCHOOL_ALIASES = {
    "UCLA": "California-Los Angeles", "UNLV": "Nevada-Las Vegas", "USC": "Southern California",
    "Illinois-Urbana-Champaign": "Illinois", "St. John's": "St. John's (NY)", "St. John's, N.Y.": "St. John's (NY)",
    "University of Texas at Austin": "Texas", "Memphis State": "Memphis", "LSU": "Louisiana State",
    "University of California, Berkeley": "California", "NC State": "North Carolina State",
}

# Gold medalists who played in the NBA but whose stats.nba.com award list omits the medal.
EXTRA_GOLD = {
    2449,   # Luis Scola, Argentina 2004
    78421,  # Alexander Volkov, USSR 1988
    77061,  # Bill (Wilmer) Hosket, USA 1968
    77093,  # Darrall Imhoff, USA 1960
    77414,  # Clyde Lovellette, USA 1952
    76897, 76131, 76098, 78012, 76210, 77425,  # USA 1948: Groza, Beard, Barker, Rollins, Boryla, Lumpp
}


def decades(year: int) -> set[int]:
    """Calendar decades a season touches: 1999-00 is played in both the 1990s and the 2000s."""
    return {year // 10 * 10, (year + 1) // 10 * 10}


def fr(tid: int) -> str:
    name, note = FRANCHISES[tid]
    return f"the {name}" + (f" ({note})" if note else "")


@dataclass
class Season:
    year: int  # start year, e.g. 1995 for 1995-96
    gp: int
    stats: dict


@dataclass
class Player:
    pid: int
    name: str
    first: str
    last: str
    from_year: int
    to_year: int
    seasons: list[Season] = field(default_factory=list)  # one per season (TOT if traded)
    stints: list[tuple[int, int, dict]] = field(default_factory=list)  # (year, team_id, row)
    career: dict = field(default_factory=dict)
    awards: list[dict] = field(default_factory=list)
    draft: dict | None = None
    territorial: dict | None = None  # pre-1966 territorial pick (Wilt, Oscar's era): drafted, but no pick number
    school: str = ""
    has_awards: bool = False
    fame: float = 0.0
    has_career: bool = False

    @property
    def franchises(self) -> set[int]:
        return {t for _, t, _ in self.stints if t in FRANCHISES}

    def award_count(self, desc: str) -> int:
        return sum(1 for a in self.awards if a["DESCRIPTION"] == desc)


def num(v) -> float:
    return float(v) if v not in (None, "") else 0.0


def load_players(raw: Path = RAW) -> list[Player]:
    index = json.loads((raw / "players.json").read_text())
    drafts, territorial = {}, {}
    for d in json.loads((raw / "draft.json").read_text()):
        (drafts if d["DRAFT_TYPE"] == "Draft" else territorial).setdefault(d["PERSON_ID"], d)
    cf = raw / "colleges.json"
    schools = json.loads(cf.read_text()) if cf.exists() else {}
    players = []
    for row in index:
        if row.get("GAMES_PLAYED_FLAG") != "Y":
            continue
        pid = row["PERSON_ID"]
        f = raw / "career" / f"{pid}.json"
        has_career = f.exists()
        c = json.loads(f.read_text()) if has_career else {"seasons": [], "career": []}
        name = row["DISPLAY_FIRST_LAST"].strip()
        last_comma = row["DISPLAY_LAST_COMMA_FIRST"]
        if "," in last_comma:
            last, first = [s.strip() for s in last_comma.split(",", 1)]
        else:
            first, last = "", last_comma.strip()
        p = Player(pid, name, first, last, int(row["FROM_YEAR"]), int(row["TO_YEAR"]))
        p.has_career = has_career
        by_season = defaultdict(list)
        for s in c["seasons"]:
            by_season[s["SEASON_ID"]].append(s)
        for sid, rows in sorted(by_season.items()):
            year = int(sid[:4])
            tot = [r for r in rows if r["TEAM_ID"] == 0]
            season_row = tot[0] if tot else rows[0]
            p.seasons.append(Season(year, int(num(season_row["GP"])), season_row))
            for r in rows:
                if r["TEAM_ID"] != 0:
                    p.stints.append((year, r["TEAM_ID"], r))
        if p.seasons:  # the index's FROM/TO years are wrong for a few players; trust the seasons
            p.from_year = p.seasons[0].year
            p.to_year = p.seasons[-1].year
        p.career = c["career"][0] if c["career"] else {}
        af = raw / "awards" / f"{pid}.json"
        if af.exists():
            p.awards = json.loads(af.read_text())
            p.has_awards = True
        p.draft = drafts.get(pid)
        p.territorial = territorial.get(pid)
        school = schools.get(str(pid), "").strip()
        p.school = SCHOOL_ALIASES.get(school, school)
        players.append(p)
    return players


def pct_rank(values: list[float]) -> list[float]:
    """Percentile rank in [0,1], ties share the average rank."""
    order = sorted(range(len(values)), key=lambda i: values[i])
    ranks = [0.0] * len(values)
    i = 0
    n = len(values)
    while i < n:
        j = i
        while j + 1 < n and values[order[j + 1]] == values[order[i]]:
            j += 1
        r = (i + j) / 2 / max(n - 1, 1)
        for k in range(i, j + 1):
            ranks[order[k]] = r
        i = j + 1
    return ranks


def compute_fame(players: list[Player]) -> None:
    """Fame blend: games, points, minutes (only where tracked) and accolades."""
    gp = pct_rank([num(p.career.get("GP")) for p in players])
    pts = pct_rank([num(p.career.get("PTS")) for p in players])
    has_min = [p.career.get("MIN") not in (None, "", 0) and p.from_year >= 1951 for p in players]
    mins_raw = [num(p.career.get("MIN")) for p in players]
    tracked = [i for i, h in enumerate(has_min) if h]
    min_pct = [0.0] * len(players)
    for i, r in zip(tracked, pct_rank([mins_raw[i] for i in tracked])):
        min_pct[i] = r
    acc = []
    for p in players:
        acc.append(
            p.award_count("NBA All-Star")
            + 1.5 * p.award_count("All-NBA")
            + 4 * p.award_count("NBA Most Valuable Player")
            + 2 * p.award_count("NBA Finals Most Valuable Player")
            + 3 * p.award_count("Hall of Fame Inductee")
        )
    # Hardware on a log scale, not a percentile: percentiles saturate at the top,
    # which would rank long careers (Elvin Hayes) above peak legends (Jordan).
    import math
    top_acc = max(acc) or 1
    acc_p = [math.log1p(a) / math.log1p(top_acc) for a in acc]
    for i, p in enumerate(players):
        m = min_pct[i] if has_min[i] else gp[i]  # pre-1951: no minutes, lean on games
        p.fame = round(0.25 * gp[i] + 0.25 * pts[i] + 0.1 * m + 0.4 * acc_p[i], 4)


# ---------------------------------------------------------------- prompts

def per_game(row: dict, stat: str) -> float:
    g = num(row.get("GP"))
    return num(row.get(stat)) / g if g else 0.0


def season_hit(p: Player, test, min_gp: int = 40) -> bool:
    return any(s.gp >= min_gp and test(s.stats) for s in p.seasons)


def build_prompts(players: list[Player]) -> list[dict]:
    players = [p for p in players if p.has_career]  # no-career players are never prompt members
    prompts: list[dict] = []
    seen_text = set()

    def add(text: str, cat: str, members) -> None:
        if text in seen_text:
            return
        seen_text.add(text)
        prompts.append({"t": text, "c": cat, "m": [p for p in members]})

    awards_complete = all(p.has_awards for p in players)

    # Franchises
    for tid in FRANCHISES:
        add(f"Played for {fr(tid)}", "team", [p for p in players if tid in p.franchises])

    # Franchise by decade
    for tid in FRANCHISES:
        for dec in range(1950, 2030, 10):
            members = [p for p in players if any(t == tid and dec in decades(y) for y, t, _ in p.stints)]
            add(f"Played for {fr(tid)} in the {dec}s", "team-era", members)

    # Two franchises
    tids = list(FRANCHISES)
    for i, a in enumerate(tids):
        for b in tids[i + 1:]:
            members = [p for p in players if a in p.franchises and b in p.franchises]
            if len(members) >= 40:
                add(f"Played for both the {FRANCHISES[a][0]} and the {FRANCHISES[b][0]}", "two-teams", members)

    # Decades
    for dec in range(1940, 2030, 10):
        add(f"Played in the NBA in the {dec}s", "era", [p for p in players if any(dec in decades(s.year) for s in p.seasons)])

    # Draft
    # Colleges: anyone who went there, drafted or not (the draft record names the schools)
    college = defaultdict(list)
    for p in players:
        for d in (p.draft, p.territorial):
            if d and d["ORGANIZATION_TYPE"] == "College/University" and d["ORGANIZATION"]:
                org = d["ORGANIZATION"].strip()
                if p not in college[org]:
                    college[org].append(p)
    for p in players:
        if p.school in college and p not in college[p.school]:
            college[p.school].append(p)
    for org, members in college.items():
        add(f"Went to college at {org}", "college", members)
    for tid in FRANCHISES:
        add(f"Was drafted by {fr(tid)}", "draft-team",
            [p for p in players if any(d and d["TEAM_ID"] == tid for d in (p.draft, p.territorial))])
    add("Was a No. 1 overall draft pick", "draft", [p for p in players if p.draft and p.draft["OVERALL_PICK"] == 1])
    add("Was a top-3 draft pick", "draft", [p for p in players if p.draft and 1 <= (p.draft["OVERALL_PICK"] or 0) <= 3])
    add("Was a top-10 draft pick", "draft", [p for p in players if p.draft and 1 <= (p.draft["OVERALL_PICK"] or 0) <= 10])
    add("Was a second-round draft pick (since 1989, when the draft went to 2 rounds)", "draft",
        [p for p in players if p.draft and p.draft["ROUND_NUMBER"] == 2 and int(p.draft["SEASON"]) >= 1989])
    add("Went undrafted and debuted in 1990 or later", "draft",
        [p for p in players if p.draft is None and p.from_year >= 1990])
    add("Was drafted straight out of high school", "draft",
        [p for p in players if p.draft and p.draft["ORGANIZATION_TYPE"] == "High School"])
    add("Was drafted from a pro club outside the NCAA (overseas, G League, etc.)", "draft",
        [p for p in players if p.draft and p.draft["ORGANIZATION_TYPE"] == "Other Team/Club"])
    for dec in range(1950, 2030, 10):
        add(f"Was a first-round pick in the {dec}s", "draft",
            [p for p in players
             if (p.draft and p.draft["ROUND_NUMBER"] == 1 and dec <= int(p.draft["SEASON"]) < dec + 10)
             or (p.territorial and dec <= int(p.territorial["SEASON"]) < dec + 10)])  # took the team's 1st-round pick

    # Single-season marks (TOT row when traded, 40+ games)
    season_marks = [
        ("Averaged 25+ points in a season (40+ games)", lambda r: per_game(r, "PTS") >= 25),
        ("Averaged 20+ points in a season (40+ games)", lambda r: per_game(r, "PTS") >= 20),
        ("Averaged 10+ rebounds in a season (40+ games)", lambda r: per_game(r, "REB") >= 10),
        ("Averaged 12+ rebounds in a season (40+ games)", lambda r: per_game(r, "REB") >= 12),
        ("Averaged 8+ assists in a season (40+ games)", lambda r: per_game(r, "AST") >= 8),
        ("Averaged 2+ blocks in a season (40+ games)", lambda r: per_game(r, "BLK") >= 2),
        ("Averaged 2+ steals in a season (40+ games)", lambda r: per_game(r, "STL") >= 2),
        ("Made 200+ threes in a season", lambda r: num(r.get("FG3M")) >= 200),
        ("Made 150+ threes in a season", lambda r: num(r.get("FG3M")) >= 150),
        ("Shot 45%+ from three in a season (100+ attempts)", lambda r: num(r.get("FG3A")) >= 100 and num(r.get("FG3M")) / num(r.get("FG3A")) >= 0.45),
        ("Shot 90%+ from the line in a season (200+ attempts)", lambda r: num(r.get("FTA")) >= 200 and num(r.get("FTM")) / num(r.get("FTA")) >= 0.9),
        ("Shot 60%+ from the field in a season (300+ attempts)", lambda r: num(r.get("FGA")) >= 300 and num(r.get("FGM")) / num(r.get("FGA")) >= 0.6),
        ("Played all 82 games in a season", lambda r: num(r.get("GP")) >= 82),
        ("Started every game he played in a season (60+ games)", lambda r: num(r.get("GP")) >= 60 and num(r.get("GS")) == num(r.get("GP"))),
        ("Averaged a double-double in points and rebounds for a season (40+ games)", lambda r: per_game(r, "PTS") >= 10 and per_game(r, "REB") >= 10),
        ("Averaged a double-double in points and assists for a season (40+ games)", lambda r: per_game(r, "PTS") >= 10 and per_game(r, "AST") >= 10),
        ("Averaged 36+ minutes in a season (40+ games)", lambda r: r.get("MIN") not in (None, "") and per_game(r, "MIN") >= 36),
    ]
    for text, test in season_marks:
        add(text, "season", [p for p in players if season_hit(p, test)])

    # Team-specific season marks (that team's games only, 40+ games)
    for tid in FRANCHISES:
        add(f"Averaged 20+ points in a season for {fr(tid)} (40+ games)", "team-season",
            [p for p in players if any(t == tid and num(r.get("GP")) >= 40 and per_game(r, "PTS") >= 20 for _, t, r in p.stints)])
        add(f"Averaged 10+ points in a season for {fr(tid)} (40+ games)", "team-season",
            [p for p in players if any(t == tid and num(r.get("GP")) >= 40 and per_game(r, "PTS") >= 10 for _, t, r in p.stints)])
        add(f"Played 5+ seasons for {fr(tid)}", "team-season",
            [p for p in players if len({y for y, t, _ in p.stints if t == tid}) >= 5])
        add(f"Played just one season for {fr(tid)}", "team-season",
            [p for p in players if len({y for y, t, _ in p.stints if t == tid}) == 1])

    # Career
    def car(stat):
        return lambda p: num(p.career.get(stat))
    career_marks = [
        ("Played 15+ NBA seasons", lambda p: len(p.seasons) >= 15),
        ("Played 12+ NBA seasons", lambda p: len(p.seasons) >= 12),
        ("Played for 6+ different franchises", lambda p: len(p.franchises) >= 6),
        ("Played for 8+ different franchises", lambda p: len(p.franchises) >= 8),
        ("Played 1,000+ career games", lambda p: car("GP")(p) >= 1000),
        ("Scored 20,000+ career points", lambda p: car("PTS")(p) >= 20000),
        ("Scored 15,000+ career points", lambda p: car("PTS")(p) >= 15000),
        ("Grabbed 10,000+ career rebounds", lambda p: car("REB")(p) >= 10000),
        ("Dished 5,000+ career assists", lambda p: car("AST")(p) >= 5000),
        ("Made 1,000+ career threes", lambda p: car("FG3M")(p) >= 1000),
        ("Blocked 1,000+ career shots", lambda p: car("BLK")(p) >= 1000),
        ("Recorded 1,500+ career steals", lambda p: car("STL")(p) >= 1500),
        ("Spent his whole career (5+ seasons) with one franchise", lambda p: len(p.seasons) >= 5 and len(p.franchises) == 1),
        ("Played in the NBA in three different decades", lambda p: len(set().union(*(decades(s.year) for s in p.seasons))) >= 3),
        ("Played in the NBA after turning 38", lambda p: any(num(s.stats.get("PLAYER_AGE")) >= 38 for s in p.seasons)),
        ("Played in the NBA as a teenager (age 19 or younger)", lambda p: any(0 < num(s.stats.get("PLAYER_AGE")) <= 19 for s in p.seasons)),
    ]
    for text, test in career_marks:
        add(text, "career", [p for p in players if test(p)])

    # Names (fun, always checkable)
    for letter in string.ascii_uppercase:
        add(f"Has a last name starting with “{letter}”", "name",
            [p for p in players if p.last[:1].upper() == letter])
    firsts = Counter(p.first.split(" ")[0] for p in players if p.first)
    for first, n in firsts.most_common(40):
        if n >= MIN_ANSWERS:
            add(f"Has the first name “{first}”", "name", [p for p in players if p.first.split(" ")[0] == first])

    # Awards (only when every player's awards were fetched)
    if awards_complete:
        aw = [
            ("Made an All-Star team", "NBA All-Star", 1),
            ("Made 5+ All-Star teams", "NBA All-Star", 5),
            ("Won an NBA championship", "NBA Champion", 1),
            ("Won 3+ NBA championships", "NBA Champion", 3),
            ("Made an All-NBA team", "All-NBA", 1),
            ("Made an All-Defensive team", "All-Defensive Team", 1),
            ("Made an All-Rookie team", "All-Rookie Team", 1),
            ("Won NBA MVP", "NBA Most Valuable Player", 1),
            ("Won NBA Finals MVP", "NBA Finals Most Valuable Player", 1),
            ("Won Rookie of the Year", "NBA Rookie of the Year", 1),
            ("Won Sixth Man of the Year", "NBA Sixth Man of the Year", 1),
            ("Won Most Improved Player", "NBA Most Improved Player", 1),
            ("Won Defensive Player of the Year", "NBA Defensive Player of the Year", 1),
            ("Is in the Naismith Hall of Fame (as a player)", "Hall of Fame Inductee", 1),
            ("Won an Olympic gold medal", "Olympic Gold Medal", 1),
            ("Was named NBA Player of the Week at least once", "NBA Player of the Week", 1),
        ]
        for text, desc, k in aw:
            extra = EXTRA_GOLD if desc == "Olympic Gold Medal" else set()
            add(text, "awards", [p for p in players if p.award_count(desc) >= k or p.pid in extra])
        add("Won a title but never made an All-Star team", "awards",
            [p for p in players if p.award_count("NBA Champion") and not p.award_count("NBA All-Star")])
        add("Made an All-Star team but never won a title", "awards",
            [p for p in players if p.award_count("NBA All-Star") and not p.award_count("NBA Champion")])
        # Titles by franchise: the award names the team; map via that season's stints
        for tid in FRANCHISES:
            members = []
            for p in players:
                for a in p.awards:
                    if a["DESCRIPTION"] != "NBA Champion" or not a.get("SEASON"):
                        continue
                    y = int(a["SEASON"][:4])
                    teams = {t for yy, t, _ in p.stints if yy == y}
                    if tid in teams and (len(teams) == 1 or FRANCHISES[tid][0].split()[-1] in (a.get("TEAM") or "")):
                        members.append(p)
                        break
            add(f"Won a title with {fr(tid)}", "titles", members)
        for dec in range(1950, 2030, 10):
            add(f"Won a title in the {dec}s", "titles",
                [p for p in players if any(a["DESCRIPTION"] == "NBA Champion" and a.get("SEASON") and dec <= int(a["SEASON"][:4]) + 1 < dec + 10 for a in p.awards)])

    return prompts


def iqr(xs: list[float]) -> float:
    s = sorted(xs)
    n = len(s)
    return s[(3 * n) // 4] - s[n // 4]


def validate(prompts: list[dict]) -> tuple[list[dict], list[tuple[str, str]]]:
    kept, dropped = [], []
    for pr in prompts:
        fames = [p.fame for p in pr["m"]]
        if len(fames) < MIN_ANSWERS:
            dropped.append((pr["t"], f"only {len(fames)} answers"))
        elif iqr(fames) < MIN_SPREAD:
            dropped.append((pr["t"], f"fame spread {iqr(fames):.2f}"))
        else:
            kept.append(pr)
    return kept, dropped


GROUPS = {
    "team": "team", "team-era": "team", "two-teams": "team", "team-season": "team",
    "draft-team": "team", "titles": "team",
    "college": "origin", "draft": "origin",
    "season": "stats", "career": "stats",
    "awards": "history", "era": "history",
    "name": "name",
}
# One day's mix: two franchise prompts, two stat prompts, and one each of the rest.
DAY_SLOTS = ["team", "origin", "stats", "history", "team", "stats", "name"]


def make_schedule(prompts: list[dict], days: int = 730, seed: int = 9,
                  exclude: set[int] | None = None) -> list[list[int]]:
    """Balanced daily schedule. Each group is dealt from its own shuffled deck,
    reshuffled when exhausted, so a prompt never repeats until its group runs out.
    A day also avoids repeating a category when the decks allow it.
    Prompts in `exclude` are never drawn (decks and the fallback both skip them)."""
    import random

    skip = exclude or set()
    rnd = random.Random(seed)
    decks: dict[str, list[int]] = defaultdict(list)
    for i, pr in enumerate(prompts):
        if i not in skip:
            decks[GROUPS[pr["c"]]].append(i)
    fallback = [i for i in range(len(prompts)) if i not in skip]
    queues: dict[str, list[int]] = {g: [] for g in decks}

    def draw(group: str, taken: set[int], used: set[str]) -> int:
        if group not in decks:
            group = rnd.choice(sorted(decks))
        q = queues[group]
        # Prefer a category not yet used today; skipped candidates stay queued.
        for _ in range(2):
            for k, idx in enumerate(q):
                if idx not in taken and prompts[idx]["c"] not in used:
                    return q.pop(k)
            q.extend(rnd.sample(decks[group], len(decks[group])))
        # No fresh category available: accept any prompt not already taken today.
        for k, idx in enumerate(q):
            if idx not in taken:
                return q.pop(k)
        choices = [i for i in fallback if i not in taken]
        if not choices:
            raise ValueError("not enough prompts left after exclusions")
        return rnd.choice(choices)

    schedule = []
    for _ in range(days):
        taken: set[int] = set()
        used: set[str] = set()
        day = []
        for g in DAY_SLOTS[: min(len(DAY_SLOTS), len(prompts))]:
            idx = draw(g, taken, used)
            taken.add(idx)
            used.add(prompts[idx]["c"])
            day.append(idx)
        rnd.shuffle(day)
        schedule.append(day)
    return schedule


PRESEASON_DAYS = 30
PRESEASON_SEED = 2026


def make_preseason(prompts: list[dict], schedule: list[list[int]]) -> list[list[int]]:
    """30 extra puzzles for the archive, dealt by the same rules as the daily schedule
    (no repeated category within a day; a group's prompts don't repeat until it runs out).

    To avoid spoiling the first month of real puzzles, a group skips every prompt it
    has in schedule days 1-30, but only when it still has enough prompts left to fill
    the preseason. Small groups (career/season marks, awards) cycle every few weeks in
    the real schedule anyway, so holding them back would spoil nothing and would only
    force same-category days."""
    from collections import Counter

    first_month = {i for day in schedule[:PRESEASON_DAYS] for i in day}
    size = Counter(GROUPS[p["c"]] for p in prompts)
    need = Counter(DAY_SLOTS)
    held = Counter(GROUPS[prompts[i]["c"]] for i in first_month)
    clear = {g for g in size if size[g] - held[g] >= need[g] * PRESEASON_DAYS}
    exclude = {i for i in first_month if GROUPS[prompts[i]["c"]] in clear}
    return make_schedule(prompts, days=PRESEASON_DAYS, seed=PRESEASON_SEED, exclude=exclude)


def write_preseason(out: Path, prompts: list[dict], schedule: list[list[int]]) -> None:
    (out / "preseason.json").write_text(json.dumps(make_preseason(prompts, schedule), separators=(",", ":")))


def player_rows(players: list[Player]) -> list[list]:
    return [[p.name, p.fame, p.from_year, p.to_year, p.pid] for p in players]


def refresh(players: list[Player], old_players: list[list], old_prompts: list[dict]) -> tuple[list[list], list[dict]]:
    """Recompute fame and prompt answers without moving anything that is already published.

    Player indices are append-only (so saved answers and the schedule stay valid), and
    the prompt list keeps its text, category and order. Returns (players_rows, prompts_rows).
    """
    compute_fame(players)
    by_pid = {p.pid: p for p in players}
    order = [row[4] for row in old_players]
    seen = set(order)
    order += [p.pid for p in sorted((p for p in players if p.pid not in seen), key=lambda p: p.name)]
    new_idx = {pid: i for i, pid in enumerate(order)}

    rows = []
    for pid in order:
        p = by_pid.get(pid)
        if p:
            rows.append([p.name, p.fame, p.from_year, p.to_year, pid])
        else:  # no longer in the index: keep the slot, drop the fame
            old = old_players[new_idx[pid]]
            rows.append([old[0], 0, old[2], old[3], pid])

    members = {pr["t"]: {p.pid for p in pr["m"]} for pr in build_prompts(players)}
    out = []
    for pr in old_prompts:
        if pr["t"] in members:
            answers = sorted(new_idx[pid] for pid in members[pr["t"]])
        else:  # candidate vanished: keep the old answers, mapped through personId
            answers = sorted(new_idx[old_players[i][4]] for i in pr["a"])
        out.append({"t": pr["t"], "c": pr["c"], "a": answers})
    return rows, out


def write_meta(out: Path) -> None:
    """Stamp when the stats were fetched (the player index is re-fetched on every refresh)."""
    import datetime
    fetched = datetime.date.fromtimestamp((RAW / "players.json").stat().st_mtime).isoformat()
    (out / "meta.json").write_text(json.dumps({"statsAsOf": fetched}) + "\n")


def run_refresh(out: Path) -> int:
    paths = {n: out / f"{n}.json" for n in ("players", "prompts", "schedule")}
    missing = [str(f) for f in paths.values() if not f.exists()]
    if missing:
        print("--refresh needs an existing build; missing: " + ", ".join(missing))
        return 1
    old_players = json.loads(paths["players"].read_text())
    old_prompts = json.loads(paths["prompts"].read_text())
    if any(len(r) < 5 for r in old_players):
        print("existing players.json has no personId column; run a normal build first")
        return 1
    players = load_players()
    if not players:
        print("no career data yet; run pipeline/fetch.py first")
        return 1
    rows, prompts = refresh(players, old_players, old_prompts)
    paths["players"].write_text(json.dumps(rows, separators=(",", ":"), ensure_ascii=False))
    paths["prompts"].write_text(json.dumps(prompts, separators=(",", ":"), ensure_ascii=False))
    # schedule.json and preseason.json are deliberately left untouched (preseason only created if missing)
    if not (out / "preseason.json").exists():
        write_preseason(out, prompts, json.loads(paths["schedule"].read_text()))
    write_meta(out)
    fame_changed = sum(1 for o, n in zip(old_players, rows) if o[1] != n[1])
    answers_changed = sum(1 for o, n in zip(old_prompts, prompts) if len(o["a"]) != len(n["a"]))
    print(f"refresh: {len(rows)} players ({len(rows) - len(old_players)} new), "
          f"{fame_changed} changed fame, {answers_changed}/{len(prompts)} prompts changed answer count")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--out", type=Path, default=OUT, help="output directory (default site/data)")
    ap.add_argument("--refresh", action="store_true",
                    help="update fame and answers in an existing build without changing prompts, order or schedule")
    args = ap.parse_args()
    out = args.out
    if args.refresh:
        return run_refresh(out)
    players = load_players()
    if not players:
        print("no career data yet; run pipeline/fetch.py first")
        return 1
    compute_fame(players)
    players.sort(key=lambda p: p.name)
    key = {p.pid: i for i, p in enumerate(players)}
    prompts, dropped = validate(build_prompts(players))
    out.mkdir(parents=True, exist_ok=True)
    (out / "players.json").write_text(json.dumps(player_rows(players), separators=(",", ":"), ensure_ascii=False))
    (out / "prompts.json").write_text(json.dumps(
        [{"t": pr["t"], "c": pr["c"], "a": sorted(key[p.pid] for p in pr["m"])} for pr in prompts],
        separators=(",", ":"), ensure_ascii=False))
    schedule = make_schedule(prompts)
    (out / "schedule.json").write_text(json.dumps(schedule, separators=(",", ":")))
    write_preseason(out, prompts, schedule)
    write_meta(out)
    cats = Counter(pr["c"] for pr in prompts)
    awards = sum(p.has_awards for p in players)
    summary = {
        "players": len(players),
        "players_with_career": sum(p.has_career for p in players),
        "players_with_awards": awards,
        "prompts": len(prompts),
        "dropped": len(dropped),
        "by_category": dict(sorted(cats.items())),
    }
    if out.resolve() == OUT.resolve():
        (ROOT / "data" / "build_summary.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
