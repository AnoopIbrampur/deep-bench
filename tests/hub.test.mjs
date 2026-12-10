import test from "node:test";
import assert from "node:assert/strict";
import { cutsStatus, cutsMeta, scoutMeta, crossoverMeta, squadsMeta, perfectMeta, lanesMeta, startingMeta, oneMeta, dateTag, clockLine, liveCount, GAMES } from "../site/js/hub.js";

test("cutsStatus: no state is New today / Play", () => {
  assert.deepEqual(cutsStatus(null, 7), { pill: "New today", button: "Play" });
  assert.deepEqual(cutsStatus({ answers: [] }, 7), { pill: "New today", button: "Play" });
});

test("cutsStatus: in progress shows Resume n of 7", () => {
  assert.deepEqual(cutsStatus({ answers: [{ points: 10 }, { points: 0 }, { points: 5 }] }, 7), { pill: "Resume · 3 of 7", button: "Resume" });
});

test("cutsStatus: finished sums points", () => {
  const answers = Array.from({ length: 7 }, (_, i) => ({ points: i * 10 }));
  assert.deepEqual(cutsStatus({ answers }, 7), { pill: "Done · 210 pts", button: "See results" });
});

test("cutsMeta appends the streak only when positive", () => {
  assert.equal(cutsMeta(5, 0, 7), "#5 · 7 prompts · about 3 min");
  assert.equal(cutsMeta(5, 3, 7), "#5 · 7 prompts · about 3 min · streak 3");
});

test("dateTag and clockLine", () => {
  assert.match(dateTag(new Date(2026, 11, 9)), /Dec/);
  assert.equal(clockLine(1), "TONIGHT · 1 GAME");
  assert.equal(clockLine(2), "TONIGHT · 2 GAMES");
  assert.equal(liveCount(), GAMES.filter((g) => g.live).length);
});

test("scoutMeta appends the streak only when positive", () => {
  assert.equal(scoutMeta(5, 0), "#5 · 8 guesses · about 2 min");
  assert.equal(scoutMeta(5, 2), "#5 · 8 guesses · about 2 min · streak 2");
});

test("Scouting Report is live and linked", () => {
  const g = GAMES.find((x) => x.id === "scouting");
  assert.equal(g.live, true);
  assert.equal(g.href, "scout/");
  assert.equal(g.jersey, "#34d399");
});

test("Crossover is live and linked", () => {
  const g = GAMES.find((x) => x.id === "crossover");
  assert.equal(g.live, true);
  assert.equal(g.href, "crossover/");
  assert.equal(crossoverMeta(4, 0), "#4 · 9 shots · about 4 min");
  assert.equal(crossoverMeta(4, 3), "#4 · 9 shots · about 4 min · streak 3");
});

test("Squads is live and linked", () => {
  const g = GAMES.find((x) => x.id === "squads");
  assert.equal(g.live, true);
  assert.equal(g.href, "squads/");
  assert.equal(squadsMeta(2, 0), "#2 · 4 mistakes · about 3 min");
  assert.equal(squadsMeta(2, 1), "#2 · 4 mistakes · about 3 min · streak 1");
});

test("Perfect Season is live and linked", () => {
  const g = GAMES.find((x) => x.id === "perfect");
  assert.equal(g.live, true);
  assert.equal(g.href, "perfect/");
  assert.equal(g.title, "Perfect Season");
  assert.equal(g.blurb, "Five spins, five legends. Draft a lineup and see if it can go 82-0.");
  assert.equal(perfectMeta(3, 0), "#3 · 5 picks · about 3 min");
  assert.equal(perfectMeta(3, 2), "#3 · 5 picks · about 3 min · streak 2");
  assert.equal(new Set(GAMES.map((x) => x.id)).size, GAMES.length);
});

test("Passing Lanes is the sixth card", () => {
  const g = GAMES[5];
  assert.equal(g.id, "lanes");
  assert.equal(g.live, true);
  assert.equal(g.href, "lanes/");
  assert.equal(g.title, "Passing Lanes");
  assert.equal(g.blurb, "Connect letters to find the names hiding on the board. One runs the full court.");
  assert.equal(lanesMeta(7, 0), "#7 · one board · about 4 min");
  assert.equal(lanesMeta(7, 4), "#7 · one board · about 4 min · streak 4");
});

test("Starting Five is the seventh card", () => {
  const g = GAMES[6];
  assert.equal(g.id, "starting");
  assert.equal(g.live, true);
  assert.equal(g.href, "starting/");
  assert.equal(g.title, "Starting Five");
  assert.equal(g.blurb, "Name the five most famous players who fit. Three strikes and the board's over.");
  assert.equal(startingMeta(9, 0), "#9 · 5 boards · about 6 min");
  assert.equal(startingMeta(9, 3), "#9 · 5 boards · about 6 min · streak 3");
});

test("One of One is the eighth and last card; eight games tonight", () => {
  const g = GAMES[GAMES.length - 1];
  assert.equal(g.id, "one");
  assert.equal(GAMES.length, 8);
  assert.equal(g.live, true);
  assert.equal(g.href, "one/");
  assert.equal(g.title, "One of One");
  assert.equal(g.blurb, "You get the player, you make the category. The fewer players who fit, the more you score.");
  assert.equal(liveCount(), 8);
  assert.equal(clockLine(liveCount()), "TONIGHT · 8 GAMES");
  assert.equal(oneMeta(9, 0), "#9 · 5 players · about 5 min");
  assert.equal(oneMeta(9, 3), "#9 · 5 players · about 5 min · streak 3");
  assert.equal(new Set(GAMES.map((x) => x.id)).size, GAMES.length);
  assert.equal(new Set(GAMES.map((x) => x.jersey)).size, GAMES.length, "every card has its own jersey");
});
