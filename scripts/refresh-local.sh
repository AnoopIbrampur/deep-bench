#!/usr/bin/env bash
# Refresh active players' stats from this machine and publish.
# stats.nba.com doesn't answer requests from GitHub's cloud runners, so the
# refresh runs locally. Puzzles stay fixed: only answers and fame change.
set -euo pipefail
# launchd starts with a bare PATH; add Homebrew so node/npm resolve.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
echo "== $(date) =="
cd "$(dirname "$0")/.."
# --autostash: a run that dies halfway (network drop) leaves fetched files behind; don't let them block the next night.
git pull -q --rebase --autostash
.venv/bin/python pipeline/fetch.py refresh
# Once a week, how often people look each player up (drives fame). A Wikipedia hiccup keeps last week's numbers.
if [ -z "$(find data/raw/lookups.json -mtime -7 2>/dev/null)" ]; then
  python3 pipeline/lookups.py || echo "lookups failed; keeping the old ones"
fi
.venv/bin/python pipeline/build.py --refresh
.venv/bin/python pipeline/scout.py
python3 pipeline/crossover.py
python3 pipeline/squads.py
.venv/bin/python pipeline/starting.py
python3 -m unittest discover -s tests -p 'test_*.py' -q
npm test --silent >/dev/null
git add site/data data/raw data/build_summary.json
if git diff --cached --quiet; then
  echo "no changes"
  exit 0
fi
git commit -qm "Refresh active player stats ($(date +%F))"
git push -q
echo "refreshed and pushed"
