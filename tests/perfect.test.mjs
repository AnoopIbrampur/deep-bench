import test from "node:test";
import assert from "node:assert/strict";
import {
  ROW, ROUNDS, GAMES, SITE_URL, BANDS, assign, blocked, categories, strength, record, season, longestStreak,
  puzzleFor, spinKey, pool, findRow, newState, sanitizeState, draft, callTimeout, recordText, verdict,
  perfectStatus, shareText, bandIndex, summarizePerfect,
} from "../site/js/perfectcore.js";

const cat = (w) => ({ key: "k", label: "K", w });
const MODEL = { b0: 0, cats: [cat(0.1), cat(0.1), cat(0.1), cat(0.1), cat(0.1)] };
const row = (id, pos, z = [0, 0, 0, 0, 0], team = "AAA", year = 2000) =>
  [id, `Player ${id}`, pos, team, year, 82, 10, 5, 3, 1, 1, z];
const lineupOf = (zs) => zs.map((z, i) => row(i + 1, ["G", "G", "F", "F", "C"][i], z));
const OPPS = ["ATL", "BOS", "CHI", "DEN", "MIA"];

test("assign: straight positions, hybrids reshuffle, impossible lineups are null", () => {
  assert.deepEqual(assign(["G", "G", "F", "F", "C"]), [0, 1, 2, 3, 4]);
  assert.deepEqual(assign([]), []);
  // the guard-forward takes the open guard spot because both forward spots are taken
  assert.deepEqual(assign(["GF", "F", "F"]), [0, 2, 3]);
  // a later pick can force an earlier hybrid to move
  assert.ok(assign(["GF", "FC", "F", "F"]));
  const slots = assign(["GF", "FC", "F", "F"]);
  assert.equal(new Set(slots).size, 4);
  assert.equal(assign(["G", "G", "G"]), null, "too many guards");
  assert.equal(assign(["C", "C"]), null, "one center spot");
  assert.equal(assign(["F", "F", "FC", "FC"]), null, "two forwards, one center");
  assert.equal(assign(["G", "G", "F", "F", "C", "C"]), null, "six players");
  const all = ["GF", "GF", "FC", "F", "C"];
  const s = assign(all);
  assert.ok(s);
  s.forEach((slot, i) => assert.ok(all[i].includes(["G", "G", "F", "F", "C"][slot])));
});

test("blocked: drafted, no spot, or null", () => {
  const lineup = [row(1, "G"), row(2, "G")];
  assert.equal(blocked(lineup, row(1, "G")), "drafted");
  assert.equal(blocked(lineup, row(3, "G")), "position");
  assert.equal(blocked(lineup, row(3, "GF")), null);
  assert.equal(blocked(lineup, row(4, "C")), null);
  assert.equal(blocked([], row(5, "C")), null);
  // the same player in a different season is still the same player
  assert.equal(blocked([row(7, "F", [0, 0, 0, 0, 0], "AAA", 1990)], row(7, "F", [0, 0, 0, 0, 0], "BBB", 1999)), "drafted");
});

test("record: deterministic, an integer, clamped to 0..82", () => {
  const five = lineupOf([[1, 1, 1, 1, 1], [1, 1, 1, 1, 1], [1, 1, 1, 1, 1], [1, 1, 1, 1, 1], [1, 1, 1, 1, 1]]);
  assert.equal(record(five, MODEL), record([...five], MODEL));
  assert.ok(Number.isInteger(record(five, MODEL)));
  const huge = lineupOf(Array(5).fill([50, 50, 50, 50, 50]));
  const awful = lineupOf(Array(5).fill([-50, -50, -50, -50, -50]));
  assert.ok(strength(huge, MODEL) > GAMES);
  assert.equal(record(huge, MODEL), 82);
  assert.ok(strength(awful, MODEL) < 0);
  assert.equal(record(awful, MODEL), 0);
  for (const l of [five, huge, awful]) assert.ok(record(l, MODEL) >= 0 && record(l, MODEL) <= GAMES);
});

test("a hole in one category lowers strength at equal total", () => {
  // category sums: balanced is 2 everywhere, holed is 2.5 in four and 0 in one (same total of 10)
  const balanced = lineupOf(Array(5).fill([0.4, 0.4, 0.4, 0.4, 0.4]));
  const holed = lineupOf(Array(5).fill([0.5, 0.5, 0.5, 0.5, 0]));
  const cb = categories(balanced, MODEL), ch = categories(holed, MODEL);
  assert.ok(cb.every((c) => !c.hole));
  assert.deepEqual(ch.map((c) => c.hole), [false, false, false, false, true]);
  assert.ok(strength(holed, MODEL) < strength(balanced, MODEL));
});

test("season: exactly `wins` wins in 82 games, correct score direction, deterministic", () => {
  const five = lineupOf(Array(5).fill([0.3, 0.3, 0.3, 0.3, 0.3]));
  for (const wins of [0, 1, 37, 41, 74, 81, 82]) {
    const g = season(five, wins, OPPS);
    assert.equal(g.length, GAMES);
    assert.equal(g.filter((x) => x.win).length, wins);
    for (const x of g) {
      assert.ok(OPPS.includes(x.opp));
      if (x.win) assert.ok(x.us > x.them, "a win outscores"); else assert.ok(x.them > x.us, "a loss is outscored");
    }
    for (let i = 1; i < g.length; i++) assert.notEqual(g[i].opp, g[i - 1].opp, "no back-to-back opponent");
    assert.deepEqual(season(five, wins, OPPS), g);
  }
  // order of picks does not matter, a different five changes the schedule
  const rev = [...five].reverse();
  assert.deepEqual(season(rev, 60, OPPS), season(five, 60, OPPS));
  const other = lineupOf(Array(5).fill([0.1, 0, 0, 0, 0])).map((r) => [r[0] + 100, ...r.slice(1)]);
  assert.notDeepEqual(season(other, 60, OPPS), season(five, 60, OPPS));
});

test("longestStreak", () => {
  const g = (s) => [...s].map((c) => ({ win: c === "W" }));
  assert.equal(longestStreak(g("")), 0);
  assert.equal(longestStreak(g("LLL")), 0);
  assert.equal(longestStreak(g("WWLWWWL")), 3);
  assert.equal(longestStreak(season(lineupOf(Array(5).fill([0, 0, 0, 0, 0])), 82, OPPS)), 82);
});

test("draft: pure, blocked picks and finished seasons change nothing, fifth pick finishes", () => {
  const s0 = newState();
  const r1 = row(1, "G");
  const s1 = draft(s0, r1, MODEL);
  assert.deepEqual(s0, newState(), "original untouched");
  assert.equal(s1.started, true);
  assert.deepEqual(s1.picks, [r1]);
  assert.equal(s1.done, false);
  assert.equal(s1.wins, null);
  assert.equal(draft(s1, r1, MODEL), s1, "already drafted");
  const s2 = draft(draft(s1, row(2, "G"), MODEL), row(3, "G"), MODEL);
  assert.equal(s2.picks.length, 2, "third guard has no spot");
  let s = s0;
  for (const r of lineupOf(Array(5).fill([1, 1, 1, 1, 1]))) s = draft(s, r, MODEL);
  assert.equal(s.done, true);
  assert.equal(s.picks.length, ROUNDS);
  assert.equal(s.wins, record(s.picks, MODEL));
  assert.equal(draft(s, row(99, "C"), MODEL), s, "no sixth pick");
});

test("callTimeout: once only, pure, applies to the current round", () => {
  const s0 = newState();
  const t0 = callTimeout(s0);
  assert.deepEqual(s0, newState());
  assert.equal(t0.timeout, 0);
  assert.equal(t0.started, true);
  assert.equal(callTimeout(t0), t0, "second call is a no-op");
  let s = draft(draft(newState(), row(1, "G"), MODEL), row(2, "F"), MODEL);
  s = callTimeout(s);
  assert.equal(s.timeout, 2);
  let done = newState();
  for (const r of lineupOf(Array(5).fill([0, 0, 0, 0, 0]))) done = draft(done, r, MODEL);
  assert.equal(callTimeout(done), done, "no timeout after the season");
});

test("spinKey: the timeout swaps only the round it was used in", () => {
  const puzzle = { spins: ["a0", "a1", "a2", "a3", "a4"], timeouts: ["t0", "t1", "t2", "t3", "t4"] };
  const s = { ...newState(), timeout: 2 };
  assert.deepEqual([0, 1, 2, 3, 4].map((r) => spinKey(puzzle, s, r)), ["a0", "a1", "t2", "a3", "a4"]);
  assert.equal(spinKey(puzzle, newState(), 2), "a2");
  assert.equal(spinKey(puzzle, { ...newState(), timeout: 0 }, 0), "t0");
});

test("sanitizeState: junk becomes a fresh state, good state survives", () => {
  const fresh = newState();
  for (const junk of [null, undefined, 5, "x", [], {}, { picks: "no" }, { picks: [1, 2] }, { picks: [[1, 2, 3]] },
    { picks: [row(1, "G").slice(0, 11)] }, { picks: [row(1, "G", [1, 2])] }]) {
    assert.deepEqual(sanitizeState(junk), fresh);
  }
  const six = Array.from({ length: 6 }, (_, i) => row(i + 1, "G"));
  assert.deepEqual(sanitizeState({ picks: six }), fresh, "too many picks");
  assert.deepEqual(sanitizeState({ started: true, picks: [row(1, "C"), row(2, "C")] }), fresh, "can't all play");
  const good = { started: true, picks: [row(1, "G"), row(2, "F")], timeout: 1, done: true, wins: 50 };
  const s = sanitizeState(good);
  assert.equal(s.picks.length, 2);
  assert.equal(s.done, false, "done needs five picks");
  assert.equal(s.wins, null);
  assert.equal(s.timeout, 1);
  assert.equal(s.started, true);
  const five = lineupOf(Array(5).fill([0, 0, 0, 0, 0]));
  assert.equal(sanitizeState({ started: true, picks: five, wins: 61 }).done, true);
  assert.equal(sanitizeState({ started: true, picks: five, wins: 61 }).wins, 61);
  assert.equal(sanitizeState({ started: true, picks: five, wins: "61" }).done, false, "no integer wins, no result");
  assert.equal(sanitizeState({ started: true, picks: five, wins: 61.5 }).done, false);
  assert.equal(sanitizeState({ picks: [], timeout: 9 }).timeout, null);
  assert.equal(sanitizeState({ picks: [], timeout: -1 }).timeout, null);
  assert.equal(sanitizeState({ picks: [], timeout: "1" }).timeout, null);
});

test("recordText and verdict", () => {
  assert.equal(recordText(74), "74-8");
  assert.equal(recordText(82), "82-0");
  assert.equal(recordText(0), "0-82");
  assert.equal(verdict(82), "Perfect season");
  assert.equal(verdict(73), "All-time great");
  assert.equal(verdict(60), "Contender");
  assert.equal(verdict(42), "Playoff team");
  assert.equal(verdict(41), "Lottery bound");
});

test("perfectStatus pills", () => {
  assert.deepEqual(perfectStatus(null), { pill: "New today", button: "Play" });
  assert.deepEqual(perfectStatus(newState()), { pill: "New today", button: "Play" });
  assert.deepEqual(perfectStatus({ ...newState(), started: true }), { pill: "0 of 5 drafted", button: "Resume" });
  const two = draft(draft(newState(), row(1, "G"), MODEL), row(2, "F"), MODEL);
  assert.deepEqual(perfectStatus(two), { pill: "2 of 5 drafted", button: "Resume" });
  let s = newState();
  for (const r of lineupOf(Array(5).fill([1, 1, 1, 1, 1]))) s = draft(s, r, MODEL);
  assert.deepEqual(perfectStatus(s), { pill: `Done · ${recordText(s.wins)}`, button: "See results" });
});

test("shareText: label, record, five squares, verdict, best possible, link", () => {
  let s = newState();
  for (const r of lineupOf(Array(5).fill([1, 1, 1, 1, 1]))) s = draft(s, r, MODEL);
  const t = shareText({ label: "Perfect Season #4", state: s, model: MODEL, bestWins: 82 });
  const lines = t.split("\n");
  assert.equal(lines.length, 4);
  assert.equal(lines[0], `Perfect Season #4 · ${recordText(s.wins)}`);
  assert.equal([...lines[1].split(" ")[0]].length, 5, "one square per category");
  assert.ok(lines[1].endsWith(verdict(s.wins)));
  assert.equal(lines[2], "Best possible: 82-0");
  assert.equal(lines[3], SITE_URL);
  // beating the stated best never prints a worse "best"
  const t2 = shareText({ label: "x", state: s, model: MODEL, bestWins: 0, url: "u" });
  assert.ok(t2.includes(`Best possible: ${recordText(s.wins)}`));
  assert.ok(t2.endsWith("\nu"));
});

test("bandIndex and BANDS line up", () => {
  assert.equal(BANDS.length, 5);
  assert.deepEqual([0, 41, 42, 59, 60, 72, 73, 81, 82].map(bandIndex), [0, 0, 1, 1, 2, 2, 3, 3, 4]);
});

test("summarizePerfect: played, average, best, perfect, streaks, distribution", () => {
  const h = { 1: 80, 2: 82, 3: 30, 5: 50, 6: 70 };
  const s = summarizePerfect(h, 6);
  assert.equal(s.played, 5);
  assert.equal(s.avg, 62);
  assert.equal(s.best, 82);
  assert.equal(s.perfect, 1);
  assert.equal(s.streak, 2, "days 5 and 6");
  assert.equal(s.maxStreak, 3, "days 1 to 3");
  assert.deepEqual(s.dist, [1, 1, 1, 1, 1]);
  // today not played yet: the streak runs through yesterday
  assert.equal(summarizePerfect({ 1: 50, 2: 50, 3: 50 }, 4).streak, 3);
  assert.equal(summarizePerfect({ 1: 50, 2: 50 }, 4).streak, 0);
  // junk, future days and non-integers are ignored
  const j = summarizePerfect({ 0: 10, 1: 60, 9: 70, 2: "x", 3: 5.5 }, 3);
  assert.equal(j.played, 1);
  assert.equal(j.best, 60);
  assert.deepEqual(summarizePerfect(null, 3), { played: 0, avg: 0, best: 0, perfect: 0, streak: 0, maxStreak: 0, dist: [0, 0, 0, 0, 0] });
});

test("puzzleFor, pool and findRow", () => {
  const schedule = { days: [{ s: ["a"], t: ["b"], w: 82, b: [[1, 2000, "AAA"]] }], preseason: [{ s: ["c"], t: ["d"], w: 70, b: [] }] };
  assert.deepEqual(puzzleFor("day", 1, schedule), { spins: ["a"], timeouts: ["b"], bestWins: 82, best: [[1, 2000, "AAA"]] });
  assert.equal(puzzleFor("pre", 1, schedule).bestWins, 70);
  assert.equal(puzzleFor("day", 2, schedule), null);
  assert.equal(puzzleFor("day", 0, schedule), null);
  const data = { rows: [row(1, "G"), row(2, "F", [0, 0, 0, 0, 0], "BBB", 1995)], spins: { k: { rows: [1, 0] } } };
  assert.deepEqual(pool(data, "k").map((r) => r[ROW.id]), [2, 1]);
  assert.equal(findRow(data, [2, 1995, "BBB"]), data.rows[1]);
  assert.equal(findRow(data, [2, 1996, "BBB"]), null);
});
