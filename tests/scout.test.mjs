import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ageOn, answerFor, puzzleDate, compare, verdictCounts, formatClock, suggest, summarizeScout, scoutStatus, shareText,
} from "../site/js/scoutcore.js";

const TEAMS = {
  GSW: ["Golden State Warriors", "West", "Pacific"],
  LAL: ["Los Angeles Lakers", "West", "Pacific"],
  PHX: ["Phoenix Suns", "West", "Pacific"],
  DEN: ["Denver Nuggets", "West", "Northwest"],
  BOS: ["Boston Celtics", "East", "Atlantic"],
  CHI: ["Chicago Bulls", "East", "Central"],
  MIA: ["Miami Heat", "East", "Southeast"],
  DAL: ["Dallas Mavericks", "West", "Southwest"],
};
const D = new Date(2026, 11, 9);
// [id, name, team, pos, height, born, number]
const mk = (o) => ({ id: 1, name: "X", team: "GSW", pos: "G", ht: 74, born: "1996-06-15", num: "30", ...o });
const row = (o) => { const p = mk(o); return [p.id, p.name, p.team, p.pos, p.ht, p.born, p.num]; };
const cell = (cells, key) => cells.find((c) => c.key === key);

test("ageOn handles the birthday boundary", () => {
  assert.equal(ageOn("1996-12-09", D), 30); // birthday today
  assert.equal(ageOn("1996-12-10", D), 29); // tomorrow
  assert.equal(ageOn("1996-12-08", D), 30); // yesterday
  assert.equal(ageOn("1996-01-31", D), 30);
  assert.equal(ageOn("2000-02-29", new Date(2026, 1, 28)), 25);
  assert.equal(ageOn("2000-02-29", new Date(2026, 2, 1)), 26);
  assert.equal(ageOn(null, D), null);
});

test("compare returns 7 cells in order with labels", () => {
  const c = compare(row({}), row({}), TEAMS, D);
  assert.deepEqual(c.map((x) => x.key), ["team", "conf", "div", "pos", "ht", "age", "num"]);
  assert.ok(c.every((x) => x.state === "hit" && x.dir === null));
  assert.equal(cell(c, "team").full, "Golden State Warriors");
});

test("team, conference and division", () => {
  const c = compare(row({ team: "LAL" }), row({ team: "GSW" }), TEAMS, D);
  assert.equal(cell(c, "team").state, "miss");
  assert.equal(cell(c, "team").value, "LAL");
  assert.equal(cell(c, "conf").state, "hit");
  assert.equal(cell(c, "div").state, "hit");
  const d = compare(row({ team: "DEN" }), row({ team: "GSW" }), TEAMS, D);
  assert.equal(cell(d, "conf").state, "hit");
  assert.equal(cell(d, "div").state, "miss");
  assert.equal(cell(d, "div").value, "NW");
  assert.equal(cell(d, "div").full, "Northwest");
  const e = compare(row({ team: "MIA" }), row({ team: "GSW" }), TEAMS, D);
  assert.equal(cell(e, "conf").state, "miss");
  assert.equal(cell(e, "conf").value, "East");
  assert.equal(cell(e, "div").value, "SE");
  assert.equal(cell(compare(row({ team: "DAL" }), row({}), TEAMS, D), "div").value, "SW");
  assert.equal(cell(compare(row({ team: "CHI" }), row({}), TEAMS, D), "div").value, "Cen");
  assert.equal(cell(compare(row({ team: "BOS" }), row({}), TEAMS, D), "div").value, "Atl");
  assert.equal(cell(compare(row({}), row({}), TEAMS, D), "div").value, "Pac");
});

test("position: identical hits, shared letter is near, otherwise miss", () => {
  const st = (g, a) => cell(compare(row({ pos: g }), row({ pos: a }), TEAMS, D), "pos").state;
  assert.equal(st("G-F", "G-F"), "hit");
  assert.equal(st("G", "G-F"), "near");
  assert.equal(st("F-C", "G-F"), "near");
  assert.equal(st("C", "G"), "miss");
  assert.equal(st("G-F", "F-G"), "near"); // same letters, different string
  assert.equal(st("C", "F-C"), "near");
});

test("height: hit, near within 2, miss, with direction", () => {
  const ht = (g, a) => cell(compare(row({ ht: g }), row({ ht: a }), TEAMS, D), "ht");
  assert.deepEqual([ht(74, 74).state, ht(74, 74).dir], ["hit", null]);
  assert.deepEqual([ht(74, 76).state, ht(74, 76).dir], ["near", "up"]);
  assert.deepEqual([ht(74, 72).state, ht(74, 72).dir], ["near", "down"]);
  assert.deepEqual([ht(74, 77).state, ht(74, 77).dir], ["miss", "up"]);
  assert.deepEqual([ht(80, 70).state, ht(80, 70).dir], ["miss", "down"]);
  assert.equal(ht(82, 82).value, "6-10");
  assert.equal(ht(74, 74).value, "6-2");
  assert.equal(ht(60, 60).value, "5-0");
});

test("height: a null guess height is a miss with no arrow", () => {
  const c = cell(compare(row({ ht: null }), row({}), TEAMS, D), "ht");
  assert.deepEqual([c.value, c.state, c.dir], ["—", "miss", null]);
  const d = cell(compare(row({}), row({ ht: null }), TEAMS, D), "ht");
  assert.deepEqual([d.state, d.dir], ["miss", null]);
});

test("age is computed on the puzzle date, with direction", () => {
  const age = (g, a) => cell(compare(row({ born: g }), row({ born: a }), TEAMS, D), "age");
  const hit = age("1996-12-09", "1996-01-01"); // 30 and 30
  assert.deepEqual([hit.value, hit.state, hit.dir], ["30", "hit", null]);
  const edge = age("1996-12-10", "1996-12-09"); // 29 vs 30
  assert.deepEqual([edge.value, edge.state, edge.dir], ["29", "near", "up"]);
  const younger = age("1990-01-01", "1993-01-01"); // 36 vs 33
  assert.deepEqual([younger.state, younger.dir], ["miss", "down"]);
  const missing = age(null, "1993-01-01");
  assert.deepEqual([missing.value, missing.state, missing.dir], ["—", "miss", null]);
  // an earlier puzzle date shifts both ages
  const early = compare(row({ born: "2000-06-01" }), row({ born: "2000-06-01" }), TEAMS, new Date(2026, 4, 31));
  assert.equal(cell(early, "age").value, "25");
});

test("number: identical hits, numeric near within 2, direction, 0 vs 00", () => {
  const num = (g, a) => cell(compare(row({ num: g }), row({ num: a }), TEAMS, D), "num");
  assert.deepEqual([num("30", "30").state, num("30", "30").dir], ["hit", null]);
  assert.deepEqual([num("30", "31").state, num("30", "31").dir], ["near", "up"]);
  assert.deepEqual([num("30", "28").state, num("30", "28").dir], ["near", "down"]);
  assert.deepEqual([num("30", "33").state, num("30", "33").dir], ["miss", "up"]);
  assert.deepEqual([num("30", "3").state, num("30", "3").dir], ["miss", "down"]);
  const z = num("0", "00");
  assert.deepEqual([z.state, z.dir], ["near", null]);
  assert.deepEqual([num("00", "0").state, num("00", "0").dir], ["near", null]);
  assert.equal(num("00", "00").state, "hit");
  assert.equal(num("0", "2").state, "near");
});

test("number: a missing number is a dash and a miss", () => {
  const g = cell(compare(row({ num: "" }), row({ num: "7" }), TEAMS, D), "num");
  assert.deepEqual([g.value, g.state, g.dir], ["—", "miss", null]);
  const a = cell(compare(row({ num: "7" }), row({ num: "" }), TEAMS, D), "num");
  assert.deepEqual([a.state, a.dir], ["miss", null]);
  assert.equal(cell(compare(row({ num: "" }), row({ num: "" }), TEAMS, D), "num").state, "miss");
});

test("verdictCounts", () => {
  const c = compare(row({ team: "LAL", pos: "G-F", ht: 75 }), row({}), TEAMS, D);
  // team miss, conf hit, div hit, pos near, ht near, age hit, num hit
  assert.deepEqual(verdictCounts(c), { hits: 4, near: 2 });
});

test("formatClock", () => {
  assert.equal(formatClock(0), "0:00");
  assert.equal(formatClock(9), "0:09");
  assert.equal(formatClock(75), "1:15");
  assert.equal(formatClock(599.9), "9:59");
  assert.equal(formatClock(3725), "1:02:05");
  assert.equal(formatClock(-3), "0:00");
});

const ROSTER = [
  [1, "Stephen Curry", "GSW", "G", 74, "1988-03-14", "30"],
  [2, "Seth Curry", "CHA", "G", 74, "1990-08-23", "30"],
  [3, "Nikola Jokić", "DEN", "C", 83, "1995-02-19", "15"],
  [4, "Currie Young", "GSW", "G", 75, "2000-01-01", "1"],
  [5, "Dell Curry Jr.", "CHA", "G", 76, "1990-01-01", "3"],
  [6, "Anthony Davis", "LAL", "F-C", 82, "1993-03-11", "3"],
  [7, "Marcus Cur", "BOS", "G", 75, "1999-01-01", "2"],
  [8, "Zed Aaronson", "BOS", "G", 75, "1999-01-01", "2"],
  [9, "Zed Aaron", "BOS", "G", 75, "1999-01-01", "2"],
];

test("suggest: ranks full prefix, then word prefix, then substring", () => {
  const names = (q, ex = []) => suggest(q, ROSTER, ex).map((p) => p[1]);
  assert.deepEqual(names("curry"), ["Dell Curry Jr.", "Seth Curry", "Stephen Curry"]); // word prefix, by name
  assert.deepEqual(names("cur"), ["Currie Young", "Dell Curry Jr.", "Marcus Cur", "Seth Curry", "Stephen Curry"]);
  assert.deepEqual(names("urry"), ["Dell Curry Jr.", "Seth Curry", "Stephen Curry"]); // substring
  assert.deepEqual(names("st"), ["Stephen Curry"]);
  assert.equal(names("curry", [1]).includes("Stephen Curry"), false);
  assert.deepEqual(names("anth cu"), []);
  assert.deepEqual(names("steph cu"), ["Stephen Curry"]);
});

test("suggest: accents, empty query, exclusion, limit", () => {
  assert.deepEqual(suggest("jokic", ROSTER).map((p) => p[1]), ["Nikola Jokić"]);
  assert.deepEqual(suggest("NIKOLA JOKIĆ", ROSTER).map((p) => p[1]), ["Nikola Jokić"]);
  assert.deepEqual(suggest("", ROSTER), []);
  assert.deepEqual(suggest("   ", ROSTER), []);
  assert.equal(suggest("e", ROSTER, [], 3).length, 3);
  assert.equal(suggest("e", ROSTER).length, 6);
  assert.deepEqual(suggest("zed aaron", ROSTER).map((p) => p[1]), ["Zed Aaron", "Zed Aaronson"]);
  assert.deepEqual(suggest("jokic", ROSTER, [3]), []);
});

test("answerFor and puzzleDate", () => {
  const sched = { days: [10, 11, 12], preseason: [90, 91] };
  assert.equal(answerFor("day", 1, sched), 10);
  assert.equal(answerFor("day", 3, sched), 12);
  assert.equal(answerFor("day", 4, sched), 10); // wraps
  assert.equal(answerFor("day", 8, sched), 11);
  assert.equal(answerFor("pre", 1, sched), 90);
  assert.equal(answerFor("pre", 2, sched), 91);
  assert.equal(puzzleDate("day", 1).getDate(), 9);
  assert.equal(puzzleDate("day", 3).getDate(), 11);
  assert.equal(puzzleDate("pre", 17).getTime(), puzzleDate("day", 1).getTime());
});

test("the shipped schedule points at real players", () => {
  const sch = JSON.parse(readFileSync(new URL("../site/data/scout-schedule.json", import.meta.url)));
  const pl = JSON.parse(readFileSync(new URL("../site/data/scout-players.json", import.meta.url)));
  const ids = new Set(pl.players.map((p) => p[0]));
  assert.ok(answerFor("day", 1, sch) && ids.has(answerFor("day", 1, sch)));
  assert.ok(sch.days.every((i) => ids.has(i)) && sch.preseason.every((i) => ids.has(i)));
  assert.ok(pl.players.every((p) => pl.teams[p[2]]));
});

test("summarizeScout: counts, distribution, streak across a gap", () => {
  const s = summarizeScout({ 1: 3, 2: 4, 3: 0, 5: 2, 6: 8, 7: 3 }, 7);
  assert.equal(s.played, 6);
  assert.equal(s.wins, 5);
  assert.equal(s.winPct, 83);
  assert.equal(s.streak, 3); // 5,6,7
  assert.equal(s.maxStreak, 3);
  assert.deepEqual(s.dist, { 1: 0, 2: 1, 3: 2, 4: 1, 5: 0, 6: 0, 7: 0, 8: 1, X: 1 });
});

test("summarizeScout: streak ends yesterday when today is unplayed, and misses break it", () => {
  assert.equal(summarizeScout({ 3: 2, 4: 5 }, 5).streak, 2);
  assert.equal(summarizeScout({ 3: 2, 4: 0 }, 5).streak, 0);
  assert.equal(summarizeScout({ 1: 2, 2: 2, 3: 0, 4: 2 }, 6).streak, 0);
  assert.equal(summarizeScout({ 1: 2, 2: 2, 3: 0, 4: 2 }, 4).streak, 1);
  assert.equal(summarizeScout({ 1: 2, 2: 2, 3: 0, 4: 2 }, 4).maxStreak, 2);
  assert.deepEqual(summarizeScout({}, 4), { played: 0, wins: 0, winPct: 0, streak: 0, maxStreak: 0, dist: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, X: 0 } });
});

test("scoutStatus covers all four states", () => {
  assert.deepEqual(scoutStatus(null), { pill: "New today", button: "Play" });
  assert.deepEqual(scoutStatus({ started: false, guesses: [] }), { pill: "New today", button: "Play" });
  assert.deepEqual(scoutStatus({ started: true, guesses: [1, 2, 3], done: false }), { pill: "Guess 4 of 8", button: "Resume" });
  assert.deepEqual(scoutStatus({ started: true, guesses: [], done: false }), { pill: "Guess 1 of 8", button: "Resume" });
  assert.deepEqual(scoutStatus({ started: true, guesses: [1, 2, 3, 4], done: true, solved: true }), { pill: "Solved in 4", button: "See results" });
  assert.deepEqual(scoutStatus({ started: true, guesses: new Array(8).fill(0), done: true, solved: false }), { pill: "Missed", button: "See results" });
});

test("shareText: live, preseason, missed", () => {
  const url = "https://anoopibrampur.github.io/deep-bench/scout/";
  const ans = row({});
  const g1 = compare(row({ team: "MIA", pos: "C", ht: 84, born: "1980-01-01", num: "9" }), ans, TEAMS, D);
  const g2 = compare(row({ team: "LAL", pos: "G-F", ht: 75, num: "31" }), ans, TEAMS, D);
  const g3 = compare(ans, ans, TEAMS, D);
  const live = shareText({ label: "Scouting Report #4", guesses: [g1, g2, g3], solved: true, seconds: 75, url });
  assert.equal(live, ["Scouting Report #4 · 3/8 · 1:15", shareRow(g1), shareRow(g2), "🟩🟩🟩🟩🟩🟩🟩", url].join("\n"));
  assert.match(shareRow(g2), /^[🟩🟨⬛]{7}$/u);
  const pre = shareText({ label: "Scouting Report · Preseason 7", guesses: [g3], solved: true, seconds: 3725, url });
  assert.equal(pre.split("\n")[0], "Scouting Report · Preseason 7 · 1/8 · 1:02:05");
  const missed = shareText({ label: "Scouting Report #9", guesses: new Array(8).fill(g1), solved: false, seconds: 0, url });
  const lines = missed.split("\n");
  assert.equal(lines[0], "Scouting Report #9 · X/8 · 0:00");
  assert.equal(lines.length, 10);
  assert.equal(lines.at(-1), url);
  assert.ok(lines.slice(1, 9).every((l) => [...l].length === 7));
});

function shareRow(cells) {
  return cells.map((c) => ({ hit: "🟩", near: "🟨", miss: "⬛" }[c.state])).join("");
}

test("summarizeScout: a miss today resets the current streak", () => {
  const st = summarizeScout({ 1: 3, 2: 4, 3: 0 }, 3);
  assert.equal(st.streak, 0);
  assert.equal(st.maxStreak, 2);
  assert.equal(summarizeScout({ 1: 3, 2: 4 }, 3).streak, 2); // today not played yet
});
