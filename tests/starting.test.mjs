import test from "node:test";
import assert from "node:assert/strict";
import {
  BOARDS, POINTS, MAX_POINTS, STRIKES, BANDS, puzzleFor, newState, sanitizeState, boardOver, activeBoard, isDone,
  boardPoints, totalPoints, foundCount, guess, pass, verdict, startingStatus, shareText, summarizeStarting, bandIndex,
} from "../site/js/startingcore.js";

// Board b has players b*100+1 ... b*100+12, most famous first.
const idsOf = (b) => Array.from({ length: 12 }, (_, k) => b * 100 + k + 1);
const puzzle = () => Array.from({ length: BOARDS }, (_, b) => ({ text: `Prompt ${b}`, ids: idsOf(b) }));
const top = (b) => idsOf(b).slice(0, 5);
const deepFreeze = (o) => { Object.values(o).forEach((v) => v && typeof v === "object" && deepFreeze(v)); return Object.freeze(o); };

test("puzzleFor: five boards for a day or preseason, wraps, null before day 1", () => {
  const data = {
    prompts: [{ t: "A", a: [1, 2, 3, 4, 5, 6, 7, 8] }, { t: "B", a: [9, 10, 11, 12, 13, 14, 15, 16] }],
    days: [[0, 1], [1, 0]], preseason: [[1, 1]],
  };
  assert.deepEqual(puzzleFor("day", 1, data).map((b) => b.text), ["A", "B"]);
  assert.deepEqual(puzzleFor("day", 2, data).map((b) => b.text), ["B", "A"]);
  assert.deepEqual(puzzleFor("day", 3, data).map((b) => b.text), ["A", "B"], "wraps");
  assert.deepEqual(puzzleFor("pre", 1, data).map((b) => b.text), ["B", "B"]);
  assert.deepEqual(puzzleFor("day", 1, data)[0].ids, [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(puzzleFor("day", 0, data), null);
});

test("newState: five untouched boards that keep their top five", () => {
  const st = newState(puzzle());
  assert.equal(st.started, false);
  assert.equal(st.boards.length, BOARDS);
  assert.deepEqual(st.boards[2].top, top(2));
  assert.equal(activeBoard(st), 0);
  assert.equal(isDone(st), false);
  assert.equal(totalPoints(st), 0);
});

test("guess: a hit scores by rank, 30 down to 10", () => {
  const puz = puzzle();
  top(0).forEach((id, k) => {
    const r = guess(newState(puz), puz, [id]);
    assert.equal(r.result, "hit");
    assert.equal(r.rank, k + 1);
    assert.equal(r.points, POINTS[k]);
    assert.equal(r.id, id);
    assert.equal(r.over, false);
    assert.equal(boardPoints(r.state.boards[0]), POINTS[k]);
    assert.equal(r.state.started, true);
  });
});

test("guess: a fitting player outside the top five is close, costs a strike, and reports his rank", () => {
  const puz = puzzle();
  const r = guess(newState(puz), puz, [idsOf(0)[8]]);
  assert.equal(r.result, "close");
  assert.equal(r.rank, 9);
  assert.equal(r.points, 0);
  assert.deepEqual(r.state.boards[0].misses, [{ id: idsOf(0)[8], rank: 9 }]);
  const sixth = guess(newState(puz), puz, [idsOf(0)[5]]);
  assert.equal(sixth.rank, 6);
});

test("guess: someone who doesn't fit is a miss and costs a strike", () => {
  const puz = puzzle();
  const r = guess(newState(puz), puz, [99999]);
  assert.equal(r.result, "miss");
  assert.equal(r.rank, 0);
  assert.equal(r.id, 99999);
  assert.deepEqual(r.state.boards[0].misses, [{ id: 99999, rank: 0 }]);
  assert.equal(r.state.boards[0].found.length, 0);
});

test("guess: repeats are free, whether a hit or a strike", () => {
  const puz = puzzle();
  let st = guess(newState(puz), puz, [top(0)[1]]).state;
  const again = guess(st, puz, [top(0)[1]]);
  assert.equal(again.result, "repeat");
  assert.equal(again.state, st, "state untouched");
  st = guess(st, puz, [99999]).state;
  const again2 = guess(st, puz, [99999]);
  assert.equal(again2.result, "repeat");
  assert.equal(again2.state.boards[0].misses.length, 1);
  const closeAgain = guess(guess(st, puz, [idsOf(0)[9]]).state, puz, [idsOf(0)[9]]);
  assert.equal(closeAgain.result, "repeat");
});

test("guess: a namesake of someone already tried is not charged", () => {
  const puz = puzzle();
  let st = guess(newState(puz), puz, [top(0)[0]]).state; // found
  // "Gary Payton": the one already named and another who doesn't fit
  const r = guess(st, puz, [top(0)[0], 777]);
  assert.equal(r.result, "repeat");
  assert.equal(r.state.boards[0].misses.length, 0);
  // the namesake of an earlier miss
  st = guess(st, puz, [888]).state;
  const r2 = guess(st, puz, [888, 889]);
  assert.equal(r2.result, "repeat");
  assert.equal(r2.state.boards[0].misses.length, 1);
  // two namesakes, neither fits, neither tried: one strike
  const r3 = guess(newState(puz), puz, [777, 778]);
  assert.equal(r3.result, "miss");
  assert.equal(r3.state.boards[0].misses.length, 1);
  // a namesake that is in the top five wins over one that isn't
  const r4 = guess(newState(puz), puz, [777, top(0)[2]]);
  assert.equal(r4.result, "hit");
  assert.equal(r4.rank, 3);
});

test("guess: the board is over after five found or three strikes, and play moves on", () => {
  const puz = puzzle();
  let st = newState(puz);
  let last;
  top(0).forEach((id, k) => {
    last = guess(st, puz, [id]);
    st = last.state;
    assert.equal(last.over, k === 4);
  });
  assert.equal(boardPoints(st.boards[0]), 100);
  assert.equal(boardOver(st.boards[0]), true);
  assert.equal(activeBoard(st), 1);
  // three strikes on board 1
  for (let i = 0; i < STRIKES; i++) {
    last = guess(st, puz, [5000 + i]);
    st = last.state;
    assert.equal(last.over, i === STRIKES - 1);
  }
  assert.equal(activeBoard(st), 2);
  assert.equal(st.boards[1].misses.length, 3);
  // the next guess lands on board 2, not the finished ones
  const r = guess(st, puz, [top(2)[0]]);
  assert.equal(r.state.boards[2].found.length, 1);
  assert.equal(r.state.boards[1].found.length, 0);
});

test("guess: pure, and does nothing once the game is done", () => {
  const puz = puzzle();
  const st = deepFreeze(newState(puz));
  const r = guess(st, puz, [top(0)[0]]);
  assert.notEqual(r.state, st);
  assert.equal(st.boards[0].found.length, 0);
  assert.equal(st.started, false);
  const done = { started: true, boards: puz.map((p) => ({ q: p.text, top: p.ids.slice(0, 5), found: [], misses: [], passed: true })) };
  assert.equal(isDone(done), true);
  const after = guess(done, puz, [top(0)[0]]);
  assert.equal(after.result, "repeat");
  assert.equal(after.state, done);
  assert.equal(guess(newState(puz), puz, []).result, "repeat");
});

test("pass: gives up the active board only", () => {
  const puz = puzzle();
  const st = newState(puz);
  const p = pass(st);
  assert.equal(p.started, true);
  assert.equal(p.boards[0].passed, true);
  assert.equal(p.boards[1].passed, false);
  assert.equal(activeBoard(p), 1);
  assert.equal(st.boards[0].passed, false, "pure");
  let all = st;
  for (let i = 0; i < BOARDS; i++) all = pass(all);
  assert.equal(isDone(all), true);
  assert.equal(activeBoard(all), -1);
  assert.equal(pass(all), all);
});

test("activeBoard: progresses past boards that end any way", () => {
  const puz = puzzle();
  let st = newState(puz);
  st = pass(st); // board 0 passed
  assert.equal(activeBoard(st), 1);
  for (const id of top(1)) st = guess(st, puz, [id]).state; // board 1 swept
  assert.equal(activeBoard(st), 2);
  for (let i = 0; i < 3; i++) st = guess(st, puz, [9000 + i]).state; // board 2 struck out
  assert.equal(activeBoard(st), 3);
  assert.equal(foundCount(st), 5);
  assert.equal(totalPoints(st), 100);
});

test("sanitizeState: junk becomes a fresh game", () => {
  const puz = puzzle();
  for (const raw of [null, undefined, 5, "x", {}, { boards: "no" }, { boards: [] }]) {
    assert.deepEqual(sanitizeState(raw, puz), newState(puz));
  }
  const good = guess(newState(puz), puz, [top(0)[0]]).state;
  const bad = JSON.parse(JSON.stringify(good));
  bad.boards[0].found = [424242]; // not one of the board's five
  assert.deepEqual(sanitizeState(bad, puz), newState(puz));
  const dupe = JSON.parse(JSON.stringify(good));
  dupe.boards[0].found = [top(0)[0], top(0)[0]];
  assert.deepEqual(sanitizeState(dupe, puz), newState(puz));
  const short = JSON.parse(JSON.stringify(good));
  short.boards[1].top = [1, 2, 3];
  assert.deepEqual(sanitizeState(short, puz), newState(puz));
});

test("sanitizeState: a changed prompt discards the save", () => {
  const puz = puzzle();
  const saved = guess(newState(puz), puz, [top(0)[0]]).state;
  const changed = puzzle();
  changed[3].text = "A different prompt";
  assert.deepEqual(sanitizeState(JSON.parse(JSON.stringify(saved)), changed), newState(changed));
});

test("sanitizeState: round trip keeps a game; stray misses are dropped", () => {
  const puz = puzzle();
  let st = guess(newState(puz), puz, [top(0)[0]]).state;
  st = guess(st, puz, [99999]).state;
  const raw = JSON.parse(JSON.stringify(st));
  raw.boards[0].misses.push(null, { id: "x" });
  const back = sanitizeState(raw, puz);
  assert.deepEqual(back.boards[0].found, [top(0)[0]]);
  assert.deepEqual(back.boards[0].misses, [{ id: 99999, rank: 0 }]);
  assert.equal(back.started, true);
});

test("sanitizeState: an untouched board takes new data, a played board keeps its top five", () => {
  const puz = puzzle();
  let st = guess(newState(puz), puz, [top(0)[0]]).state; // board 0 played
  st = guess(st, puz, [9999]).state;
  const raw = JSON.parse(JSON.stringify(st));
  const refreshed = puzzle();
  refreshed[0].ids = [901, 902, 903, 904, 905, 906, 907, 908, 909];
  refreshed[3].ids = [301, 302, 303, 304, 305, 306, 307, 308, 309];
  const back = sanitizeState(raw, refreshed);
  assert.deepEqual(back.boards[0].top, top(0), "played board keeps what it started with");
  assert.deepEqual(back.boards[3].top, [301, 302, 303, 304, 305], "untouched board takes tonight's data");
  assert.deepEqual(back.boards[4].top, top(4));
  assert.equal(back.boards[0].found.length, 1);
});

test("startingStatus", () => {
  const puz = puzzle();
  assert.deepEqual(startingStatus(null), { pill: "New today", button: "Play" });
  assert.deepEqual(startingStatus(newState(puz)), { pill: "New today", button: "Play" });
  const one = pass(newState(puz));
  assert.deepEqual(startingStatus(one), { pill: "Board 2 of 5", button: "Resume" });
  let st = newState(puz);
  for (let b = 0; b < BOARDS; b++) {
    for (const id of top(b).slice(0, b + 1)) st = guess(st, puz, [id]).state;
    st = pass(st); // end the board after b + 1 names
  }
  assert.equal(isDone(st), true);
  const pts = POINTS.slice(0, 1).concat(POINTS.slice(0, 2), POINTS.slice(0, 3), POINTS.slice(0, 4), POINTS).reduce((a, b) => a + b, 0);
  assert.deepEqual(startingStatus(st), { pill: `Done · ${pts} pts`, button: "See results" });
});

test("verdict and bands line up", () => {
  assert.equal(verdict(500), "Perfect game");
  assert.equal(verdict(499), "All-Star");
  assert.equal(verdict(400), "All-Star");
  assert.equal(verdict(399), "Starter");
  assert.equal(verdict(280), "Starter");
  assert.equal(verdict(279), "Sixth man");
  assert.equal(verdict(150), "Sixth man");
  assert.equal(verdict(149), "End of the bench");
  assert.equal(verdict(0), "End of the bench");
  assert.equal(MAX_POINTS, POINTS.reduce((a, b) => a + b, 0) * BOARDS);
  assert.equal(BANDS.length, 5);
  assert.deepEqual([0, 149, 150, 279, 280, 399, 400, 499, 500].map(bandIndex), [0, 0, 1, 1, 2, 2, 3, 3, 4]);
});

test("shareText: one row of squares per board, found names green", () => {
  const puz = puzzle();
  let st = newState(puz);
  st = guess(st, puz, [top(0)[0]]).state;
  st = guess(st, puz, [top(0)[2]]).state;
  st = pass(st);
  const lines = shareText({ label: "Starting Five #3", state: st, url: "https://x.test/" }).split("\n");
  assert.equal(lines[0], "Starting Five #3 · 50/500");
  assert.equal(lines.length, 2 + BOARDS);
  assert.equal(lines[1], "🟩⬛🟩⬛⬛");
  assert.equal(lines[2], "⬛⬛⬛⬛⬛");
  assert.equal(lines[lines.length - 1], "https://x.test/");
});

test("summarizeStarting: played, average, best, perfect, streaks, distribution", () => {
  const h = { 1: 500, 2: 410, 3: 120, 5: 300, 6: 200, 7: 280, 9: 100 };
  const s = summarizeStarting(h, 7);
  assert.equal(s.played, 6, "day 9 is in the future");
  assert.equal(s.best, 500);
  assert.equal(s.perfect, 1);
  assert.equal(s.avg, Math.round((500 + 410 + 120 + 300 + 200 + 280) / 6));
  assert.equal(s.maxStreak, 3);
  assert.equal(s.streak, 3, "5, 6, 7");
  assert.deepEqual(s.dist, [1, 1, 2, 1, 1]);
  // streak survives an unplayed today
  assert.equal(summarizeStarting({ 1: 100, 2: 100 }, 3).streak, 2);
  assert.equal(summarizeStarting({ 1: 100 }, 5).streak, 0);
  // empty and junk
  assert.deepEqual(summarizeStarting(null, 4), { played: 0, avg: 0, best: 0, perfect: 0, streak: 0, maxStreak: 0, dist: [0, 0, 0, 0, 0] });
  assert.equal(summarizeStarting({ 1: "x", 2: 1.5, 0: 100 }, 4).played, 0);
});
