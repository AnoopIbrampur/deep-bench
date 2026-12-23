# Deep Bench

**Daily basketball games.** Play: **https://anoopibrampur.github.io/deep-bench/**

Pick a game from the hub. Everyone gets the same puzzles on the same local date,
new ones drop at local midnight, and every game has an archive of past days.

- **[Deep Cuts](https://anoopibrampur.github.io/deep-bench/cuts/)**: seven prompts, a
  24-second shot clock on each. Name an NBA player who fits; the more obscure, the more points.
- **[Scouting Report](https://anoopibrampur.github.io/deep-bench/scout/)**: guess the
  mystery current NBA player in 8 tries. Each guess shows how close you are on team,
  conference, division, position, height, age and number.
- **[Crossover](https://anoopibrampur.github.io/deep-bench/crossover/)**: a 3×3 grid with
  a team or feat on every row and column. Fill each square with a player who fits both,
  in 9 shots; deeper cuts score more.
- **[Squads](https://anoopibrampur.github.io/deep-bench/squads/)**: sixteen players, four
  hidden links. Sort them into groups of four before you make four mistakes.
- **[Perfect Season](https://anoopibrampur.github.io/deep-bench/perfect/)**: five spins of a
  team and a decade. Draft one player from each and see if your five can go 82–0.
- **[Passing Lanes](https://anoopibrampur.github.io/deep-bench/lanes/)**: connect letters to
  find the NBA names hiding on the board. One answer runs the full court and names the theme.
- **[Starting Five](https://anoopibrampur.github.io/deep-bench/starting/)**: name the five most
  famous players who fit each prompt. Three strikes and the board is over.
- **[One of One](https://anoopibrampur.github.io/deep-bench/one/)**: you get an NBA player and
  make the category. Pick one or two facts he fits; the fewer players in NBA history who fit,
  the more you score, and a category only he fits is worth 100.

## Deep Cuts

The most famous player who fits scores **1**, the most obscure scores **100**,
and a wrong answer scores **0**.

> *Played for the Boston Celtics* → Larry Bird is worth 1 point, Brian Scalabrine
> about 46, and Don Eliason (one season, 1946–47) 100.

## How it works

```
stats.nba.com ──fetch.py──▶ data/raw/ (one JSON per player, resumable, committed)
     │                         │
     │                     build.py
     │                         │
     │       site/data/players.json         name, fame, years
     │       site/data/prompts.json         prompt text + every valid answer
     │       site/data/schedule.json        two years of balanced daily puzzles
     │       site/data/preseason.json       30 extra puzzles for the archive
     │
     └──scout.py──▶ data/raw/scout/ (30 rosters + standings, committed)
                    site/data/scout-players.json   current players: team, position, height, birth date, number
                    site/data/scout-schedule.json  two years of mystery players + 30 preseason
     prompts + players ──crossover.py──▶ site/data/crossover-schedule.json  two years of fillable grids
     careers + team records ──perfect.py, perfect-schedule.mjs──▶ site/data/perfect-*.json
     careers + prompts ──lanes.py─────▶ site/data/lanes-schedule.json      a year of letter boards
     careers + lookups ─starting.py──▶ site/data/starting.json            a year of top fives
     prompts + players ──squads.py────▶ site/data/squads-schedule.json     two years of boards
     lookups + prompts ──one.py───────▶ site/data/one.json                 a year of five-player days
                               │
  site/ (static HTML/CSS/JS, no build step) ──▶ GitHub Pages
  index.html = hub · cuts/ = Deep Cuts · scout/ = Scouting Report · crossover/ = Crossover · squads/ = Squads · perfect/ = Perfect Season · lanes/ = Passing Lanes · starting/ = Starting Five · one/ = One of One
```

**Who counts.** The lists lean generous. A college prompt takes anyone who went there,
drafted or not. A season counts for every decade it touches (1999–00 is both the 1990s and
the 2000s), while a title counts for the year it was won. Nicknames, old names and short first
names ("Penny Hardaway", "Ron Artest", "Steph Curry") all match. ABA seasons don't count, and
prompts about the four ex-ABA franchises say so.

**Fame score.** Fame means how well known a player is today. It is led by how often people
look him up: his median daily English Wikipedia views over 60 days (`lookups.py`; Wikidata links
each NBA player ID to its article, so there's no name matching). His career nudges that:
`ln(views + 1) + 0.9 × career`, where the career score is a percentile blend of games (25%),
points (25%), minutes (10%; for pre-1951 players, whose minutes weren't recorded, games stand in)
and hardware (40%: All-Star picks, All-NBA teams, MVPs, Finals MVPs, the Hall of Fame, log-scaled
so peak legends aren't flattened to the level of long careers). The ranking is then spread over the
career score's own 0–1 values, so cutoffs elsewhere keep their meaning. A player with no linked
article gets the typical views of players with a similar career, and three players looked up
mostly for who they married are marked down. Until 2026-12-14 fame was the career score alone,
which ranked Jared McCain 2,378th and George Gervin 51st even though McCain is looked up about
twice as often; now they're 267th and 298th, and Victor Wembanyama is 11th.

**Rarity score.** An answer is ranked only against the other players who also
fit that prompt: `1 + 99 × (share of valid answers more famous than you)`.
Every prompt runs the full 1–100 range, whether 30 players fit or 1,000.

**Prompts.** Each prompt is a predicate computed from the fetched data, so
every valid answer can be checked. They cover franchises (counting every
city and name), franchise × decade, players who suited up for two given
franchises, draft (college, team, pick, undrafted), single-season and rookie marks (40+ games),
career totals, mid-season trades, scoring for several franchises, awards and titles, debut
decades, team records (a 65-win team, a 20-win team), teammates of the 76 best-known players
("Was a teammate of Zion Williamson"), and name games. The build drops any prompt with
fewer than 25 valid answers or too little fame spread. Each day gets one franchise prompt,
one draft or college prompt, two stat prompts, and one each of history, teammates and names,
so a stat prompt comes back about every five weeks.

**Adding prompts.** `build.py --extend` appends any new prompt that passes validation and
re-deals only the days after tomorrow (tomorrow's puzzle is already live east of here), so
published days, the preseason pack and every existing prompt's index stay as they were.
Never run a plain `build.py` on the live data: it re-sorts players and rewrites the whole schedule.

**Archive.** Every past day can be replayed from the Archive (`#d/N`), plus a
30-puzzle preseason pack (`#p/N`) so the archive wasn't empty at launch. The
preseason uses the daily rules (no repeated category in a day), and its
franchise prompts stay clear of the first month of daily puzzles so nothing is
spoiled. Archive plays are saved, but they never count toward your streak or stats.

**Name matching.** Forgiving: accents, punctuation and Jr./III are ignored,
small typos are forgiven when the closest name is unambiguous, and a last name
alone works only if one NBA player ever had it. Names are matched against *all*
players, so a common surname can't sneak through. Suggestions appear as you type,
in alphabetical order so they never hint at who's rare (no years, teams or fame),
and they're off for prompts about names.

## Scouting Report

**Rosters.** Team rosters and standings from stats.nba.com give every current
player's team, conference, division, position, height, birth date and jersey number
(525 players on 2026-12-09). Any of them can be guessed, with suggestions as you type.

**The mystery player** can be any current player with complete data (523 of 525), in a
fixed, randomised two-year schedule that uses everyone before anyone repeats, so some days
are superstars and some are deep bench. A 30-player preseason pack fills the archive at launch.

**Clues.** Team, conference and division either match or don't. Position is close
when it shares a letter (G, F, C). Height, age and number are close within 2, with
an arrow pointing toward the mystery player's value. Age is worked out on the
puzzle's date, so archive puzzles stay the same. The nightly refresh updates
rosters, so trades show up the next day; a scheduled mystery player who leaves the
league keeps his last team.

## Crossover

**Criteria.** Rows and columns come from Deep Cuts' checked prompts, using only single
facts: a franchise, a college, a draft fact, an award, a season or career milestone, or a
decade played. Combined prompts (two teams, team plus decade) are left out because a
square already combines two criteria.

**Every grid is fair when it is made.** `crossover.py` only keeps a grid if every square has
at least 4 valid players including one well-known one, no criterion simply implies the
other, and 9 different players can fill all 9 squares (checked with a bipartite matching).
The schedule stores criteria by their text; the page works out each square's answers from
the current data, so players who qualify later are accepted too.

**The grid is sixteen boxes of one size.** Teams appear as their logos and every other
criterion in the scoreboard font, a big part with a small caption ("25+" over "PPG season").
The page adds them when it draws a grid, so past, present and future days all get them and the
schedule file only holds text. Logos load from the NBA's own server; if one can't, the team's
name takes its place.

**Scoring.** 9 shots for the whole grid; a wrong player costs a shot and a player can be
used once. A correct square scores 1–100 by rarity, exactly like Deep Cuts: the most
famous player who fits scores 1, the deepest cut 100. After the game every square shows
how many players fit, the most famous and the deepest cut.

## Squads

**One answer per player.** A board is four criteria from Deep Cuts' prompts (franchises,
colleges, titles, draft facts, narrow awards and milestones, or a shared first name) with
four players each. `squads.py` only keeps a board if every one of the 16 players fits
exactly one of its four criteria, checked against each criterion's full answer list, so
there is exactly one solution.

**Names you can place.** Tiles are players whose careers ended in 1992 or later with a
solid fame score, 80s stars, or all-time legends; players who share a name with someone
else are left out. When fame moves, the nightly run redraws any future board with a tile
that no longer qualifies; boards already live stay as they were. Levels 1–4 go from the most familiar link (a franchise) to the
trickiest (a season stat or a first name).

**Hints.** Three a board, and they never cost a mistake. The first shows the link of the
easiest group you haven't found, a second on the same group lights up two of its players.
Hints show in the shared result, and a board solved with any isn't counted as perfect.

**Staying fair.** Active players' records change: a trade or a title could let a tile fit a
second group. Every nightly run re-checks the days that haven't gone live and redraws any
that broke; days already played are never touched.

## Perfect Season

**The simulator.** `perfect.py` scales every player-season since the 1960s to its season's
league average, then fits five category weights (scoring, shooting, playmaking, rebounding,
defense) to 1,380 real team seasons since 1976–77. On those teams its prediction misses by 7.4
wins on average; on 215 earlier teams it never saw, by 8.5, usually too high. Each weight has
a floor, so every category matters in the game.

**The game scale.** An average real five is 41–41. The win scale above that is a game design
choice, not a forecast: it's set so a near-ideal five from the day's spins goes 82–0. There
is no luck. The same five always get the same record.

**Every day can go 82–0.** `perfect-schedule.mjs` keeps a day only if some lineup reaches
82–0 without the timeout, and taking the best available player every round doesn't (79 wins at
most). It uses the same scoring code as the page.

**Limits.** Steals and blocks before 1973–74 are estimated from rebounds, assists and size.
The pool holds completed seasons only, so it's rebuilt by hand once a year.

## Passing Lanes

**Every letter counts.** `lanes.py` draws one random path through all 48 squares that never
crosses itself, then cuts it into the day's words, with the full-court pass landing on two
opposite sides.

**One solution.** A board is kept only if each answer can be traced in exactly one set of
squares, and no other player who fits the theme can be spelled anywhere on it. About 35 other
NBA last names can be found on a typical board; those earn assists.

**Themes.** Title teams since 1980, franchises by decade, colleges, career feats and shared
first names come from the data. The clues, and 26 boards of basketball words, are hand-written.

## Starting Five

**Who counts as famous.** Each player's median daily English Wikipedia views over 60 days,
multiplied by the square of the shared fame score, so a viral rookie doesn't outrank an All-Star. Three players who are mostly
looked up for who they married are marked down by hand.

**Clear top fives only.** A prompt is used only if fifth place beats sixth by at least 20%, and
the same five players come out on top whether careers are weighted lightly or heavily. Of about
1609 prompts, 301 pass. Page views still lean toward current players.

## One of One

**Scoring.** Each of the day's five players is worth up to 100: `max(5, round(100 × (1 − ln(n) / ln(1000))))`
where `n` is how many players fit your category. One player is 100, two is 90, five is 77, 25 is 53,
100 is 33. A wrong fact costs 20, and the third wrong fact on a player leaves him at 0. The count is
stored when you lock a fact, so a nightly data refresh never changes a score you already earned.

**Facts.** Every prompt in `prompts.json` except names, two-team ones and anything his on-screen career years give away.
The count for two facts is the number of players in both lists. The picker never sorts or marks
facts by truth or by count; after the player is done, the end panel names who else fits and the
rarest category the data holds for him (the smallest count over every one fact and every pair).

**Who shows up.** `one.py` takes the 300 most looked-up players (the same Wikipedia-views score
Starting Five uses) who fit at least 18 facts. The first 75 are stars; each day has two stars and
three others, and a star never comes back within 25 days or anyone else within 50. The schedule is
written once and is not part of the nightly refresh.

## Run it

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python pipeline/fetch.py all      # slow: ~10k throttled calls, resumable
python3 pipeline/lookups.py                 # Wikipedia page views: drives fame (the nightly job refreshes it weekly)
.venv/bin/python pipeline/build.py          # first build only; afterwards --refresh, or --extend to add prompts
.venv/bin/python pipeline/scout.py          # Scouting Report: ~31 calls (rosters + standings)
python3 pipeline/crossover.py               # Crossover grids (no network)
python3 pipeline/squads.py                  # Squads boards; re-checks future days (no network)
.venv/bin/python pipeline/perfect.py        # Perfect Season pool + win model (no network)
node pipeline/perfect-schedule.mjs          # Perfect Season spins
python3 pipeline/lanes.py                   # Passing Lanes boards (no network)
.venv/bin/python pipeline/starting.py       # Starting Five: refresh who fits each prompt
.venv/bin/python pipeline/one.py            # One of One: writes the schedule only if it is missing (--fresh before release)
python3 -m http.server -d site 8000
```

Tests: `npm test` (game logic and data consistency) and
`python3 -m unittest discover -s tests -p 'test_*.py'` (build step).

## Data coverage

Full build from stats.nba.com on 2026-12-09 (regular season, 1946–47 to 2026–27 so far):

- **5,187** players who appeared in an NBA game. All are recognised by name.
- **5,186** have full career stats. The one gap is Corey Williams (1992–93):
  stats.nba.com returns an error for him, so he's matchable but counts toward no prompt.
- **21** of those (mostly recent two-way players) have no regular-season rows at
  stats.nba.com yet. They're recognised by name but can't be an answer until they appear.
- Every player's season-by-season games add up to their career total, with **0 mismatches**.
  Year ranges come from the seasons themselves, because the index's ranges were off for 23 players.
- **5,187** have award histories (All-Star, All-NBA, MVP, titles, Hall of Fame…).
- **646** prompts passed validation (25+ valid answers and a real fame spread);
  604 candidates were dropped. Counts by type are in `data/build_summary.json`.
  **326** more were added on 2026-12-14 with `--extend`, for **972** in all.
- Spot-checked against known facts before publishing (career points for Kareem,
  Jordan, Wilt and LeBron; title and MVP counts; undrafted players; mid-season trades;
  franchise relocations; titles by franchise). All matched.

**Staying current.** `scripts/refresh-local.sh` re-fetches every active player
(~520) and all 30 rosters, re-fetches Wikipedia views once a week, recomputes fame and answer
lists, runs the tests, and commits and pushes,
which redeploys the site. It never adds, drops or reorders prompts, so a day's puzzle can't
change under you. It runs locally because stats.nba.com times out when called from
GitHub-hosted runners (tested 2026-12-09). The `refresh.yml` workflow is kept as a
manual-only fallback.

On the maintainer's Mac it runs nightly at 6:00 via launchd
(`scripts/com.deepbench.refresh.plist`; log at `~/Library/Logs/deep-bench-refresh.log`).
To install it elsewhere:

```bash
sed -e "s|__REPO__|$PWD|" -e "s|__HOME__|$HOME|g" scripts/com.deepbench.refresh.plist > ~/Library/LaunchAgents/com.deepbench.refresh.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.deepbench.refresh.plist
```

To stop it: `launchctl bootout gui/$(id -u)/com.deepbench.refresh`.

## Credits

Player data from stats.nba.com via [nba_api](https://github.com/swar/nba_api).
Not affiliated with the NBA; team logos belong to their teams. The mechanic, where rarer correct answers score
more, is a classic trivia idea; Scouting Report uses the familiar guess-the-player
format, Crossover the familiar two-criteria grid and Squads the familiar
find-the-groups puzzle. All are original games built around those ideas.

MIT licensed.
