import test from "node:test";
import assert from "node:assert/strict";
import { rarityScore, scoreAnswer, band } from "../site/js/score.js";

test("most famous scores 1, least famous 100", () => {
  const fames = [0.9, 0.5, 0.1];
  assert.equal(rarityScore(0.9, fames), 1);
  assert.equal(rarityScore(0.5, fames), 51);
  assert.equal(rarityScore(0.1, fames), 100);
});

test("ties share the better score", () => {
  assert.equal(rarityScore(0.5, [0.5, 0.5, 0.1]), 1);
});

test("single valid answer is worth 100", () => {
  assert.equal(rarityScore(0.3, [0.3]), 100);
});

const fame = { 1: 0.95, 2: 0.2, 3: 0.6, 4: 0.01 };
const fameOf = (id) => fame[id];
const prompt = { answers: [1, 2, 3] };

test("wrong answer scores 0", () => {
  const r = scoreAnswer([4], prompt, fameOf);
  assert.equal(r.points, 0);
  assert.equal(r.fit, false);
  assert.equal(r.id, 4);
});

test("rank and size reported", () => {
  const r = scoreAnswer([2], prompt, fameOf);
  assert.equal(r.points, 100);
  assert.equal(r.rank, 3);
  assert.equal(r.of, 3);
});

test("duplicate name takes the most famous fitting player", () => {
  const r = scoreAnswer([2, 1, 4], prompt, fameOf);
  assert.equal(r.id, 1);
  assert.equal(r.points, 1);
});

test("bands", () => {
  assert.equal(band(0), "miss");
  assert.equal(band(95), "deep");
  assert.equal(band(70), "bench");
  assert.equal(band(30), "rotation");
  assert.equal(band(5), "star");
});
