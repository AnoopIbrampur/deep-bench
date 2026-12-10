"""Passing Lanes: a 6x8 letter board where every letter belongs to one hidden answer.

Each board has a themed clue, 5-8 theme words, and one "full-court pass": an answer that names
the theme and runs from one side of the board to the opposite side.

A board is kept only if
  - the 48 letters are used exactly once each,
  - every answer can be traced in exactly one set of squares,
  - no lines cross, and
  - no other player who fits the theme can be spelled anywhere on it.

  python3 pipeline/lanes.py            # add days until there are a year's worth
  python3 pipeline/lanes.py --fresh    # start over (only before the game is released)

Published days never change, so this is not part of the nightly refresh.
"""
from __future__ import annotations

import json
import random
import re
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402

OUT = build.OUT / "lanes-schedule.json"
COLS, ROWS, SIZE = 6, 8, 48
DAYS, PRESEASON, SEED = 365, 30, 48
MIN_WORDS, MAX_WORDS, MAX_LEN = 5, 8, 11

NB = [[r2 * COLS + c2 for r2 in range(max(0, r - 1), min(ROWS, r + 2)) for c2 in range(max(0, c - 1), min(COLS, c + 2))
       if (r2, c2) != (r, c)] for r in range(ROWS) for c in range(COLS)]


def letters(s: str) -> str:
    s = re.sub(r"\s+(Jr|Sr|II|III|IV|V)\.?$", "", s.strip())
    s = s.replace("đ", "d").replace("ø", "o").replace("ł", "l").replace("ß", "ss")
    return re.sub(r"[^A-Z]", "", unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode().upper())


# ---------------------------------------------------------------- themes
# franchise -> (clue, the answer that crosses the board)
TEAM = {
    "Atlanta Hawks": ("Birds of prey", "ATLANTAHAWKS"), "Boston Celtics": ("Luck of the Irish", "CELTICS"),
    "Cleveland Cavaliers": ("Defend the Land", "CAVALIERS"), "New Orleans Pelicans": ("Let the good times roll", "NEWORLEANS"),
    "Chicago Bulls": ("Seeing red", "CHICAGOBULLS"), "Dallas Mavericks": ("Everything's bigger here", "MAVERICKS"),
    "Denver Nuggets": ("Mile high", "NUGGETS"), "Golden State Warriors": ("Strength in numbers", "WARRIORS"),
    "Houston Rockets": ("We have liftoff", "ROCKETS"), "LA Clippers": ("Anchors aweigh", "CLIPPERS"),
    "Los Angeles Lakers": ("Purple reign", "LAKERS"), "Miami Heat": ("Feeling hot, hot, hot", "MIAMIHEAT"),
    "Milwaukee Bucks": ("Fear the deer", "MILWAUKEE"), "Minnesota Timberwolves": ("Leaders of the pack", "TIMBERWOLVES"),
    "Brooklyn Nets": ("Nothing but these", "NETS"), "New York Knicks": ("The city that never sleeps", "KNICKS"),
    "Orlando Magic": ("Abracadabra", "ORLANDOMAGIC"), "Indiana Pacers": ("Setting the tempo", "PACERS"),
    "Philadelphia 76ers": ("Brotherly love", "SIXERS"), "Phoenix Suns": ("Rise and shine", "PHOENIXSUNS"),
    "Portland Trail Blazers": ("Rip City", "TRAILBLAZERS"), "Sacramento Kings": ("Royal court", "SACRAMENTO"),
    "San Antonio Spurs": ("Giddy up", "SANANTONIO"), "Oklahoma City Thunder": ("Storm warning", "THUNDER"),
    "Toronto Raptors": ("We the North", "RAPTORS"), "Utah Jazz": ("All that music", "UTAHJAZZ"),
    "Memphis Grizzlies": ("Bear with us", "GRIZZLIES"), "Washington Wizards": ("Casting spells", "WIZARDS"),
    "Detroit Pistons": ("Motor City engine", "PISTONS"), "Charlotte Hornets": ("What's the buzz?", "HORNETS"),
}
# Names that changed: (franchise, decades) -> (clue, answer), or None to skip
OLD = {
    ("Oklahoma City Thunder", (1980, 1990)): ("Boom goes the plane", "SUPERSONICS"),
    ("Washington Wizards", (1980,)): ("Fast, like a speeding…", "BULLETS"),
    ("Brooklyn Nets", (1980, 1990, 2000)): ("Jersey boys", "NEWJERSEY"),
    ("Brooklyn Nets", (2010, 2020)): ("Across the bridge", "BROOKLYN"),
    ("Charlotte Hornets", (2000,)): ("Wild cats", "CHARLOTTE"),
    ("Memphis Grizzlies", (1990,)): None, ("New Orleans Pelicans", (2000,)): ("Let the good times roll", "NEWORLEANS"),
}
COLLEGE = {
    "Duke": ("Cameron Crazies", "BLUEDEVILS"), "North Carolina": ("Carolina blue", "TARHEELS"), "Kentucky": ("Big Blue Nation", "KENTUCKY"),
    "California-Los Angeles": ("Westwood wizards", "UCLABRUINS"), "Kansas": ("Rock Chalk", "JAYHAWKS"), "Connecticut": ("Storrs brand", "HUSKIES"),
    "Arizona": ("Bear down", "WILDCATS"), "Michigan": ("Hail to the victors", "WOLVERINES"), "Michigan State": ("The Izzone", "SPARTANS"),
    "Indiana": ("Candy stripes", "HOOSIERS"), "Syracuse": ("Orange crush", "SYRACUSE"), "Georgetown": ("Hoya what?", "GEORGETOWN"),
    "Louisville": ("Red birds", "CARDINALS"), "Villanova": ("Main Line cats", "VILLANOVA"), "Florida": ("Chomp chomp", "GATORS"),
    "Texas": ("Hook 'em", "LONGHORNS"), "Ohio State": ("O-H-I-O", "BUCKEYES"), "Maryland": ("Fear the turtle", "TERRAPINS"),
    "Nevada-Las Vegas": ("What happens here stays here", "RUNNINREBELS"), "Georgia Tech": ("Ramblin' wreck", "YELLOWJACKETS"),
    "Wake Forest": ("Demon deacons", "WAKEFOREST"), "Memphis": ("Ballin' on Beale Street", "MEMPHIS"), "Marquette": ("Golden eagles", "MARQUETTE"),
    "Arkansas": ("Forty minutes of hell", "RAZORBACKS"), "Louisiana State": ("Bayou Bengals", "TIGERS"), "Alabama": ("Roll Tide", "CRIMSONTIDE"),
    "Notre Dame": ("Wake up the echoes", "FIGHTINGIRISH"), "Illinois": ("Orange Krush", "ILLINI"), "St. John's (NY)": ("Queens' finest", "REDSTORM"),
    "Houston": ("Phi Slama Jama", "COUGARS"), "Washington": ("Seattle's dogs", "HUSKIES"), "Stanford": ("The Farm", "STANFORD"),
    "Southern California": ("Fight on", "TROJANS"), "DePaul": ("Chicago's blue demons", "BLUEDEMONS"), "Cincinnati": ("Clawing their way up", "BEARCATS"),
    "North Carolina State": ("Survive and advance", "WOLFPACK"), "Virginia": ("Wahoowa", "CAVALIERS"), "Tennessee": ("Rocky Top", "VOLUNTEERS"),
    "Purdue": ("All aboard", "BOILERMAKERS"), "Iowa": ("Hawks of the heartland", "HAWKEYES"), "Florida State": ("Tomahawk chop", "SEMINOLES"),
    "Minnesota": ("Golden rodents", "GOPHERS"),
}
# Deep Cuts prompt -> (clue, answer)
FEATS = {
    "Won Rookie of the Year": ("Fresh faces", "TOPROOKIES"), "Won Defensive Player of the Year": ("No easy buckets", "LOCKDOWN"),
    "Won Most Improved Player": ("What a glow-up", "MOSTIMPROVED"), "Won 3+ NBA championships": ("Ring collectors", "DYNASTIES"),
    "Was a No. 1 overall draft pick": ("First off the board", "TOPPICKS"), "Went undrafted and debuted in 1990 or later": ("Nobody called", "UNDRAFTED"),
    "Won an Olympic gold medal": ("Going for gold", "OLYMPICS"), "Made 1,000+ career threes": ("From downtown", "SHARPSHOOTERS"),
    "Blocked 1,000+ career shots": ("Not in my house", "SHOTBLOCKERS"), "Dished 5,000+ career assists": ("Dropping dimes", "PLAYMAKERS"),
    "Grabbed 10,000+ career rebounds": ("Owning the glass", "REBOUNDERS"), "Recorded 1,500+ career steals": ("Sticky fingers", "PICKPOCKETS"),
    "Played in the NBA as a teenager (age 19 or younger)": ("Too young to rent a car", "TEENAGERS"),
    "Played in the NBA after turning 38": ("Senior discount", "OLDHEADS"),
    "Averaged 25+ points in a season (40+ games)": ("Getting buckets", "BUCKETGETTERS"),
    "Spent his whole career (5+ seasons) with one franchise": ("One jersey", "LOYALTY"),
}
# Hand-written boards: clue, crossing answer, words
WORDS = [
    ("Shake and bake", "BALLHANDLING", "CROSSOVER EUROSTEP SPIN HESITATION SHAMGOD SNATCHBACK JABSTEP STEPBACK DRIBBLE FAKE"),
    ("Blow the whistle", "VIOLATIONS", "TRAVEL GOALTEND CARRY CHARGE TECHNICAL FLAGRANT BACKCOURT KICKBALL ILLEGAL PUSH REACH HOLD"),
    ("Up and in", "SHOTTYPES", "FLOATER LAYUP DUNK HOOK FADEAWAY JUMPER BANK SCOOP FINGERROLL TURNAROUND PULLUP"),
    ("Know your floor", "HARDWOOD", "PAINT ELBOW BASELINE CORNER WING BLOCK SIDELINE ARC HALFCOURT LANE BENCH"),
    ("Above the rim", "SLAMDUNKS", "WINDMILL TOMAHAWK REVERSE ALLEYOOP POSTER PUTBACK JAM FLUSH CRADLE"),
    ("X's and O's", "PLAYBOOK", "PICK SCREEN ISOLATION TRIANGLE HORNS FLARE BACKDOOR MOTION PRINCETON ROLL FLOPPY"),
    ("Get a stop", "DEFENSE", "ZONE PRESS STEAL TRAP SWITCH BLOCK BOXOUT HELP DEFLECT HEDGE CONTEST"),
    ("Read the line", "BOXSCORE", "POINTS ASSISTS REBOUNDS STEALS BLOCKS FOULS MINUTES TURNOVERS THREES"),
    ("Game night", "ATTHEARENA", "MASCOT ANTHEM HOTDOG JUMBOTRON USHER TICKET ORGAN FANS NACHOS POPCORN SEATS"),
    ("Right coast", "EASTERN", "BULLS HEAT MAGIC HAWKS NETS PISTONS KNICKS CELTICS BUCKS PACERS RAPTORS HORNETS WIZARDS"),
    ("Left coast, mostly", "WESTERN", "SPURS JAZZ SUNS KINGS LAKERS ROCKETS THUNDER CLIPPERS NUGGETS WARRIORS BLAZERS GRIZZLIES"),
    ("Call me by my name", "NICKNAMES", "MAMBA DIESEL ADMIRAL MAILMAN ICEMAN WORM PISTOL DREAM ANSWER TRUTH GLOVE MICROWAVE STILT"),
    ("Who's got next?", "PICKUPGAME", "SKINS SHIRTS CHECK HORSE WINNERS CHAINS ASPHALT HUSTLE PARK KNOCKOUT"),
    ("Lights, camera, hoops", "HOOPMOVIES", "HOOSIERS SPACEJAM HUSTLE SEMIPRO GLORYROAD BLUECHIPS LIKEMIKE UNCLEDREW EDDIE"),
    ("Lace 'em up", "SNEAKERS", "NIKE ADIDAS REEBOK PUMA CONVERSE ANTA FILA JORDAN LINING STARBURY"),
    ("Gone but not forgotten", "OLDTEAMS", "SONICS BULLETS BRAVES ROYALS BOBCATS NATIONALS ZEPHYRS STAGS BOMBERS CAPITOLS"),
    ("Clipboard club", "COACHES", "RILEY POPOVICH AUERBACH SPOELSTRA KERR SLOAN NELSON DALY WILKENS KARL RIVERS THIBODEAU"),
    ("Passport stamps", "COUNTRIES", "SERBIA GREECE SLOVENIA FRANCE CANADA SPAIN GERMANY CAMEROON ARGENTINA LATVIA"),
    ("In the locker", "UNIFORM", "JERSEY SHORTS SNEAKERS HEADBAND SLEEVE SOCKS WARMUPS GOGGLES WRISTBAND"),
    ("Putting in work", "PRACTICE", "LAYUPS SPRINTS WEIGHTS FILM SCRIMMAGE DRILLS STRETCH SHOOTING LINES"),
    ("Front office talk", "CONTRACTS", "ROOKIE MINIMUM EXTENSION BUYOUT TRADE WAIVER OPTION AGENT SALARY LOTTERY"),
    ("Down to the wire", "CRUNCHTIME", "BUZZER OVERTIME CLUTCH TIMEOUT INBOUND HEAVE COMEBACK FOUL DAGGER"),
    ("One shining month", "MARCHMADNESS", "BRACKET UPSET CINDERELLA SEED BUBBLE DANCE BUSTER REGION"),
    ("Who's on the floor?", "POSITIONS", "GUARD CENTER FORWARD SWINGMAN WING STRETCH SIXTHMAN STARTER BIGMAN"),
    ("All-Star Saturday", "ALLSTAR", "DUNK SKILLS THREES JUDGES CONTEST CELEBRITY EAST WEST ROOKIES VOTES"),
    ("Second season", "PLAYOFFS", "SERIES SWEEP FINALS ROUND SEEDS BRACKET GAMESEVEN TROPHY RINGS UPSET BANNER"),
]


def themes(players) -> list[dict]:
    fame = {p.pid: p.fame for p in players}
    out = []

    def add(kind, tid, clue, span, members, floor, regulars=None):
        best = {}
        for p in members if regulars is None else regulars:
            w = letters(p.last)
            if fame[p.pid] >= floor and 4 <= len(w) <= MAX_LEN and (p.to_year >= 1985 or fame[p.pid] >= 0.75) and w not in span and span not in w:
                if w not in best or fame[p.pid] > fame[best[w].pid]:
                    best[w] = p
        pool = [(w, p.name, fame[p.pid]) for w, p in best.items()]
        out.append({"kind": kind, "id": tid, "clue": clue, "span": span, "pool": pool, "ban": {letters(p.last) for p in members}})

    for tid, (team, _) in build.FRANCHISES.items():
        for dec in (1980, 1990, 2000, 2010, 2020):
            clue, span = TEAM[team]
            skip = False
            for (t, decs), v in OLD.items():
                if t == team and dec in decs:
                    if v is None:
                        skip = True
                    else:
                        clue, span = v
            members = [p for p in players if any(t == tid and dec in build.decades(y) for y, t, _ in p.stints)]
            if not skip and len(span) >= 6:
                add("team", f"{team} {dec}", f"{clue}, {dec}s", span, members, 0.42,
                    [p for p in members if sum(build.num(r["GP"]) for y, t, r in p.stints if t == tid and dec in build.decades(y)) >= 100])

    titles = defaultdict(list)
    for p in players:
        for a in p.awards:
            if a["DESCRIPTION"] == "NBA Champion":
                titles[int(a["SEASON"][:4]) + 1, a["TEAM"]].append(p)
    nick = {team.split()[-1]: span for team, (_, span) in TEAM.items()} | {"SuperSonics": "SUPERSONICS", "Bullets": "BULLETS"}
    for (year, team), members in titles.items():
        span = nick.get((team or "x").split()[-1])
        if year >= 1980 and span and len(span) >= 6:
            add("title", f"title {year}", f"Champions, {year}", span, members, 0.3)

    by_id = {p.pid: p for p in players}
    rows = json.loads((build.OUT / "players.json").read_text())
    prompts = {q["t"]: [by_id[rows[i][4]] for i in q["a"] if rows[i][4] in by_id] for q in json.loads((build.OUT / "prompts.json").read_text())}
    for school, (clue, span) in COLLEGE.items():
        add("college", school, clue, span, prompts[f"Went to college at {school}"], 0.4)
    for text, (clue, span) in FEATS.items():
        add("feat", text, clue, span, prompts[text], 0.52)
    first = defaultdict(list)
    for p in players:
        first[p.first].append(p)
    for name, members in first.items():
        if sum(fame[p.pid] >= 0.46 for p in members) >= 8 and 3 <= len(name) <= 7:
            add("name", name, "On a first-name basis", f"NAMED{name.upper()}", members, 0.46)
    for clue, span, words in WORDS:
        pool = [(w, "", 0.6) for w in words.split() if len(w) >= 4]
        out.append({"kind": "words", "id": clue, "clue": clue, "span": span, "pool": pool, "ban": set()})
    for t in out:
        assert 6 <= len(t["span"]) <= 15, t["span"]
    return [t for t in out if len(t["pool"]) >= MIN_WORDS]


# ---------------------------------------------------------------- boards
def crossing(a, b):
    """The other diagonal of the 2x2 block a step uses, or None for a straight step."""
    if abs(a - b) in (1, COLS):
        return None
    ra, ca, rb, cb = a // COLS, a % COLS, b // COLS, b % COLS
    return frozenset((ra * COLS + cb, rb * COLS + ca))


class Snake:
    """A random path through all 48 squares that never crosses itself, kept moving by
    re-joining one end to a neighbour and flipping the loop that makes (a backbite)."""

    def __init__(self, rng):
        self.rng = rng
        self.path = [r * COLS + (c if r % 2 == 0 else COLS - 1 - c) for r in range(ROWS) for c in range(COLS)]
        self.diag = set()
        self.stir(4000)

    def stir(self, n):
        rng = self.rng
        for _ in range(n):
            if rng.random() < 0.5:
                self.path.reverse()
            p = self.path
            end = p[-1]
            c = rng.choice(NB[end])
            if c == p[-2]:
                continue
            i = p.index(c)
            old = frozenset((c, p[i + 1]))
            x = crossing(c, end)
            if x and x in self.diag and x != old:
                continue
            self.diag.discard(old)
            if x:
                self.diag.add(frozenset((c, end)))
            p[i + 1:] = p[i + 1:][::-1]


def spans(a, b):
    ra, ca, rb, cb = a // COLS, a % COLS, b // COLS, b % COLS
    return {ra, rb} == {0, ROWS - 1} or {ca, cb} == {0, COLS - 1}


def split(rng, words, total):
    """Words (in random order) whose lengths add to total, and the rest; None if impossible."""
    for _ in range(12):
        order = words[:]
        rng.shuffle(order)
        head, n = [], 0
        for w in order:
            if n + len(w) <= total:
                head.append(w)
                n += len(w)
        if n == total:
            tail = [w for w in order if w not in head]
            return head, tail
    return None


def lay_out(rng, snake, span, words, tries=300):
    """{word: path} covering all 48 squares, or None."""
    ok = sums([len(w) for w in words])
    L = len(span)
    for _ in range(tries):
        snake.stir(60)
        p = snake.path
        cuts = [k for k in ok if k + L <= SIZE and spans(p[k], p[k + L - 1])]
        if not cuts:
            continue
        k = rng.choice(cuts)
        parts = split(rng, words, k)
        if not parts:
            continue
        paths, at = {}, 0
        for w in [*parts[0], span, *parts[1]]:
            seg = p[at:at + len(w)]
            at += len(w)
            if w == span:  # read left to right, or top to bottom
                flip = seg[0] % COLS > seg[-1] % COLS if {seg[0] % COLS, seg[-1] % COLS} == {0, COLS - 1} else seg[0] > seg[-1]
            else:
                flip = rng.random() < 0.5
            paths[w] = seg[::-1] if flip else seg
        return paths
    return None


def traces(grid, word, cap=3):
    """Distinct sets of squares that spell word (up to cap)."""
    found = set()

    def go(path):
        if len(path) == len(word):
            found.add(frozenset(path))
            return
        for c in NB[path[-1]]:
            if len(found) < cap and grid[c] == word[len(path)] and c not in path:
                go(path + [c])
    for c in range(SIZE):
        if grid[c] == word[0]:
            go([c])
    return found


def pick_words(rng, theme, used):
    need = SIZE - len(theme["span"])
    pool = theme["pool"]
    for _ in range(400):
        # favour the famous, and names this theme hasn't used yet
        order = sorted(pool, key=lambda x: rng.random() ** (1 / (x[2] ** 3 * (0.05 if x[0] in used else 1))), reverse=True)
        chosen, total = [], 0
        for w, name, _ in order:
            if total + len(w) <= need and len(chosen) < MAX_WORDS and need - total - len(w) not in (1, 2, 3):
                chosen.append((w, name))
                total += len(w)
            if total == need:
                break
        if total == need and len(chosen) >= MIN_WORDS:
            return chosen
    return None


def sums(lengths):
    s = {0}
    for n in lengths:
        s |= {x + n for x in s}
    return s


def make_board(rng, snake, theme, used, tries=1500):
    # most layouts can spell some answer two ways, so this takes many goes
    for n in range(tries):
        if n % 100 == 0:
            chosen = pick_words(rng, theme, used)
        if not chosen:
            return None
        words = [w for w, _ in chosen]
        paths = lay_out(rng, snake, theme["span"], words)
        if not paths:
            continue
        grid = [""] * SIZE
        for w, path in paths.items():
            for ch, c in zip(w, path):
                grid[c] = ch
        if any(len(traces(grid, w, 2)) != 1 for w in paths):
            continue
        extra = ({w for w, _, _ in theme["pool"]} | {b for b in theme["ban"] if len(b) >= 4}) - set(paths)
        if any(traces(grid, w, 1) for w in extra):
            continue
        return {"c": theme["clue"], "g": "".join(grid), "s": [theme["span"], paths[theme["span"]]],
                "w": [[w, name, paths[w]] for w, name in chosen]}
    return None


def main():
    rng = random.Random(SEED)
    players = build.load_players()
    rows = json.loads((build.OUT / "players.json").read_text())
    fame = {r[4]: r[1] for r in rows}
    for p in players:
        p.fame = fame.get(p.pid, 0)
    old = json.loads(OUT.read_text()) if OUT.exists() and "--fresh" not in sys.argv else {"days": [], "preseason": []}
    ts = themes(players)
    snake = Snake(rng)
    boards, rounds = [], 0
    need = DAYS + PRESEASON - len(old["days"]) - len(old["preseason"])
    used = defaultdict(set)
    while len(boards) < need and rounds < 6:
        for t in rng.sample(ts, len(ts)):
            if rounds >= (2 if t["kind"] in ("words", "college", "name") else 4):
                continue
            b = make_board(rng, snake, t, used[t["id"]])
            if not b:
                continue
            ws = {w for w, _, _ in b["w"]}
            if rounds and len(ws & used[t["id"]]) > len(ws) // 2:
                continue  # too much like last time
            used[t["id"]] |= ws
            boards.append((rounds, t["kind"], t["id"], b))
        rounds += 1
        print("round", rounds, "boards", len(boards), flush=True)
    assert len(boards) >= need, f"only {len(boards)} of {need}"
    # first-round boards first, so a theme's second visit is far from its first; mix the kinds
    boards = boards[:need]
    out, recent, spans_seen = [], [], []
    while boards:
        head = boards[:60]
        i = next((i for i, b in enumerate(head) if b[1] not in recent[-2:] and b[3]["s"][0] not in spans_seen[-14:]), 0)
        b = boards.pop(i)
        recent.append(b[1])
        spans_seen.append(b[3]["s"][0])
        out.append(b[3])
    pre = PRESEASON - len(old["preseason"])
    step = len(out) // pre if pre else 0
    take = {i * step for i in range(pre)}
    old["preseason"] += [b for i, b in enumerate(out) if i in take]
    old["days"] += [b for i, b in enumerate(out) if i not in take]
    OUT.write_text(json.dumps(old, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"lanes: {len(old['days'])} days, {len(old['preseason'])} preseason")


if __name__ == "__main__":
    main()
