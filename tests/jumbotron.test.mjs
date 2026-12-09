import test from "node:test";
import assert from "node:assert/strict";
import { reelNames, waveAmp, spriteSVG } from "../site/js/jumbotron.js";

const fame = { 1: 0.2, 2: 0.9, 3: 0.5, 4: 0.7 };
const names = { 1: "Don Eliason", 2: "Larry Bird", 3: "Brian Scalabrine", 4: "Paul Pierce" };
const fameOf = (id) => fame[id];
const nameOf = (id) => names[id];

test("reelNames orders by fame, most famous first, uppercase", () => {
  assert.deepEqual(reelNames([1, 2, 3, 4], fameOf, nameOf), ["LARRY BIRD", "PAUL PIERCE", "BRIAN SCALABRINE", "DON ELIASON"]);
});

test("reelNames caps at n", () => {
  assert.deepEqual(reelNames([1, 2, 3, 4], fameOf, nameOf, 2), ["LARRY BIRD", "PAUL PIERCE"]);
});

test("reelNames returns fewer when there are fewer answers than n", () => {
  assert.equal(reelNames([3, 1], fameOf, nameOf, 10).length, 2);
  assert.deepEqual(reelNames([], fameOf, nameOf), []);
});

test("reelNames does not mutate its input", () => {
  const ids = [1, 2, 3];
  reelNames(ids, fameOf, nameOf);
  assert.deepEqual(ids, [1, 2, 3]);
});

test("waveAmp stays in 2..7 and rises with points", () => {
  assert.equal(waveAmp(0), 2);
  assert.equal(waveAmp(100), 7);
  assert.equal(waveAmp(-5), 2);
  assert.equal(waveAmp(250), 7);
  let prev = 0;
  for (let p = 0; p <= 100; p++) {
    const a = waveAmp(p);
    assert.ok(a >= 2 && a <= 7);
    assert.ok(a >= prev);
    prev = a;
  }
});

test("spriteSVG returns an svg containing the jersey color and right viewBox", () => {
  const s = spriteSVG("#34d399", "#8d5524");
  assert.ok(s.startsWith("<svg"));
  assert.ok(s.includes('fill="#34d399"'));
  assert.ok(s.includes('fill="#8d5524"'));
  assert.ok(s.includes('viewBox="0 0 12 14"'));
  assert.ok(s.includes('width="30"') && s.includes('height="35"'));
});

test("spriteSVG falls back on invalid colors", () => {
  const s = spriteSVG('red" onload="x', "<script>");
  assert.ok(s.includes('fill="#475569"'));
  assert.ok(s.includes('fill="#e0ac69"'));
  assert.ok(!s.includes("onload") && !s.includes("<script"));
});
