import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  SHOTS, SITE_URL, gridFor, cellAnswers, filledShots, judge, summarize, sanitizeState, crossoverStatus,
  gridLines, shareText, cellInfo, nameParts, suggest, summarizeCrossover, bandIndex,
} from "../site/js/crossovercore.js";
import { buildIndex, resolve } from "../site/js/match.js";

// rows: [name, fame, from, to, id]
const PLAYERS = [
  ["Star One", 0.9, 2000, 2015, 10],
  ["Mid Two", 0.5, 2001, 2010, 20],
  ["Deep Three", 0.1, 2005, 2008, 30],
  ["Deep Three", 0.7, 1990, 2002, 31], // same name, more famous
  ["Other Four", 0.3, 2010, 2020, 40],
];
const fameById = new Map(PLAYERS.map((p) => [p[4], p[1]]));
const fameOf = (id) => fameById.get(id) ?? 0;
const CELL = [10, 20, 30, 31]; // valid answers for the square under test
const empty = () => ({ started: true, shots: [], done: false });
const shot = (cell, id, pts) => ({ cell, id, pts });

test("gridFor: days wrap, preseason indexes, labels", () => {
  const schedule = {
    criteria: [["A text", "A"], ["B text", "B"], ["C text", "C"], ["D text", "D"], ["E text", "E"], ["F text", "F"]],
    days: [[0, 1, 2, 3, 4, 5], [5, 4, 3, 2, 1, 0]],
    preseason: [[1, 2, 3, 4, 5, 0]],
  };
  assert.deepEqual(gridFor("day", 1, schedule).rows.map((r) => r[1]), ["A", "B", "C"]);
  assert.deepEqual(gridFor("day", 1, schedule).cols.map((r) => r[1]), ["D", "E", "F"]);
  assert.deepEqual(gridFor("day", 2, schedule).rows.map((r) => r[1]), ["F", "E", "D"]);
  assert.deepEqual(gridFor("day", 3, schedule).rows.map((r) => r[1]), ["A", "B", "C"]); // wraps
  assert.equal(gridFor("pre", 1, schedule).rows[0][0], "B text");
  assert.equal(gridFor("pre", 9, schedule), null);
  const spelled = { criteria: [["Went to college at California-Los Angeles", "California-Los Angeles"], ["Went to college at Duke", "Duke"]], days: [[0, 1, 1, 1, 1, 1]] };
  assert.deepEqual(gridFor("day", 1, spelled).rows.slice(0, 2).map((r) => r[1]), ["UCLA", "Duke"]); // the name people know
});

test("cellAnswers intersects row and column ids (rows -> ids via players)", () => {
  const grid = {
    rows: [["R0", "r0"], ["R1", "r1"], ["R2", "r2"]],
    cols: [["C0", "c0"], ["C1", "c1"], ["C2", "c2"]],
  };
  // indexes into PLAYERS: 0..4 -> ids 10,20,30,31,40
  const prompts = new Map([
    ["R0", { t: "R0", a: [0, 1, 2] }], ["R1", { t: "R1", a: [3, 4] }], ["R2", { t: "R2", a: [0, 4] }],
    ["C0", { t: "C0", a: [0, 3] }], ["C1", { t: "C1", a: [1, 2, 4] }], ["C2", { t: "C2", a: [] }],
  ]);
  const out = cellAnswers(grid, prompts, PLAYERS);
  assert.equal(out.length, 9);
  assert.deepEqual(out[0], [10]); // R0 x C0
  assert.deepEqual(out[1], [20, 30]); // R0 x C1
  assert.deepEqual(out[2], []); // empty column
  assert.deepEqual(out[3], [31]); // R1 x C0
  assert.deepEqual(out[4], [40]); // R1 x C1
  assert.deepEqual(out[6], [10]); // R2 x C0
  // plain objects and unknown criteria are tolerated
  const asObj = Object.fromEntries(prompts);
  assert.deepEqual(cellAnswers(grid, asObj, PLAYERS)[1], [20, 30]);
  assert.deepEqual(cellAnswers({ rows: [["??", "x"], ["R0", "r"], ["R0", "r"]], cols: grid.cols }, prompts, PLAYERS)[0], []);
});

test("judge: correct answer scores by rarity and spends a shot", () => {
  const r = judge(empty(), 0, [10], CELL, fameOf);
  assert.deepEqual([r.ok, r.id, r.reason], [true, 10, null]);
  assert.equal(r.pts, 1); // most famous valid answer
  const deep = judge(empty(), 0, [30], CELL, fameOf);
  assert.equal(deep.pts, 100); // least famous
  assert.ok(deep.pts > judge(empty(), 0, [20], CELL, fameOf).pts);
});

test("judge: wrong player is a miss with the candidate id", () => {
  const r = judge(empty(), 0, [40], CELL, fameOf);
  assert.deepEqual([r.ok, r.id, r.pts, r.reason], [false, 40, 0, "wrong"]);
});

test("judge: duplicate names take the most famous fitting candidate", () => {
  const r = judge(empty(), 0, [30, 31], CELL, fameOf);
  assert.equal(r.ok, true);
  assert.equal(r.id, 31); // 0.7 fame beats 0.1
  // only one of the duplicates fits: that one is chosen
  assert.equal(judge(empty(), 0, [40, 30], CELL, fameOf).id, 30);
  // neither fits
  assert.equal(judge(empty(), 0, [40, 99], CELL, fameOf).reason, "wrong");
});

test("judge: a used player costs no shot unless another candidate fits", () => {
  const state = { started: true, shots: [shot(5, 10, 1)], done: false };
  const used = judge(state, 0, [10], CELL, fameOf);
  assert.deepEqual([used.ok, used.reason, used.pts], [false, "used", 0]);
  // duplicate-name pair where the famous one is used: the other still counts
  const state2 = { started: true, shots: [shot(5, 31, 1)], done: false };
  const dup = judge(state2, 0, [30, 31], CELL, fameOf);
  assert.deepEqual([dup.ok, dup.id], [true, 30]);
  // every fitting candidate used
  const state3 = { started: true, shots: [shot(5, 31, 1), shot(6, 30, 80)], done: false };
  assert.equal(judge(state3, 0, [30, 31], CELL, fameOf).reason, "used");
  // a wrong guess earlier does not use the player up
  const state4 = { started: true, shots: [shot(5, 10, 0)], done: false };
  assert.equal(judge(state4, 0, [10], CELL, fameOf).ok, true);
});

test("judge: an unresolved name (no candidates) is neither right nor wrong", () => {
  const r = judge(empty(), 0, [], CELL, fameOf);
  assert.deepEqual([r.ok, r.id, r.pts, r.reason], [false, null, 0, "unresolved"]);
  assert.equal(judge(empty(), 0, null, CELL, fameOf).reason, "unresolved");
});

test("a typed name resolves through match.js and judge takes any fitting id", () => {
  const idx = buildIndex(PLAYERS.map((p) => ({ id: p[4], name: p[0] })));
  const ids = resolve(idx, "deep three").ids;
  assert.deepEqual([...ids].sort(), [30, 31]);
  assert.equal(judge(empty(), 0, ids, CELL, fameOf).id, 31);
});

test("summarize counts filled squares, points and shots", () => {
  assert.deepEqual(summarize(null), { filled: 0, total: 0, shotsLeft: 9, done: false });
  const s = summarize({ shots: [shot(0, 10, 40), shot(1, 20, 0), shot(2, 30, 60)], done: false });
  assert.deepEqual(s, { filled: 2, total: 100, shotsLeft: 6, done: false });
});

test("the game is done at nine filled squares, no shots left, or when ended", () => {
  const nine = { shots: Array.from({ length: 9 }, (_, i) => shot(i, 100 + i, 10)) };
  assert.equal(summarize(nine).done, true);
  assert.equal(summarize(nine).shotsLeft, 0);
  const wasted = { shots: Array.from({ length: SHOTS }, (_, i) => shot(0, 100 + i, i === 8 ? 5 : 0)) };
  const w = summarize(wasted);
  assert.equal(w.done, true);
  assert.equal(w.filled, 1);
  assert.equal(summarize({ shots: [shot(0, 1, 5)], done: false }).done, false);
  assert.equal(summarize({ shots: [shot(0, 1, 5)], done: true }).done, true); // ended early
});

test("only the first shot with points fills a square", () => {
  const f = filledShots({ shots: [shot(0, 1, 0), shot(0, 2, 30), shot(0, 3, 50)] });
  assert.equal(f.size, 1);
  assert.equal(f.get(0).id, 2);
});

test("sanitizeState repairs junk and derives done", () => {
  assert.deepEqual(sanitizeState(null), { started: false, shots: [], done: false });
  assert.deepEqual(sanitizeState("x"), { started: false, shots: [], done: false });
  const s = sanitizeState({
    started: false,
    shots: [shot(0, 1, 50), shot(0, 2, 60), shot(1, 1, 70), shot(9, 3, 10), { cell: "a" }, null, shot(2, 4, -3)],
    done: false,
  });
  // dup cell and dup player dropped, out-of-range and junk dropped, negative pts become a miss
  assert.deepEqual(s.shots, [shot(0, 1, 50), shot(2, 4, 0)]);
  assert.equal(s.started, true);
  const over = sanitizeState({ shots: Array.from({ length: 20 }, (_, i) => shot(0, i, 0)) });
  assert.equal(over.shots.length, 9);
  assert.equal(over.done, true);
});

test("crossoverStatus pills", () => {
  assert.deepEqual(crossoverStatus(null), { pill: "New today", button: "Play" });
  assert.deepEqual(crossoverStatus({ started: false, shots: [] }), { pill: "New today", button: "Play" });
  assert.deepEqual(crossoverStatus({ started: true, shots: [shot(0, 1, 30), shot(1, 2, 0)], done: false }), { pill: "1 of 9 filled", button: "Resume" });
  assert.deepEqual(crossoverStatus({ started: true, shots: [], done: false }), { pill: "0 of 9 filled", button: "Resume" });
  assert.deepEqual(crossoverStatus({ started: true, shots: [shot(0, 1, 30), shot(1, 2, 70)], done: true }), { pill: "100 pts", button: "See results" });
});

test("share text: header, three emoji lines, deepest cut, url", () => {
  const state = {
    started: true, done: true,
    shots: [shot(0, 1, 95), shot(1, 2, 70), shot(2, 3, 30), shot(4, 4, 10), shot(5, 5, 0), shot(8, 6, 40)],
  };
  assert.deepEqual(gridLines(state), ["🟦🟩🟨", "⬛🟧⬛", "⬛⬛🟨"]);
  const text = shareText({ label: "Crossover #3", state, url: SITE_URL });
  assert.equal(text, [
    "Crossover #3 · 245/900 · 5/9",
    "🟦🟩🟨",
    "⬛🟧⬛",
    "⬛⬛🟨",
    "Deepest cut: 95",
    SITE_URL,
  ].join("\n"));
  const blank = shareText({ label: "Crossover · Preseason 2", state: { shots: [] }, url: "u" });
  assert.equal(blank, "Crossover · Preseason 2 · 0/900 · 0/9\n⬛⬛⬛\n⬛⬛⬛\n⬛⬛⬛\nDeepest cut: 0\nu");
});

test("cellInfo: count, most famous, deepest cut", () => {
  assert.deepEqual(cellInfo(CELL, fameOf), { count: 4, most: 10, deepest: 30 });
  assert.deepEqual(cellInfo([], fameOf), { count: 0, most: null, deepest: null });
  assert.deepEqual(cellInfo([20], fameOf), { count: 1, most: 20, deepest: 20 });
});

test("nameParts keeps suffixes and particles with the surname", () => {
  assert.deepEqual(nameParts("Stephen Curry"), { first: "Stephen", last: "Curry" });
  assert.deepEqual(nameParts("Gary Payton II"), { first: "Gary", last: "Payton II" });
  assert.deepEqual(nameParts("Mike Dunleavy Jr."), { first: "Mike", last: "Dunleavy Jr." });
  assert.deepEqual(nameParts("Nick Van Exel"), { first: "Nick", last: "Van Exel" });
  assert.deepEqual(nameParts("Nene"), { first: "", last: "Nene" });
  assert.deepEqual(nameParts("  "), { first: "", last: "" });
});

test("suggest: ranks prefix first, then fame, and skips used players", () => {
  const rows = [
    ["Mike Smith", 0.2, 2000, 2004, 1],
    ["Michael Jordan", 0.99, 1984, 2003, 2],
    ["Mike Conley", 0.8, 2007, 2024, 3],
    ["Jamie Mike", 0.9, 2000, 2001, 4],
  ];
  assert.deepEqual(suggest("mik", rows).map((p) => p[4]), [3, 1, 4]); // prefix by fame, then word match
  assert.deepEqual(suggest("mi", rows, [3]).map((p) => p[4]), [2, 1, 4]);
  assert.deepEqual(suggest("jordan mic", rows).map((p) => p[4]), [2]);
  assert.deepEqual(suggest("", rows), []);
  assert.equal(suggest("mi", rows, [], 2).length, 2);
});

test("stats: totals, bands, and streaks", () => {
  const s = summarizeCrossover({ 1: 100, 2: 250, 3: 450, 5: 700 }, 5, { 1: 3, 2: 5, 3: 7, 5: 9 });
  assert.equal(s.played, 4);
  assert.equal(s.avg, 375);
  assert.equal(s.best, 700);
  assert.equal(s.avgFilled, 6);
  assert.deepEqual(s.dist, [1, 1, 1, 1]);
  assert.equal(s.maxStreak, 3);
  assert.equal(s.streak, 1); // day 4 was missed
  assert.deepEqual([bandIndex(199), bandIndex(200), bandIndex(399), bandIndex(400), bandIndex(599), bandIndex(600), bandIndex(900)], [0, 1, 1, 2, 2, 3, 3]);
});

test("stats: an unplayed today still shows yesterday's run; a missed day breaks it", () => {
  assert.equal(summarizeCrossover({ 1: 10, 2: 10, 3: 10 }, 4).streak, 3);
  assert.equal(summarizeCrossover({ 1: 10, 2: 10, 3: 10 }, 5).streak, 0); // yesterday also unplayed
  assert.equal(summarizeCrossover({ 1: 10, 2: 10, 3: 10, 4: 10 }, 4).streak, 4);
  assert.equal(summarizeCrossover({ 1: 10, 3: 10, 4: 10 }, 4).streak, 2);
  assert.equal(summarizeCrossover({ 1: 10, 2: 10, 4: 10 }, 4).maxStreak, 2);
});

test("stats: empty history", () => {
  assert.deepEqual(summarizeCrossover({}, 1), { played: 0, avg: 0, best: 0, avgFilled: 0, streak: 0, maxStreak: 0, dist: [0, 0, 0, 0] });
  assert.equal(summarizeCrossover(null, 1).played, 0);
});

const dir = new URL("../site/data/", import.meta.url);
const hasData = ["players.json", "prompts.json", "crossover-schedule.json"].every((f) => existsSync(new URL(f, dir)));
test("real schedule: day 1 builds a grid where every square has answers", { skip: !hasData && "no data" }, () => {
  const read = (f) => JSON.parse(readFileSync(new URL(f, dir), "utf8"));
  const players = read("players.json");
  const prompts = new Map(read("prompts.json").map((p) => [p.t, p]));
  const sch = read("crossover-schedule.json");
  for (const [kind, n] of [["day", 1], ["day", 730], ["pre", 1], ["pre", 30]]) {
    const grid = gridFor(kind, n, sch);
    const cells = cellAnswers(grid, prompts, players);
    assert.equal(cells.length, 9);
    for (const c of cells) assert.ok(c.length >= 1, `${kind} ${n} has an empty square`);
  }
});
