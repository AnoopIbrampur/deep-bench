import test from "node:test";
import assert from "node:assert/strict";
import {
  COLS, ROWS, SIZE, ASSISTS, SITE_URL, puzzleFor, adjacent, wordOf, extend, trace, lastNames, newState, sanitizeState,
  earned, assistsLeft, toNext, submit, useAssist, giveUp, lanesStatus, shareText, summarizeLanes,
} from "../site/js/lanescore.js";

// Rows: BAYNES / PARKER / DUNCAN / filler / SPURS+Q / filler. Three players, a full-court pass of SPURS.
const GRID = "BAYNES" + "PARKER" + "DUNCAN" + "KKKKKK" + "SPURSQ" + "ZQXWVJ".repeat(3);
const run = (from, n) => Array.from({ length: n }, (_, i) => from + i);
const SCHEDULE = {
  days: [{
    c: "Test clue", g: GRID, s: ["SPURS", run(24, 5)],
    w: [["BAYNES", "Aron Baynes", run(0, 6)], ["PARKER", "Tony Parker", run(6, 6)], ["DUNCAN", "Tim Duncan", run(12, 6)]],
  }],
  preseason: [],
};
const puz = () => puzzleFor("day", 1, SCHEDULE);
const NAMES = new Set(["GOBERT", "ONEAL", "PORTER", "JACKSON"]);

test("puzzleFor: theme words then the full-court pass last; bad numbers give null", () => {
  const p = puz();
  assert.equal(p.clue, "Test clue");
  assert.equal(p.grid.length, SIZE);
  assert.equal(p.answers.length, 4);
  assert.equal(p.answers[3].span, true);
  assert.equal(p.answers[3].word, "SPURS");
  assert.equal(p.answers[0].name, "Aron Baynes");
  assert.equal(p.byWord.get("PARKER").path.join(), run(6, 6).join());
  assert.equal(puzzleFor("day", 0, SCHEDULE), null);
  assert.equal(puzzleFor("pre", 1, SCHEDULE), null);
  assert.equal(puzzleFor("day", 2, SCHEDULE).clue, "Test clue", "wraps past the end of the schedule");
});

test("adjacent: eight neighbours, no wrapping across rows, never itself", () => {
  assert.equal(COLS * ROWS, SIZE);
  assert.equal(adjacent(0, 1), true);
  assert.equal(adjacent(0, 6), true);
  assert.equal(adjacent(0, 7), true);
  assert.equal(adjacent(7, 0), true);
  assert.equal(adjacent(5, 6), false); // end of one row, start of the next
  assert.equal(adjacent(0, 2), false);
  assert.equal(adjacent(0, 12), false);
  assert.equal(adjacent(3, 3), false);
  assert.equal(adjacent(0, 47), false);
});

test("extend: extends, undoes by stepping back, and rejects everything else", () => {
  assert.deepEqual(extend([], 3), [3]);
  assert.deepEqual(extend([3], 4), [3, 4]);
  assert.deepEqual(extend([3, 4], 10), [3, 4, 10]); // diagonal
  assert.deepEqual(extend([3, 4, 10], 4), [3, 4]); // step back
  assert.deepEqual(extend([3, 4], 3), [3]);
  const p = [3, 4, 10];
  assert.equal(extend(p, 10), p); // the last square again
  assert.equal(extend(p, 3), p); // already in the path
  assert.equal(extend(p, 20), p); // not touching
  const edge = [5];
  assert.equal(extend(edge, 6), edge, "6 starts the next row and does not touch 5");
});

test("trace: an answer's own squares, other spellings by search, null when the board can't spell it", () => {
  const p = puz();
  assert.deepEqual(trace(p, "DUNCAN"), run(12, 6));
  assert.deepEqual(trace(p, "SPURS"), run(24, 5));
  const t = trace(p, "BAYN");
  assert.deepEqual(t, [0, 1, 2, 3]);
  assert.equal(wordOf(p.grid, t), "BAYN");
  assert.equal(trace(p, "ZZZZ"), null);
  assert.equal(trace(p, "BAYNEZ"), null);
  assert.equal(trace(p, ""), null);
  // every square at most once: BAB would need the one B twice
  assert.equal(trace(p, "BAB"), null);
  // steps are always adjacent
  const q = trace(p, "AYNE");
  for (let i = 1; i < q.length; i++) assert.ok(adjacent(q[i - 1], q[i]));
});

test("lastNames: surnames of 4+ letters, apostrophes and suffixes dropped, single names none", () => {
  const set = lastNames([
    ["Shaquille O'Neal"], ["Nene"], ["Michael Porter Jr."], ["Rudy Gobert"], ["Jaren Jackson Jr."],
    ["Kareem Abdul-Jabbar"], ["Yao Ming"], ["Gary Payton II"], ["Jae Lee"],
  ]);
  assert.ok(set.has("ONEAL"));
  assert.ok(set.has("PORTER"));
  assert.ok(set.has("GOBERT"));
  assert.ok(set.has("JACKSON"));
  assert.ok(set.has("ABDULJABBAR"));
  assert.ok(!set.has("JR"));
  assert.ok(!set.has("NENE"));
  assert.ok(set.has("MING"), "four letters is the minimum");
  assert.ok(!set.has("LEE"), "three letters is too short");
});

test("submit: a theme word and the full-court pass", () => {
  const p = puz();
  const s0 = newState();
  const frozen = JSON.stringify(s0);
  const a = submit(s0, p, "BAYNES", NAMES);
  assert.equal(a.result, "word");
  assert.equal(a.answer.word, "BAYNES");
  assert.deepEqual(a.state.found, ["BAYNES"]);
  assert.deepEqual(a.state.log, ["w"]);
  assert.equal(a.state.started, true);
  assert.equal(JSON.stringify(s0), frozen, "submit does not change its input");
  const b = submit(a.state, p, "SPURS", NAMES);
  assert.equal(b.result, "span");
  assert.deepEqual(b.state.log, ["w", "s"]);
  assert.equal(b.state.done, false);
});

test("submit: repeat, short, none and NBA names", () => {
  const p = puz();
  const a = submit(newState(), p, "PARKER", NAMES).state;
  assert.equal(submit(a, p, "PARKER", NAMES).result, "repeat");
  assert.equal(submit(a, p, "PARKER", NAMES).state, a);
  const short = submit(a, p, "ABC", NAMES);
  assert.equal(short.result, "short");
  assert.equal(short.state, a);
  assert.equal(submit(a, p, "", NAMES).result, "short");
  const none = submit(a, p, "ZZZZ", NAMES);
  assert.equal(none.result, "none");
  assert.equal(none.state, a);
  assert.equal(submit(newState(), p, "ZZZZ", NAMES).state.started, false, "a miss does not start the game");

  const n1 = submit(a, p, "GOBERT", NAMES);
  assert.equal(n1.result, "name");
  assert.equal(n1.gained, false);
  assert.deepEqual(n1.state.names, ["GOBERT"]);
  assert.equal(n1.state.started, true);
  assert.equal(submit(n1.state, p, "GOBERT", NAMES).result, "repeat");
  const n2 = submit(n1.state, p, "ONEAL", NAMES);
  const n3 = submit(n2.state, p, "PORTER", NAMES);
  assert.equal(n2.gained, false);
  assert.equal(n3.gained, true);
  assert.equal(earned(n3.state), ASSISTS + 1);
  assert.equal(submit(n3.state, p, "JACKSON", NAMES).gained, false);
});

test("submit: the last answer wins the game, and a finished game ignores input", () => {
  const p = puz();
  let st = newState();
  for (const w of ["BAYNES", "PARKER", "SPURS"]) st = submit(st, p, w, NAMES).state;
  assert.equal(st.done, false);
  const last = submit(st, p, "DUNCAN", NAMES);
  assert.equal(last.result, "word");
  assert.equal(last.state.won, true);
  assert.equal(last.state.done, true);
  assert.equal(last.state.found.length, 4);
  assert.equal(submit(last.state, p, "GOBERT", NAMES).result, "none");
  assert.equal(submit(last.state, p, "GOBERT", NAMES).state, last.state);
});

test("assists: earned, left and names to the next one", () => {
  const p = puz();
  const st = newState();
  assert.equal(earned(st), ASSISTS);
  assert.equal(assistsLeft(st), 3);
  assert.equal(toNext(st), 3);
  const one = submit(st, p, "GOBERT", NAMES).state;
  assert.equal(toNext(one), 2);
  const two = submit(one, p, "ONEAL", NAMES).state;
  assert.equal(toNext(two), 1);
  const three = submit(two, p, "PORTER", NAMES).state;
  assert.equal(assistsLeft(three), 4);
  assert.equal(toNext(three), 3);
});

test("useAssist: circles an answer, then shows its order, then stops", () => {
  const p = puz();
  const a = useAssist(newState(), p);
  assert.equal(a.target, "BAYNES", "a theme word before the full-court pass");
  assert.equal(a.level, 1);
  assert.equal(a.assists, 1);
  assert.equal(a.started, true);
  assert.deepEqual(a.log, ["a"]);
  const b = useAssist(a, p);
  assert.equal(b.target, "BAYNES");
  assert.equal(b.level, 2);
  assert.equal(b.assists, 2);
  assert.equal(useAssist(b, p), b, "nothing more to show on that answer");
  assert.equal(assistsLeft(b), 1);
});

test("useAssist: the target clears when found, the next assist picks another, none left means no change", () => {
  const p = puz();
  let st = useAssist(useAssist(newState(), p), p);
  const hit = submit(st, p, "BAYNES", NAMES).state;
  assert.equal(hit.target, null);
  assert.equal(hit.level, 0);
  const c = useAssist(hit, p);
  assert.equal(c.target, "PARKER");
  assert.equal(c.assists, 3);
  const d = submit(c, p, "PARKER", NAMES).state;
  assert.equal(assistsLeft(d), 0);
  assert.equal(useAssist(d, p), d);
  // a different word found leaves the target alone
  const e = submit(useAssist(newState(), p), p, "DUNCAN", NAMES).state;
  assert.equal(e.target, "BAYNES");
  // only the full-court pass left
  let f = newState();
  for (const w of ["BAYNES", "PARKER", "DUNCAN"]) f = submit(f, p, w, NAMES).state;
  assert.equal(useAssist(f, p).target, "SPURS");
  assert.equal(useAssist(giveUp(newState()), p).assists, 0, "no assists once the game is over");
});

test("giveUp: ends the game as a miss, once", () => {
  const p = puz();
  const st = submit(useAssist(newState(), p), p, "PARKER", NAMES).state;
  const g = giveUp(st);
  assert.equal(g.done, true);
  assert.equal(g.won, false);
  assert.equal(g.started, true);
  assert.equal(g.target, null);
  assert.equal(g.level, 0);
  assert.deepEqual(g.found, ["PARKER"]);
  assert.equal(giveUp(g), g);
  assert.equal(giveUp(newState()).started, true, "giving up counts as starting");
});

test("sanitizeState: junk and other boards start fresh, good state survives", () => {
  const p = puz();
  assert.deepEqual(sanitizeState(null, p), newState());
  assert.deepEqual(sanitizeState(undefined, p), newState());
  assert.deepEqual(sanitizeState({}, p), newState());
  assert.deepEqual(sanitizeState({ found: "BAYNES" }, p), newState());
  assert.deepEqual(sanitizeState("junk", p), newState());
  assert.deepEqual(sanitizeState({ found: ["BAYNES", "NOTHERE"] }, p), newState(), "a word from another board");
  assert.deepEqual(sanitizeState({ found: ["BAYNES", "BAYNES"], started: true }, p), newState(), "a repeated word is not a real save");

  const ok = sanitizeState({
    started: true, found: ["BAYNES", "SPURS"], names: ["GOBERT", 7, null], assists: -4, target: "PARKER",
    level: 9, log: ["w", "x", "s", "a"], done: false,
  }, p);
  assert.deepEqual(ok.found, ["BAYNES", "SPURS"]);
  assert.equal(ok.started, true);
  assert.deepEqual(ok.names, ["GOBERT"]);
  assert.equal(ok.assists, 0);
  assert.equal(ok.target, "PARKER");
  assert.equal(ok.level, 0, "an unknown level means none");
  assert.deepEqual(ok.log, ["w", "s", "a"]);
  assert.equal(ok.won, false);
  assert.equal(ok.done, false);

  const cleared = sanitizeState({ started: true, found: ["BAYNES", "PARKER", "DUNCAN", "SPURS"], target: "PARKER" }, p);
  assert.equal(cleared.won, true);
  assert.equal(cleared.done, true);
  assert.equal(cleared.target, null, "a found answer cannot be the target");
  assert.equal(sanitizeState({ found: [], done: true, started: true }, p).done, true);
  assert.equal(sanitizeState({ found: ["BAYNES"], level: 2, target: "DUNCAN" }, p).level, 2);
  assert.equal(sanitizeState({ found: ["BAYNES"], level: 1 }, p).level, 1);
});

test("lanesStatus: new, in progress, cleared, missed", () => {
  assert.deepEqual(lanesStatus(null), { pill: "New today", button: "Play" });
  assert.deepEqual(lanesStatus(newState()), { pill: "New today", button: "Play" });
  assert.deepEqual(lanesStatus({ ...newState(), started: true, found: ["A", "B"] }, 7), { pill: "2 of 7 found", button: "Resume" });
  assert.deepEqual(lanesStatus({ ...newState(), started: true, found: ["A", "B"] }), { pill: "2 found", button: "Resume" });
  const won = (n) => ({ ...newState(), started: true, done: true, won: true, assists: n });
  assert.deepEqual(lanesStatus(won(0), 7), { pill: "Cleared · no assists", button: "See results" });
  assert.deepEqual(lanesStatus(won(1), 7), { pill: "Cleared · 1 assist", button: "See results" });
  assert.deepEqual(lanesStatus(won(3), 7), { pill: "Cleared · 3 assists", button: "See results" });
  assert.deepEqual(lanesStatus({ ...newState(), started: true, done: true }, 7), { pill: "Missed", button: "See results" });
  assert.deepEqual(lanesStatus({ ...newState(), done: true }, 7), { pill: "Missed", button: "See results" });
});

test("shareText: label, clue, one square per move then black for the rest, url last", () => {
  const st = { ...newState(), started: true, found: ["A", "B"], log: ["w", "a", "s"] };
  assert.equal(
    shareText({ label: "Passing Lanes #3", clue: "Test clue", state: st, total: 4 }),
    ["Passing Lanes #3 · 2/4", "“Test clue”", "🟦💡🟧⬛⬛", SITE_URL].join("\n"),
  );
  const won = { ...newState(), started: true, done: true, won: true, assists: 1, found: ["A", "B", "C", "D", "E", "F", "G"], log: ["w", "w", "a", "w", "w", "w", "s"] };
  const text = shareText({ label: "Passing Lanes #3", clue: "Test clue", state: won, total: 7, url: "https://x.test/" });
  const lines = text.split("\n");
  assert.equal(lines[0], "Passing Lanes #3 · Cleared, 1 assist");
  assert.equal(lines[2], "🟦🟦💡🟦🟦🟦");
  assert.equal(lines[3], "🟧");
  assert.equal(lines[lines.length - 1], "https://x.test/");
  const clean = shareText({ label: "L", clue: "c", state: { ...won, assists: 0 }, total: 7 });
  assert.match(clean.split("\n")[0], /Cleared, no assists$/);
});

test("summarizeLanes: wins, clean clears, distribution and streaks", () => {
  const empty = summarizeLanes(null, 5);
  assert.deepEqual(empty, { played: 0, wins: 0, clean: 0, streak: 0, maxStreak: 0, dist: [0, 0, 0, 0, 0] });

  const s = summarizeLanes({ 1: 0, 2: 1, 3: "X", 4: 2, 5: 0 }, 5);
  assert.equal(s.played, 5);
  assert.equal(s.wins, 4);
  assert.equal(s.clean, 2);
  assert.deepEqual(s.dist, [2, 1, 1, 0, 1]);
  assert.equal(s.streak, 2);
  assert.equal(s.maxStreak, 2);

  assert.equal(summarizeLanes({ 3: 0, 4: 1 }, 5).streak, 2, "today not played yet keeps yesterday's run");
  assert.equal(summarizeLanes({ 3: 0, 4: 1, 5: "X" }, 5).streak, 0, "a miss today ends it");
  assert.equal(summarizeLanes({ 1: 0, 3: 0 }, 3).streak, 1, "a gap breaks the run");
  assert.equal(summarizeLanes({ 1: 0, 3: 0 }, 3).maxStreak, 1);
  assert.equal(summarizeLanes({ 1: 0, 2: 0, 3: 0, 4: "X", 5: 0 }, 5).maxStreak, 3);
  assert.equal(summarizeLanes({ 1: 5 }, 1).dist[3], 1, "three or more assists share a bucket");
  assert.equal(summarizeLanes({ 9: 0, 0: 0 }, 5).played, 0, "days outside 1..today are ignored");
  assert.equal(summarizeLanes({ 1: 0, 2: 0 }, 9).streak, 0, "yesterday not played either");
});
