import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  MISTAKES, SITE_URL, LEVEL_SQUARES, boardFor, allIds, check, newState, apply, summarize, scoreText, sanitizeState,
  squadsStatus, reshuffle, stageLabel, shareText, summarizeSquads, seedFor,
  HINTS, nextHint, useHint, hintsLeft, hintView,
} from "../site/js/squadscore.js";
import { SQUARES } from "../site/js/share.js";

const schedule = {
  criteria: [["Played for the A", "A"], ["Played for the B", "B"], ["Played for the C", "C"], ["Played for the D", "D"], ["E text", "E"]],
  days: [
    // deliberately not in level order
    [[2, 3, 21, 22, 23, 24], [0, 1, 1, 2, 3, 4], [3, 4, 31, 32, 33, 34], [1, 2, 11, 12, 13, 14]],
    [[4, 1, 51, 52, 53, 54], [3, 2, 61, 62, 63, 64], [2, 3, 71, 72, 73, 74], [1, 4, 81, 82, 83, 84]],
  ],
  preseason: [[[0, 1, 5, 6, 7, 8], [1, 2, 15, 16, 17, 18], [2, 3, 25, 26, 27, 28], [3, 4, 35, 36, 37, 38]]],
};
const board = boardFor("day", 1, schedule);
const G1 = [1, 2, 3, 4], G2 = [11, 12, 13, 14], G3 = [21, 22, 23, 24], G4 = [31, 32, 33, 34];

test("boardFor: groups in level order with labels, order is a deterministic permutation", () => {
  assert.deepEqual(board.groups.map((g) => g.level), [1, 2, 3, 4]);
  assert.deepEqual(board.groups.map((g) => g.label), ["A", "B", "C", "D"]);
  assert.deepEqual(board.groups[0], { ci: 0, text: "Played for the A", label: "A", level: 1, ids: G1 });
  assert.equal(board.order.length, 16);
  assert.deepEqual([...board.order].sort((a, b) => a - b), [...allIds(board)].sort((a, b) => a - b));
  assert.deepEqual(boardFor("day", 1, schedule), board); // same seed, same board
  assert.notDeepEqual(boardFor("day", 2, schedule).order, board.order);
});

test("boardFor: days wrap, preseason indexes, missing preseason is null, seeds follow the spec", () => {
  assert.deepEqual(boardFor("day", 3, schedule).groups, board.groups); // wraps to day 1
  assert.equal(boardFor("pre", 1, schedule).groups[0].label, "A");
  assert.equal(boardFor("pre", 9, schedule), null);
  assert.equal(seedFor("day", 3), 0x5a0d5 + 3);
  assert.equal(seedFor("pre", 3), 0x9e5 + 3);
});

test("check: exact group, one away, and nowhere near", () => {
  const ok = check(board, [4, 3, 2, 1]);
  assert.equal(ok.ok, true);
  assert.equal(ok.group.label, "A");
  assert.equal(ok.oneAway, false);
  const one = check(board, [1, 2, 3, 11]);
  assert.deepEqual([one.ok, one.group, one.oneAway], [false, null, true]);
  const two = check(board, [1, 2, 11, 12]);
  assert.deepEqual([two.ok, two.oneAway], [false, false]);
  assert.equal(check(board, [1, 11, 21, 31]).oneAway, false);
  assert.equal(check(board, [21, 22, 23, 31]).oneAway, true);
});

test("apply: found group is recorded in the order found", () => {
  const a = apply(newState(board), board, G3);
  assert.equal(a.result, "found");
  assert.equal(a.group.label, "C");
  assert.deepEqual(a.state.found, [2]);
  assert.deepEqual(a.state.guesses, [G3]);
  const b = apply(a.state, board, [14, 13, 12, 11]);
  assert.deepEqual(b.state.found, [2, 1]);
  assert.deepEqual(b.state.guesses[1], G2); // stored sorted
  assert.equal(b.state.done, false);
});

test("apply: wrong costs a mistake and reports one away", () => {
  const a = apply(newState(board), board, [1, 2, 3, 11]);
  assert.equal(a.result, "wrong");
  assert.equal(a.oneAway, true);
  assert.deepEqual(a.state.found, []);
  assert.deepEqual(summarize(a.state), { found: 0, mistakes: 1, left: 3, done: false, won: false });
  assert.equal(apply(a.state, board, [1, 2, 11, 12]).oneAway, false);
});

test("apply: repeating a tried set is free, right or wrong, in any order", () => {
  let s = apply(newState(board), board, [1, 2, 3, 11]).state;
  const again = apply(s, board, [11, 3, 2, 1]);
  assert.equal(again.result, "repeat");
  assert.equal(summarize(again.state).mistakes, 1);
  assert.equal(again.state.guesses.length, 1);
  s = apply(s, board, G1).state;
  assert.equal(apply(s, board, G1).result, "repeat");
  assert.equal(apply(s, board, G1).state.found.length, 1);
});

test("apply: done and won after 4 groups, in any order", () => {
  let s = newState(board);
  for (const g of [G4, G1, G3, G2]) s = apply(s, board, g).state;
  assert.deepEqual(summarize(s), { found: 4, mistakes: 0, left: 4, done: true, won: true });
  assert.equal(s.done, true);
  assert.equal(s.won, true);
  assert.equal(apply(s, board, [1, 2, 3, 11]).result, "repeat"); // nothing counts once over
});

test("apply: lost on the 4th mistake, not before", () => {
  let s = newState(board);
  const wrong = [[1, 2, 3, 11], [1, 2, 11, 12], [1, 11, 21, 31], [2, 12, 22, 32]];
  for (const w of wrong.slice(0, 3)) s = apply(s, board, w).state;
  assert.equal(s.done, false);
  assert.equal(summarize(s).left, 1);
  s = apply(s, board, wrong[3]).state;
  assert.deepEqual(summarize(s), { found: 0, mistakes: 4, left: 0, done: true, won: false });
  assert.equal(s.done, true);
  assert.equal(s.won, false);
  assert.equal(MISTAKES, 4);
});

test("apply: a win with three mistakes is still a win", () => {
  let s = newState(board);
  for (const w of [[1, 2, 3, 11], [1, 2, 11, 12], [1, 11, 21, 31]]) s = apply(s, board, w).state;
  for (const g of [G1, G2, G3, G4]) s = apply(s, board, g).state;
  assert.deepEqual(summarize(s), { found: 4, mistakes: 3, left: 1, done: true, won: true });
});

test("apply never mutates its input", () => {
  const s0 = newState(board);
  const frozen = JSON.stringify(s0);
  const s1 = apply(s0, board, G1).state;
  assert.equal(JSON.stringify(s0), frozen);
  const snap = JSON.stringify(s1);
  apply(s1, board, [1, 2, 3, 11]);
  apply(s1, board, G1);
  assert.equal(JSON.stringify(s1), snap);
  const ids = [4, 3, 2, 1];
  apply(s0, board, ids);
  assert.deepEqual(ids, [4, 3, 2, 1]);
  const nullStart = apply(null, board, G1);
  assert.equal(nullStart.result, "found");
});

test("apply rejects malformed guesses without cost", () => {
  assert.equal(apply(newState(board), board, [1, 2, 3]).result, "repeat");
  assert.equal(apply(newState(board), board, [1, 1, 2, 3]).result, "repeat");
});

test("summarize and scoreText", () => {
  assert.deepEqual(summarize(null), { found: 0, mistakes: 0, left: 4, done: false, won: false });
  let s = apply(newState(board), board, [1, 2, 3, 11]).state;
  for (const g of [G1, G2, G3, G4]) s = apply(s, board, g).state;
  assert.equal(scoreText(s), "4/4 · 1 mistake");
  assert.equal(scoreText(newState(board)), "0/4 · 0 mistakes");
});

test("squadsStatus pills", () => {
  assert.deepEqual(squadsStatus(null), { pill: "New today", button: "Play" });
  assert.deepEqual(squadsStatus({ started: false }), { pill: "New today", button: "Play" });
  let s = apply(newState(board), board, G1).state;
  assert.deepEqual(squadsStatus(s), { pill: "1 of 4 found", button: "Resume" });
  s = apply(s, board, [11, 12, 13, 21]).state;
  assert.deepEqual(squadsStatus(s), { pill: "1 of 4 found", button: "Resume" });
  for (const g of [G2, G3, G4]) s = apply(s, board, g).state;
  assert.deepEqual(squadsStatus(s), { pill: "Solved · 1 mistake", button: "See results" });
  let perfect = newState(board);
  for (const g of [G1, G2, G3, G4]) perfect = apply(perfect, board, g).state;
  assert.equal(squadsStatus(perfect).pill, "Solved · 0 mistakes");
  let lost = newState(board);
  for (const w of [[1, 2, 3, 11], [1, 2, 11, 12], [1, 11, 21, 31], [2, 12, 22, 32]]) lost = apply(lost, board, w).state;
  assert.deepEqual(squadsStatus(lost), { pill: "Missed", button: "See results" });
  // a started game with no guesses yet
  assert.deepEqual(squadsStatus(newState(board)), { pill: "0 of 4 found", button: "Resume" });
});

test("shareText: header, one row per guess in order, level squares, url", () => {
  let s = newState(board);
  s = apply(s, board, [1, 2, 3, 11]).state; // levels 1,1,1,2
  s = apply(s, board, G1).state; // level 1
  s = apply(s, board, G4).state; // level 4
  s = apply(s, board, [11, 12, 13, 14]).state; // level 2
  s = apply(s, board, G3).state; // level 3
  const t = shareText({ label: "Squads #3", state: s, board, url: SITE_URL });
  const lines = t.split("\n");
  assert.equal(lines[0], "Squads #3 · 4/4 · 1 mistake");
  assert.equal(lines.length, 1 + 5 + 1);
  assert.equal(lines[1], SQUARES.deep.repeat(3) + SQUARES.bench);
  assert.equal(lines[2], SQUARES.deep.repeat(4));
  assert.equal(lines[3], SQUARES.star.repeat(4));
  assert.equal(lines[4], SQUARES.bench.repeat(4));
  assert.equal(lines[5], SQUARES.rotation.repeat(4));
  assert.equal(lines[6], SITE_URL);
  assert.deepEqual(LEVEL_SQUARES, ["🟦", "🟩", "🟨", "🟧"]);
});

test("shareText: preseason label and an empty game", () => {
  const t = shareText({ label: "Squads · Preseason 2", state: newState(board), board });
  assert.equal(t, `Squads · Preseason 2 · 0/4 · 0 mistakes\n${SITE_URL}`);
});

test("sanitizeState replays guesses, repairs order, drops junk", () => {
  const good = apply(apply(newState(board), board, G2).state, board, [1, 2, 3, 11]).state;
  const back = sanitizeState(JSON.parse(JSON.stringify(good)), board);
  assert.deepEqual(back, good);
  const bad = sanitizeState({ started: true, order: [1, 2, 3], found: [0, 1, 2, 3], done: true, won: true, guesses: [[1, 2, 3], "x", [1, 2, 3, 999], G3, G3] }, board);
  assert.deepEqual(bad.order, board.order);
  assert.deepEqual(bad.found, [2]);
  assert.equal(bad.guesses.length, 1);
  assert.equal(bad.done, false);
  const none = sanitizeState(null, board);
  assert.equal(none.started, false);
  assert.deepEqual(none.guesses, []);
  assert.equal(sanitizeState({ order: [...board.order].reverse() }, board).order[0], board.order[15]);
});

test("reshuffle keeps locked ids in place and always changes the free ones", () => {
  const order = [1, 2, 3, 4, 5, 6];
  const locked = new Set([2, 5]);
  for (let i = 0; i < 20; i++) {
    const out = reshuffle(order, locked);
    assert.equal(out[1], 2);
    assert.equal(out[4], 5);
    assert.deepEqual([...out].sort(), [...order].sort());
    assert.notDeepEqual(out, order);
  }
  assert.deepEqual(reshuffle([1, 2, 3], new Set([1, 2])), [1, 2, 3]); // one free id: nothing to move
  assert.notDeepEqual(reshuffle([1, 2], new Set(), () => 0.999), [1, 2]); // a stuck rand still moves
  assert.deepEqual(order, [1, 2, 3, 4, 5, 6]); // input untouched
});

test("stageLabel shortens labels for the jumbotron", () => {
  assert.equal(stageLabel("Played for the Golden State Warriors"), "Golden State Warriors");
  assert.equal(stageLabel("Went to college at Duke"), "Duke");
  assert.equal(stageLabel("Won a title with the Miami Heat"), "Title: Miami Heat");
  assert.equal(stageLabel("Averaged 25+ points in a season (40+ games)"), "Averaged 25+ points in a season");
  assert.equal(stageLabel("First name “Kevin”"), "First name “Kevin”");
});

test("summarizeSquads: counts, distribution, perfect boards", () => {
  const s = summarizeSquads({ 1: 0, 2: 1, 3: "X", 4: 3, 5: 0 }, 6);
  assert.equal(s.played, 5);
  assert.equal(s.wins, 4);
  assert.equal(s.winPct, 80);
  assert.equal(s.perfect, 2);
  assert.deepEqual(s.dist, { 0: 2, 1: 1, 2: 0, 3: 1, X: 1 });
  const empty = summarizeSquads({}, 1);
  assert.deepEqual([empty.played, empty.winPct, empty.streak, empty.maxStreak, empty.perfect], [0, 0, 0, 0, 0]);
  assert.deepEqual(summarizeSquads(null, 1).dist, { 0: 0, 1: 0, 2: 0, 3: 0, X: 0 });
});

test("summarizeSquads streak rules", () => {
  // solved days 1-3 then a loss on 4, solved 5-6: max run 3
  const h = { 1: 0, 2: 0, 3: 1, 4: "X", 5: 2, 6: 0 };
  assert.equal(summarizeSquads(h, 6).streak, 2); // 6, 5
  assert.equal(summarizeSquads(h, 6).maxStreak, 3);
  // today unplayed still shows yesterday's run
  assert.equal(summarizeSquads(h, 7).streak, 2);
  // a gap ends the run
  assert.equal(summarizeSquads(h, 8).streak, 0);
  // a loss today ends the streak even after a long run
  assert.equal(summarizeSquads({ 1: 0, 2: 0, 3: "X" }, 3).streak, 0);
  assert.equal(summarizeSquads({ 1: 0, 2: 0, 3: "X" }, 4).streak, 0);
  assert.equal(summarizeSquads({ 1: 0, 2: 0, 3: "X" }, 3).maxStreak, 2);
  // today solved extends yesterday's run
  assert.equal(summarizeSquads({ 1: 2, 2: 0 }, 2).streak, 2);
  assert.equal(summarizeSquads({ 1: 2 }, 2).streak, 1);
});

const dataUrl = new URL("../site/data/squads-schedule.json", import.meta.url);
test("the real schedule makes playable boards", { skip: !existsSync(dataUrl) && "no squads data" }, () => {
  const sched = JSON.parse(readFileSync(dataUrl, "utf8"));
  for (const [kind, n] of [["day", 1], ["day", 730], ["day", 731], ["pre", 1], ["pre", 30]]) {
    const b = boardFor(kind, n, sched);
    assert.equal(b.groups.length, 4);
    assert.ok(b.groups.every((g) => g.label.length > 0 && g.ids.length === 4));
    assert.deepEqual([...b.order].sort((a, c) => a - c), [...allIds(b)].sort((a, c) => a - c));
    let s = newState(b);
    for (const g of b.groups) s = apply(s, b, g.ids).state;
    assert.equal(s.won, true);
  }
});

// ---------------------------------------------------------------- hints
const hinted = (n, st = newState(board)) => { for (let i = 0; i < n; i++) st = useHint(st, board); return st; };

test("nextHint ladder: link, players, then the next group's link", () => {
  assert.equal(HINTS, 3);
  const s0 = newState(board);
  assert.deepEqual(nextHint(s0, board), { ci: 0, kind: "link" });
  const s1 = useHint(s0, board);
  assert.deepEqual(nextHint(s1, board), { ci: 0, kind: "players" });
  const s2 = useHint(s1, board);
  assert.deepEqual(nextHint(s2, board), { ci: 1, kind: "link" });
  const s3 = useHint(s2, board);
  assert.deepEqual(s3.hints, [0, 0, 1]);
  assert.equal(nextHint(s3, board), null);
  assert.equal(hintsLeft(s3), 0);
  assert.deepEqual(useHint(s3, board).hints, [0, 0, 1]); // no fourth
});

test("nextHint skips found groups and never costs a mistake", () => {
  const found = apply(newState(board), board, G1).state;
  assert.deepEqual(nextHint(found, board), { ci: 1, kind: "link" });
  const h = hinted(2, found);
  assert.deepEqual(h.hints, [1, 1]);
  assert.equal(summarize(h).mistakes, 0);
  assert.equal(h.done, false);
  // hinted group found afterwards: the ladder moves on
  const after = apply(h, board, G2).state;
  assert.deepEqual(nextHint(after, board), { ci: 2, kind: "link" });
  assert.deepEqual(after.hints, [1, 1]);
});

test("nextHint is null when the game is done, and when the last group has both hints", () => {
  let st = newState(board);
  for (const g of [G1, G2, G3]) st = apply(st, board, g).state;
  assert.deepEqual(nextHint(st, board), { ci: 3, kind: "link" });
  const two = hinted(2, st);
  assert.equal(nextHint(two, board), null); // last group already has link and players
  st = apply(st, board, G4).state;
  assert.equal(nextHint(st, board), null);
  let lost = newState(board);
  for (let i = 0; i < MISTAKES; i++) lost = apply(lost, board, [1, 11, 21, 31 + i]).state;
  assert.equal(lost.done, true);
  assert.equal(nextHint(lost, board), null);
  assert.deepEqual(hintView(hinted(1, lost), board), []);
});

test("useHint is pure", () => {
  const s0 = newState(board);
  const snap = JSON.stringify(s0);
  const s1 = useHint(s0, board);
  assert.equal(JSON.stringify(s0), snap);
  assert.notEqual(s1, s0);
  assert.deepEqual(s0.hints, []);
  const s2 = apply(s1, board, G3).state;
  assert.deepEqual(s2.hints, [0]); // apply carries hints
  assert.deepEqual(s1.hints, [0]);
});

test("hintView: link first, two lit players second, found groups drop out", () => {
  assert.deepEqual(hintView(newState(board), board), []);
  assert.deepEqual(hintView(hinted(1), board), [{ ci: 0, label: "A", ids: [] }]);
  assert.deepEqual(hintView(hinted(2), board), [{ ci: 0, label: "A", ids: [1, 2] }]);
  const three = hinted(3);
  assert.deepEqual(hintView(three, board), [{ ci: 0, label: "A", ids: [1, 2] }, { ci: 1, label: "B", ids: [] }]);
  const after = apply(three, board, G1).state;
  assert.deepEqual(hintView(after, board), [{ ci: 1, label: "B", ids: [] }]);
});

test("sanitizeState validates hints and tolerates old saves", () => {
  assert.deepEqual(sanitizeState({ started: true, guesses: [] }, board).hints, []);
  assert.deepEqual(sanitizeState(null, board).hints, []);
  assert.deepEqual(sanitizeState({ started: true, hints: [0, 0, 1] }, board).hints, [0, 0, 1]);
  assert.deepEqual(sanitizeState({ hints: "x" }, board).hints, []);
  assert.deepEqual(sanitizeState({ hints: [99, -1, "a", null, 0, 0, 0, 1, 2, 3] }, board).hints, [0, 0, 1]); // junk, max 2 per group, max 3
  const back = sanitizeState(JSON.parse(JSON.stringify(hinted(2))), board);
  assert.deepEqual(back.hints, [0, 0]);
});

test("scoreText and shareText carry hints", () => {
  let st = newState(board);
  for (const g of [G1, G2, G3, G4]) st = apply(st, board, g).state;
  assert.equal(scoreText(st), "4/4 · 0 mistakes");
  assert.equal(scoreText({ ...st, hints: [0] }), "4/4 · 0 mistakes · 1 hint");
  assert.equal(scoreText({ ...st, hints: [0, 0] }), "4/4 · 0 mistakes · 2 hints");
  assert.match(shareText({ label: "Squads #1", state: { ...st, hints: [0, 0] }, board }), /^Squads #1 · 4\/4 · 0 mistakes · 2 hints\n/);
  assert.equal(scoreText({ found: [], guesses: [] }), "0/4 · 0 mistakes"); // old saves with no hints key
});

test("summarizeSquads: hinted days are never perfect, history is untouched", () => {
  const h = { 1: 0, 2: 0, 3: 1, 4: "X" };
  assert.equal(summarizeSquads(h, 5).perfect, 2);
  const s = summarizeSquads(h, 5, { 2: 2 });
  assert.equal(s.perfect, 1);
  assert.equal(s.dist[0], 2); // still a 0-mistake solve
  assert.equal(s.wins, 3);
  assert.equal(summarizeSquads(h, 5, null).perfect, 2);
  assert.equal(summarizeSquads(h, 5, { 3: 1 }).perfect, 2);
});
