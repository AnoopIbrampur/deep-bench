import test from "node:test";
import assert from "node:assert/strict";
import { shareText } from "../site/js/share.js";
import { summarize } from "../site/js/stats.js";

test("share text has total, squares, deepest cut", () => {
  const t = shareText(3, [{ points: 95 }, { points: 0 }, { points: 61 }, { points: 30 }, { points: 2 }, { points: 100 }, { points: 0 }], "https://x");
  assert.equal(t, "Deep Bench #3 · 288/700\n🟦⬛🟩🟨🟧🟦⬛\nDeepest cut: 100\nhttps://x");
});

test("empty history", () => {
  assert.deepEqual(summarize({}, 5), { played: 0, avg: 0, best: 0, streak: 0, longest: 0 });
});

test("streak counts back from today", () => {
  const s = summarize({ 1: 100, 2: 200, 4: 300, 5: 400 }, 5);
  assert.equal(s.streak, 2);
  assert.equal(s.longest, 2);
  assert.equal(s.best, 400);
  assert.equal(s.avg, 250);
  assert.equal(s.played, 4);
});

test("streak survives if today not played yet", () => {
  assert.equal(summarize({ 3: 1, 4: 1 }, 5).streak, 2);
  assert.equal(summarize({ 3: 1 }, 5).streak, 0);
});
