import test from "node:test";
import assert from "node:assert/strict";
import { cutsStatus, cutsMeta, dateTag, clockLine, liveCount, GAMES } from "../site/js/hub.js";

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
