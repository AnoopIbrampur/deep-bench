"""Players a fan would name must count (regression list from the 2026-12-09 snub audit)."""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
import build  # noqa: E402

CASES = {
    "Went to college at Nevada-Las Vegas": ["Derrick Jones Jr."],      # undrafted
    "Went to college at Ohio State": ["Jae'Sean Tate"],                # undrafted
    "Went to college at Kansas": ["Wilt Chamberlain"],                 # territorial pick
    "Won a title in the 1970s": ["Willis Reed", "Walt Frazier"],       # the 1969-70 title was won in 1970
    "Won a title in the 2000s": ["Kobe Bryant", "Shaquille O'Neal"],
    "Won a title in the 2020s": ["Anthony Davis"],                     # the 2019-20 title was won in 2020
    "Won an Olympic gold medal": ["Luis Scola", "Darrall Imhoff"],
    "Played for the Golden State Warriors (incl. Philadelphia & San Francisco Warriors) in the 1960s": ["Wilt Chamberlain"],
}


class AnswersTest(unittest.TestCase):
    def test_a_season_counts_for_both_decades_it_touches(self):
        self.assertEqual(build.decades(1999), {1990, 2000})
        self.assertEqual(build.decades(2004), {2000})

    def test_nobody_obvious_is_missing(self):
        out = ROOT / "site" / "data"
        rows = json.loads((out / "players.json").read_text())
        prompts = {p["t"]: {rows[i][0] for i in p["a"]} for p in json.loads((out / "prompts.json").read_text())}
        for text, names in CASES.items():
            for n in names:
                self.assertIn(n, prompts[text], text)
        self.assertNotIn("Willis Reed", prompts["Won a title in the 1960s"])


if __name__ == "__main__":
    unittest.main()
