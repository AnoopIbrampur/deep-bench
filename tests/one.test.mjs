import test from "node:test";
import assert from "node:assert/strict";
import {
  PLAYERS, MAX_POINTS, PENALTY, MAX_WRONG, BANDS, CHIPS, factLabel, usableFacts, basePoints, puzzleFor, newState, sanitizeState,
  activePlayer, isDone, playerScore, totalPoints, tryFact, take, skip, best, othersFitting, categoryText, search, orderFacts,
  teamNames, factsForTeam, factChips, verdict, oneStatus, shareText, summarizeOne, bandIndex, intersectionSize,
} from "../site/js/onecore.js";

const deepFreeze = (o) => { Object.values(o).forEach((v) => v && typeof v === "object" && !(v instanceof Set) && deepFreeze(v)); return Object.freeze(o); };
const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);

// Player index 0 is the one in play. Sizes: ONLY 1, FIVE 5, TWENTYFIVE 25, HUNDRED 100.
const prompts = [
  { t: "Only fact", c: "college", a: [0] },
  { t: "Five fact", c: "college", a: range(0, 5) },
  { t: "Twenty-five fact", c: "college", a: range(0, 25) },
  { t: "Hundred fact", c: "college", a: range(0, 100) },
  { t: "Not him", c: "college", a: range(1, 40) },
  { t: "Not him either", c: "college", a: [7, 8] },
  { t: "Also not him", c: "college", a: [9] },
  { t: "Shared with five", c: "college", a: [0, 1, 2, 50, 51, 52] }, // with Five fact: {0,1,2}
  { t: "A name", c: "name", a: [0] },
  { t: "Two teams", c: "two-teams", a: [0] },
];
const facts = usableFacts(prompts);
const F = Object.fromEntries(facts.map((f) => [f.t, f]));
const ids = [101, 102, 103, 104, 105];

test("factLabel strips the (incl. …) notes and keeps other parentheses", () => {
  assert.equal(factLabel("Played for the Atlanta Hawks (incl. St. Louis, Milwaukee & Tri-Cities Hawks)"), "Played for the Atlanta Hawks");
  assert.equal(
    factLabel("Averaged 10+ points in a season for the Atlanta Hawks (incl. St. Louis, Milwaukee & Tri-Cities Hawks) (40+ games)"),
    "Averaged 10+ points in a season for the Atlanta Hawks (40+ games)");
  assert.equal(factLabel("Was a second-round draft pick (since 1989, when the draft went to 2 rounds)"),
    "Was a second-round draft pick (since 1989, when the draft went to 2 rounds)");
  assert.equal(factLabel("Played for the Boston Celtics"), "Played for the Boston Celtics");
  assert.equal(factLabel("Played for the Charlotte Hornets (incl. the 1988–2002 Hornets & Charlotte Bobcats) in the 2010s"),
    "Played for the Charlotte Hornets in the 2010s");
});

test("usableFacts: everything except name and two-teams prompts, with the prompt index", () => {
  assert.equal(facts.length, 8);
  assert.ok(!facts.some((f) => f.c === "name" || f.c === "two-teams"));
  assert.equal(F["Five fact"].i, 1);
  assert.equal(F["Five fact"].label, "Five fact");
  assert.ok(F["Five fact"].set instanceof Set);
  assert.equal(F["Hundred fact"].set.size, 100);
});

test("basePoints: 1 is 100, 2 is 90, 5 is 77, 25 is 53, 100 is 33, never under 5", () => {
  assert.deepEqual([1, 2, 5, 25, 100].map(basePoints), [100, 90, 77, 53, 33]);
  assert.equal(basePoints(1000), 5);
  assert.equal(basePoints(50000), 5);
  assert.ok(basePoints(900) >= 5);
  for (let n = 2; n < 600; n++) assert.ok(basePoints(n) <= basePoints(n - 1), `monotone at ${n}`);
});

test("puzzleFor: five ids for a day or preseason, wraps, null before day 1", () => {
  const data = { days: [[1, 2, 3, 4, 5], [6, 7, 8, 9, 10]], preseason: [[11, 12, 13, 14, 15]] };
  assert.deepEqual(puzzleFor("day", 1, data), [1, 2, 3, 4, 5]);
  assert.deepEqual(puzzleFor("day", 2, data), [6, 7, 8, 9, 10]);
  assert.deepEqual(puzzleFor("day", 3, data), [1, 2, 3, 4, 5], "wraps");
  assert.deepEqual(puzzleFor("pre", 1, data), [11, 12, 13, 14, 15]);
  assert.equal(puzzleFor("day", 0, data), null);
  assert.notEqual(puzzleFor("day", 1, data), data.days[0], "a copy");
});

test("newState: five untouched players", () => {
  const st = newState(ids);
  assert.equal(st.started, false);
  assert.equal(st.players.length, PLAYERS);
  assert.deepEqual(st.players[2], { id: 103, facts: [], wrong: [], done: false });
  assert.equal(activePlayer(st), 0);
  assert.equal(isDone(st), false);
  assert.equal(totalPoints(st), 0);
});

test("tryFact: a true first fact locks in with its count and what it is worth", () => {
  const r = tryFact(newState(ids), F["Five fact"], 0, facts);
  assert.equal(r.result, "true");
  assert.equal(r.n, 5);
  assert.equal(r.points, 77);
  assert.equal(r.over, false);
  assert.equal(r.state.started, true);
  assert.deepEqual(r.state.players[0].facts, [{ t: "Five fact", n: 5 }]);
  assert.equal(activePlayer(r.state), 0, "he is not over until you take it or add a second");
  assert.equal(tryFact(newState(ids), F["Only fact"], 0, facts).points, 100);
  assert.equal(tryFact(newState(ids), F["Twenty-five fact"], 0, facts).points, 53);
  assert.equal(tryFact(newState(ids), F["Hundred fact"], 0, facts).points, 33);
});

test("tryFact: a false fact costs 20 and stays marked wrong", () => {
  let st = tryFact(newState(ids), F["Five fact"], 0, facts).state;
  const r = tryFact(st, F["Not him"], 0, facts);
  assert.equal(r.result, "false");
  assert.equal(r.points, 57);
  assert.equal(r.over, false);
  assert.deepEqual(r.state.players[0].wrong, ["Not him"]);
  assert.equal(tryFact(r.state, F["Not him"], 0, facts).result, "repeat", "can't be picked again");
  // wrong before anything is locked: score is still 0, and a later lock pays net
  const w = tryFact(newState(ids), F["Not him"], 0, facts);
  assert.equal(w.points, 0);
  const then = tryFact(w.state, F["Only fact"], 0, facts);
  assert.equal(then.points, 80);
  assert.equal(playerScore(then.state.players[0]), 80);
});

test("tryFact: a true second fact makes the pair, counts who fits both, and ends the player", () => {
  const first = tryFact(newState(ids), F["Five fact"], 0, facts).state;
  const r = tryFact(first, F["Shared with five"], 0, facts);
  assert.equal(r.result, "true");
  assert.equal(r.n, 3, "players 0, 1 and 2 fit both");
  assert.equal(r.points, basePoints(3));
  assert.equal(r.over, true);
  assert.equal(r.state.players[0].done, true);
  assert.deepEqual(r.state.players[0].facts, [{ t: "Five fact", n: 5 }, { t: "Shared with five", n: 3 }]);
  assert.equal(activePlayer(r.state), 1);
  assert.equal(playerScore(r.state.players[0]), basePoints(3));
  // a pair with a wrong fact in between nets the penalty
  const wrongFirst = tryFact(first, F["Not him"], 0, facts).state;
  const pair = tryFact(wrongFirst, F["Shared with five"], 0, facts);
  assert.equal(pair.points, basePoints(3) - PENALTY);
  // the same fact twice is not a pair
  assert.equal(tryFact(first, F["Five fact"], 0, facts).result, "repeat");
});

test("tryFact: a false second fact costs 20, and he can still try again or take what he has", () => {
  const first = tryFact(newState(ids), F["Twenty-five fact"], 0, facts).state;
  const r = tryFact(first, F["Not him"], 0, facts);
  assert.equal(r.result, "false");
  assert.equal(r.points, 33);
  assert.equal(r.over, false);
  assert.equal(activePlayer(r.state), 0);
  const again = tryFact(r.state, F["Only fact"], 0, facts); // one more true: the pair {him} = 1 fits
  assert.equal(again.n, 1);
  assert.equal(again.points, 100 - PENALTY);
  const took = take(r.state);
  assert.equal(playerScore(took.players[0]), 33);
  assert.equal(took.players[0].done, true);
});

test("tryFact: the third wrong fact ends him with 0, even with a fact locked", () => {
  let st = tryFact(newState(ids), F["Only fact"], 0, facts).state; // worth 100
  let r;
  for (const [k, t] of ["Not him", "Not him either", "Also not him"].entries()) {
    r = tryFact(st, F[t], 0, facts);
    assert.equal(r.result, "false");
    assert.equal(r.over, k === MAX_WRONG - 1);
    st = r.state;
  }
  assert.equal(r.points, 0);
  assert.equal(st.players[0].done, true);
  assert.equal(playerScore(st.players[0]), 0);
  assert.equal(activePlayer(st), 1);
  // with nothing locked, three wrong is also 0 and over
  let s2 = newState(ids);
  for (const t of ["Not him", "Not him either", "Also not him"]) s2 = tryFact(s2, F[t], 0, facts).state;
  assert.equal(s2.players[0].done, true);
  assert.equal(totalPoints(s2), 0);
});

test("a heavy penalty never goes below zero", () => {
  const prompts2 = [{ t: "Big", c: "college", a: range(0, 900) }, { t: "Nope", c: "college", a: [999] }, { t: "Nope 2", c: "college", a: [998] }];
  const f2 = usableFacts(prompts2);
  let st = tryFact(newState(ids), f2[0], 0, f2).state; // base 5
  st = tryFact(st, f2[1], 0, f2).state;
  assert.equal(playerScore(st.players[0]), 0);
  assert.equal(totalPoints(st), 0);
});

test("tryFact is pure and does nothing once the game is done", () => {
  const st = deepFreeze(newState(ids));
  const r = tryFact(st, F["Only fact"], 0, facts);
  assert.notEqual(r.state, st);
  assert.equal(st.players[0].facts.length, 0);
  assert.equal(st.started, false);
  const done = { started: true, players: ids.map((id) => ({ id, facts: [], wrong: [], done: true })) };
  assert.equal(isDone(done), true);
  const after = tryFact(done, F["Only fact"], 0, facts);
  assert.equal(after.result, "repeat");
  assert.equal(after.state, done);
  assert.equal(take(done), done);
  assert.equal(skip(done), done);
});

test("take: banks the locked category; nothing to take with nothing locked", () => {
  const none = newState(ids);
  assert.equal(take(none), none);
  const one = tryFact(none, F["Five fact"], 0, facts).state;
  const t = take(one);
  assert.equal(t.players[0].done, true);
  assert.equal(totalPoints(t), 77);
  assert.equal(one.players[0].done, false, "pure");
  assert.equal(activePlayer(t), 1);
});

test("skip: worth 0 with nothing locked, moves on, and a game can be five skips", () => {
  const st = newState(ids);
  const s = skip(st);
  assert.equal(s.started, true);
  assert.equal(s.players[0].done, true);
  assert.equal(totalPoints(s), 0);
  assert.equal(st.players[0].done, false, "pure");
  let all = st;
  for (let i = 0; i < PLAYERS; i++) all = skip(all);
  assert.equal(isDone(all), true);
  assert.equal(activePlayer(all), -1);
});

test("a perfect day is 500", () => {
  let st = newState(ids);
  for (let i = 0; i < PLAYERS; i++) st = take(tryFact(st, F["Only fact"], 0, facts).state);
  assert.equal(totalPoints(st), MAX_POINTS);
  assert.equal(verdict(totalPoints(st)), "One of one");
});

test("best: smallest count over singles and pairs; ties go to the pair of most everyday facts, then text", () => {
  const ps = [
    { t: "Fact A", c: "college", a: range(0, 6) },
    { t: "Fact B", c: "college", a: [0, 1, 2, 3, 6, 7] },
    { t: "Fact C", c: "college", a: [0, 10, 11, 12, 13, 14, 15, 16] },
    { t: "Fact D", c: "college", a: [0, 1, 20, 21] },
    { t: "Not mine", c: "college", a: [5] },
  ];
  const fs = usableFacts(ps);
  const b = best(0, fs);
  assert.equal(b.n, 1);
  assert.deepEqual(b.facts.map((f) => f.t), ["Fact A", "Fact C"], "A+C and B+C tie on total size 14, A sorts first; C+D is only 12");
  // a single that is as rare as the best pair loses to the everyday pair
  const withSingle = usableFacts([...ps, { t: "Fact E", c: "college", a: [0] }]);
  assert.deepEqual(best(0, withSingle).facts.map((f) => f.t), ["Fact A", "Fact C"]);
  // a pair no rarer than its rarer half is not a pair
  const redundant = usableFacts([{ t: "Small", c: "college", a: [0, 1] }, { t: "Big", c: "college", a: range(0, 100) }]);
  const r = best(0, redundant);
  assert.deepEqual(r.facts.map((f) => f.t), ["Small"]);
  assert.equal(r.n, 2);
  assert.equal(best(500, fs), null, "fits nothing");
  const real = best(0, facts);
  assert.equal(real.n, 1);
});

test("othersFitting: up to five, most famous first, never the player, with the rest counted", () => {
  const rows = Array.from({ length: 30 }, (_, i) => [`P${i}`, i / 100, 2000, 2010, 900 + i]);
  const fs = usableFacts([{ t: "Wide", c: "college", a: range(0, 20) }, { t: "Evens", c: "college", a: range(0, 20).filter((i) => i % 2 === 0) }]);
  const w = othersFitting([fs[0]], 3, rows, 5);
  assert.deepEqual(w.list, [19, 18, 17, 16, 15]);
  assert.equal(w.more, 14);
  assert.equal(w.total, 19);
  const both = othersFitting(fs, 4, rows, 5);
  assert.deepEqual(both.list, [18, 16, 14, 12, 10]);
  assert.equal(both.more, 4);
  assert.deepEqual(othersFitting([fs[0]], 3, rows, 50).list.length, 19);
  assert.deepEqual(othersFitting([], 3, rows), { list: [], more: 0, total: 0 });
  assert.equal(categoryText([{ label: "A" }, { label: "B" }]), "A + B");
  assert.equal(intersectionSize(new Set([1, 2, 3]), new Set([2, 3, 4, 5])), 2);
});

test("sanitizeState: junk becomes a fresh game, and different ids reset it", () => {
  for (const raw of [null, undefined, 5, "x", {}, { players: "no" }, { players: [] }]) {
    assert.deepEqual(sanitizeState(raw, ids), newState(ids));
  }
  const good = tryFact(newState(ids), F["Five fact"], 0, facts).state;
  const raw = JSON.parse(JSON.stringify(good));
  assert.deepEqual(sanitizeState(raw, ids), good, "round trip");
  assert.deepEqual(sanitizeState(raw, [101, 102, 103, 104, 999]), newState([101, 102, 103, 104, 999]));
  assert.deepEqual(sanitizeState(raw, [102, 101, 103, 104, 105]).players.map((p) => p.facts.length), [0, 0, 0, 0, 0]);
  const junk = JSON.parse(JSON.stringify(good));
  junk.players[0].facts.push(null, { t: 5, n: 2 }, { t: "x", n: 0 }, { t: "ok", n: 3 });
  junk.players[0].wrong = ["a", "a", 7, "b", "c", "d"];
  const s = sanitizeState(junk, ids).players[0];
  assert.deepEqual(s.facts, [{ t: "Five fact", n: 5 }, { t: "ok", n: 3 }], "two good facts at most");
  assert.deepEqual(s.wrong, ["a", "b", "c"]);
  assert.equal(s.done, true, "two facts or three wrong ends him");
  const missingDone = JSON.parse(JSON.stringify(newState(ids)));
  missingDone.players[1].wrong = ["a", "b", "c"];
  assert.equal(sanitizeState(missingDone, ids).players[1].done, true);
});

test("oneStatus: from the saved state alone", () => {
  assert.deepEqual(oneStatus(null), { pill: "New today", button: "Play" });
  assert.deepEqual(oneStatus(newState(ids)), { pill: "New today", button: "Play" });
  assert.deepEqual(oneStatus({ started: true }), { pill: "New today", button: "Play" });
  const one = take(tryFact(newState(ids), F["Five fact"], 0, facts).state);
  assert.deepEqual(oneStatus(one), { pill: "Resume · 2 of 5", button: "Resume" });
  let st = newState(ids);
  for (let i = 0; i < PLAYERS; i++) st = take(tryFact(st, F["Five fact"], 0, facts).state);
  assert.deepEqual(oneStatus(st), { pill: "Done · 385 pts", button: "See results" });
});

test("verdict and bands line up", () => {
  const v = [[0, "End of the bench"], [99, "End of the bench"], [100, "Sixth man"], [199, "Sixth man"], [200, "Starter"], [299, "Starter"],
    [300, "All-Star"], [399, "All-Star"], [400, "MVP"], [499, "MVP"], [500, "One of one"]];
  for (const [p, name] of v) assert.equal(verdict(p), name, String(p));
  assert.equal(BANDS.length, 6);
  assert.deepEqual([0, 99, 100, 299, 300, 499, 500].map(bandIndex), [0, 0, 1, 2, 3, 4, 5]);
});

test("shareText: a square and a count per player, never the facts or the names", () => {
  let st = newState(ids);
  st = take(tryFact(st, F["Only fact"], 0, facts).state); // 100
  st = take(tryFact(st, F["Five fact"], 0, facts).state); // 77
  st = take(tryFact(st, F["Twenty-five fact"], 0, facts).state); // 53
  st = take(tryFact(st, F["Hundred fact"], 0, facts).state); // 33
  st = skip(st); // 0
  const lines = shareText({ label: "One of One #3", state: st, url: "https://x.test/" }).split("\n");
  assert.deepEqual(lines, ["One of One #3 · 263/500", "🟦 1 of 1", "🟩 1 of 5", "🟨 1 of 25", "🟧 1 of 100", "⬛", "https://x.test/"]);
  const text = lines.join("\n");
  assert.ok(!/fact|P\d|101/i.test(text.replace("https://x.test/", "")));
  // thresholds: 90 blue, 80 and 60 green, 50 yellow, 10 orange
  const mk = (n, wrongs) => ({ started: true, players: [{ id: 1, facts: [{ t: "a", n }], wrong: Array(wrongs).fill("w"), done: true }] });
  const sq = (n, w) => shareText({ label: "L", state: mk(n, w), url: "u" }).split("\n")[1].slice(0, 2);
  assert.deepEqual([sq(2, 0), sq(1, 1), sq(1, 2), sq(2, 2), sq(2, 1), sq(100, 1), sq(900, 0)], ["🟦", "🟩", "🟩", "🟨", "🟩", "🟧", "🟧"]);
  assert.equal(sq(1, 3), "⬛");
});

test("summarizeOne: played, average, best, perfect, streaks, distribution", () => {
  const h = { 1: 500, 2: 410, 3: 120, 5: 300, 6: 200, 7: 280, 9: 100 };
  const s = summarizeOne(h, 7);
  assert.equal(s.played, 6, "day 9 is in the future");
  assert.equal(s.best, 500);
  assert.equal(s.perfect, 1);
  assert.equal(s.avg, Math.round((500 + 410 + 120 + 300 + 200 + 280) / 6));
  assert.equal(s.maxStreak, 3);
  assert.equal(s.streak, 3, "5, 6, 7");
  assert.deepEqual(s.dist, [0, 1, 2, 1, 1, 1]);
  assert.equal(summarizeOne({ 1: 100, 2: 100 }, 3).streak, 2, "survives an unplayed today");
  assert.equal(summarizeOne({ 1: 100 }, 5).streak, 0);
  assert.deepEqual(summarizeOne(null, 4), { played: 0, avg: 0, best: 0, perfect: 0, streak: 0, maxStreak: 0, dist: [0, 0, 0, 0, 0, 0] });
  assert.equal(summarizeOne({ 1: "x", 2: 1.5, 0: 100 }, 4).played, 0);
});

// --- the picker's search -------------------------------------------------------------------
const real = usableFacts([
  { t: "Played for the Philadelphia 76ers (incl. Syracuse Nationals)", c: "team", a: [1] },
  { t: "Played for the Philadelphia 76ers (incl. Syracuse Nationals) in the 1990s", c: "team-era", a: [1] },
  { t: "Played for the Cleveland Cavaliers", c: "team", a: [1] },
  { t: "Played for the Dallas Mavericks", c: "team", a: [1] },
  { t: "Played for the Minnesota Timberwolves", c: "team", a: [1] },
  { t: "Played for the Portland Trail Blazers", c: "team", a: [1] },
  { t: "Played for the Oklahoma City Thunder (incl. Seattle SuperSonics)", c: "team", a: [1] },
  { t: "Played for the Washington Wizards (incl. Bullets & Chicago Packers/Zephyrs)", c: "team", a: [1] },
  { t: "Played for the Golden State Warriors (incl. Philadelphia & San Francisco Warriors)", c: "team", a: [1] },
  { t: "Went to college at California-Los Angeles", c: "college", a: [1] },
  { t: "Went to college at Connecticut", c: "college", a: [1] },
  { t: "Went to college at St. John's (NY)", c: "college", a: [1] },
  { t: "Scored 15,000+ career points", c: "career", a: [1] },
  { t: "Averaged 10+ points in a season for the Boston Celtics (40+ games)", c: "team-season", a: [1] },
  { t: "Won Defensive Player of the Year", c: "awards", a: [1] },
  { t: "Won Rookie of the Year", c: "awards", a: [1] },
  { t: "Won Most Improved Player", c: "awards", a: [1] },
  { t: "Won an NBA championship", c: "awards", a: [1] },
  { t: "Won a title with the Boston Celtics", c: "titles", a: [1] },
  { t: "Won a title in the 1980s", c: "titles", a: [1] },
  { t: "Played in the NBA in the 1990s", c: "era", a: [1] },
  { t: "Was a first-round pick in the 2000s", c: "draft", a: [1] },
  { t: "Was drafted by the Chicago Bulls", c: "draft-team", a: [1] },
  { t: "Averaged 2+ steals in a season (40+ games)", c: "season", a: [1] },
  { t: "Played 5+ seasons for the Chicago Bulls", c: "team-season", a: [1] },
  { t: "Played for the Chicago Bulls", c: "team", a: [1] },
  { t: "Went to college at Duke", c: "college", a: [1] },
]);
const hit = (q) => search(q, real).map((f) => f.label);

test("search: tokens prefix-match words of the full text, symbols and commas tolerated", () => {
  assert.deepEqual(hit("duke"), ["Went to college at Duke"]);
  assert.deepEqual(hit("DUKE"), ["Went to college at Duke"]);
  assert.deepEqual(hit("15000"), ["Scored 15,000+ career points"]);
  assert.deepEqual(hit("15,000+"), ["Scored 15,000+ career points"]);
  assert.deepEqual(hit("st johns"), ["Went to college at St. John's (NY)"]);
  assert.deepEqual(hit("steal"), ["Averaged 2+ steals in a season (40+ games)"]);
  assert.deepEqual(hit("cle cav"), ["Played for the Cleveland Cavaliers"]);
  assert.equal(hit("zzzz").length, 0);
  assert.equal(search("", real).length, real.length, "empty query is everything");
  assert.equal(hit("chicago").length, 4, "the Wizards note names the Chicago Packers");
  assert.equal(hit("bulls ").length, 3);
  assert.ok(hit("10+ points").includes("Averaged 10+ points in a season for the Boston Celtics (40+ games)"));
});

test("search: decades and nicknames", () => {
  assert.deepEqual(hit("90s").sort(), ["Played for the Philadelphia 76ers in the 1990s"]);
  assert.deepEqual(hit("1980s"), ["Won a title in the 1980s"]);
  assert.deepEqual(hit("00s"), ["Was a first-round pick in the 2000s"]);
  assert.deepEqual(hit("sixers").sort(), ["Played for the Philadelphia 76ers", "Played for the Philadelphia 76ers in the 1990s"]);
  assert.deepEqual(hit("cavs"), ["Played for the Cleveland Cavaliers"]);
  assert.deepEqual(hit("mavs"), ["Played for the Dallas Mavericks"]);
  assert.deepEqual(hit("wolves"), ["Played for the Minnesota Timberwolves"]);
  assert.deepEqual(hit("blazers"), ["Played for the Portland Trail Blazers"]);
  assert.deepEqual(hit("sonics"), ["Played for the Oklahoma City Thunder"]);
  assert.deepEqual(hit("supersonics"), ["Played for the Oklahoma City Thunder"]);
  assert.deepEqual(hit("bullets"), ["Played for the Washington Wizards"]);
  assert.deepEqual(hit("dubs"), ["Played for the Golden State Warriors"]);
  assert.deepEqual(hit("ucla"), ["Went to college at California-Los Angeles"]);
  assert.deepEqual(hit("uconn"), ["Went to college at Connecticut"]);
  assert.deepEqual(hit("dpoy"), ["Won Defensive Player of the Year"]);
  assert.deepEqual(hit("roy"), ["Won Rookie of the Year"]);
  assert.deepEqual(hit("mip"), ["Won Most Improved Player"]);
  for (const q of ["ring", "champion", "title"]) {
    const r = hit(q);
    assert.ok(r.includes("Won an NBA championship") && r.includes("Won a title with the Boston Celtics"), q);
  }
});

test("search: order is stable (played-for first, then alphabetical), never by count", () => {
  const all = search("", real).map((f) => f.label);
  const playedFor = all.filter((l) => l.startsWith("Played for the"));
  assert.deepEqual(all.slice(0, playedFor.length), playedFor, "played-for facts first");
  assert.deepEqual(playedFor, [...playedFor].sort((a, b) => a.localeCompare(b, "en", { numeric: true })));
  const rest = all.slice(playedFor.length);
  assert.deepEqual(rest, [...rest].sort((a, b) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" })));
  // making a fact huge doesn't move it
  const big = usableFacts([{ t: "Went to college at Duke", c: "college", a: range(0, 5000) }, { t: "Went to college at Ohio", c: "college", a: [1] }]);
  assert.deepEqual(search("", big).map((f) => f.label), ["Went to college at Duke", "Went to college at Ohio"]);
  assert.deepEqual(orderFacts(big).map((f) => f.t), search("", big).map((f) => f.t));
  assert.equal(search("", real, 3).length, 3);
});

test("chips and teams", () => {
  assert.deepEqual(CHIPS.map((c) => c.label), ["Teams", "Decades", "Draft", "College", "Awards & titles", "Season stats", "Career"]);
  const chipsOf = (t) => factChips(real.find((f) => f.t.startsWith(t)));
  assert.deepEqual(chipsOf("Played for the Cleveland"), ["teams"]);
  assert.deepEqual(chipsOf("Played for the Philadelphia 76ers (incl. Syracuse Nationals) in"), ["teams", "decades"]);
  assert.deepEqual(chipsOf("Averaged 10+ points in a season for the Boston"), ["teams"]);
  assert.deepEqual(chipsOf("Won a title with the Boston"), ["teams", "awards"]);
  assert.deepEqual(chipsOf("Won a title in the 1980s"), ["decades", "awards"]);
  assert.equal(real.some((f) => f.c === "era"), false, "his years are on screen, so eras are out");
  assert.deepEqual(chipsOf("Was drafted by"), ["teams", "draft"]);
  assert.deepEqual(chipsOf("Was a first-round"), ["draft", "decades"]);
  assert.deepEqual(chipsOf("Went to college at Duke"), ["college"]);
  assert.deepEqual(chipsOf("Won Rookie"), ["awards"]);
  assert.deepEqual(chipsOf("Averaged 2+ steals"), ["season"]);
  assert.deepEqual(chipsOf("Scored 15,000"), ["career"]);
  const teams = teamNames(real);
  assert.deepEqual(teams, [...teams].sort());
  assert.ok(teams.includes("Washington Wizards") && !teams.includes("Washington Wizards (incl. Bullets & Chicago Packers/Zephyrs)"));
  assert.equal(teams.length, 9);
  assert.deepEqual(factsForTeam("Boston Celtics", real).map((f) => f.t).sort(),
    ["Averaged 10+ points in a season for the Boston Celtics (40+ games)", "Won a title with the Boston Celtics"]);
  assert.equal(factsForTeam("Chicago Bulls", real).length, 3, "played for, drafted by, 5+ seasons");
});
