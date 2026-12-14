"""How often people look each player up: typical (median) daily English Wikipedia page views
over the last 60 days. A median, so one big game or an obituary doesn't decide it.

  python3 pipeline/lookups.py     # writes data/raw/lookups.json  {NBA player id: views a day}

Wikidata links NBA ids to articles, so no name matching. The nightly job runs it once a week.
"""
import json
import statistics
import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "raw" / "lookups.json"
UA = "nba-trivia-build/1.0"
QUERY = """SELECT ?id ?t WHERE { ?p wdt:P3647 ?id . ?a schema:about ?p ;
  schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?t . }"""


def get(url, params):  # curl: the system Python has no CA certificates
    args = [x for k, v in params.items() for x in ("--data-urlencode", f"{k}={v}")]
    for wait in (30, 60, 120, None):
        r = subprocess.run(["curl", "-s", "-m", "90", "-w", "\n%{http_code}", "-A", UA,
                            "-H", "Accept: application/sparql-results+json, application/json", *args, url],
                           capture_output=True, text=True)
        body, _, code = r.stdout.rpartition("\n")
        if code == "200":
            return json.loads(body)
        assert wait, f"HTTP {code}"
        print(f"HTTP {code}, waiting {wait}s", flush=True)
        time.sleep(wait)


def main():
    found = get("https://query.wikidata.org/sparql", {"query": QUERY})["results"]["bindings"]
    title = {b["id"]["value"]: b["t"]["value"] for b in found}
    # Skip the obscure: nobody under 0.3 on our own fame score is a top-five answer, unless he's new.
    rows = json.loads((ROOT / "site/data/players.json").read_text())
    ids = [str(r[4]) for r in rows if str(r[4]) in title and (r[1] >= 0.3 or r[3] >= 2023)]
    out = {}
    for k in range(0, len(ids), 50):
        batch = {title[i]: i for i in ids[k:k + 50]}
        more = {}
        while more is not None:
            res = get("https://en.wikipedia.org/w/api.php", {
                "action": "query", "format": "json", "formatversion": 2, "prop": "pageviews", "pvipdays": 60,
                "maxlag": 5, "titles": "|".join(batch), **more})
            assert "error" not in res, res
            for page in res["query"]["pages"]:
                days = [v for v in (page.get("pageviews") or {}).values() if v is not None]
                if days:
                    out[batch[page["title"]]] = round(statistics.median(days))
            more = res.get("continue")
            time.sleep(1)
    OUT.write_text(json.dumps(out) + "\n")
    print(f"lookups: {len(out)} of {len(ids)} players")


if __name__ == "__main__":
    main()
