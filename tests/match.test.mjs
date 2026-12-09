import test from "node:test";
import assert from "node:assert/strict";
import { normalize, editDistance, buildIndex, resolve } from "../site/js/match.js";

const players = [
  { id: 1, name: "Nikola Jokić" },
  { id: 2, name: "Gary Payton" },
  { id: 3, name: "Gary Payton II" },
  { id: 4, name: "Magic Johnson" },
  { id: 5, name: "Kevin Johnson" },
  { id: 6, name: "Giannis Antetokounmpo" },
  { id: 7, name: "Mike James" },
  { id: 8, name: "Mike James" },
  { id: 9, name: "Shaquille O'Neal" },
];
const idx = buildIndex(players);

test("normalize strips accents, punctuation, suffixes", () => {
  assert.equal(normalize("Nikola Jokić"), "nikola jokic");
  assert.equal(normalize("Gary Payton II"), "gary payton");
  assert.equal(normalize("  Shaquille O'Neal "), "shaquille oneal");
  assert.equal(normalize("Tim Hardaway Jr."), "tim hardaway");
});

test("edit distance counts transpositions as one", () => {
  assert.equal(editDistance("jokic", "jokci"), 1);
  assert.equal(editDistance("abc", "abc"), 0);
  assert.equal(editDistance("kitten", "sitting"), 3);
});

test("exact full name, any accents", () => {
  assert.deepEqual(resolve(idx, "nikola jokic").ids, [1]);
  assert.deepEqual(resolve(idx, "SHAQUILLE ONEAL").ids, [9]);
});

test("suffix collision returns both players", () => {
  assert.deepEqual(resolve(idx, "Gary Payton").ids.sort(), [2, 3]);
});

test("unique last name alone is accepted", () => {
  assert.deepEqual(resolve(idx, "Antetokounmpo").ids, [6]);
});

test("shared last name alone is ambiguous", () => {
  const r = resolve(idx, "Johnson");
  assert.deepEqual(r.ids, []);
  assert.equal(r.how, "ambiguous");
});

test("one typo forgiven, unambiguous", () => {
  assert.deepEqual(resolve(idx, "Magic Jonson").ids, [4]);
  assert.deepEqual(resolve(idx, "Giannis Antetokounpo").ids, [6]);
});

test("too many typos fail", () => {
  assert.deepEqual(resolve(idx, "Mgc Jnsn").ids, []);
});

test("duplicate names return every id", () => {
  assert.deepEqual(resolve(idx, "mike james").ids, [7, 8]);
});

test("empty and garbage", () => {
  assert.equal(resolve(idx, "   ").how, "empty");
  assert.equal(resolve(idx, "xyz").how, "unknown");
});

const more = buildIndex([
  { id: 20, name: "Stephen Curry" }, { id: 21, name: "Seth Curry" }, { id: 22, name: "Cameron Johnson" },
  { id: 23, name: "Metta World Peace" }, { id: 24, name: "Anfernee Hardaway" }, { id: 25, name: "Kareem Abdul-Jabbar" },
  { id: 26, name: "Robert Smith" }, { id: 27, name: "Bobby Smith" },
]);
test("nicknames, old names and short first names resolve", () => {
  for (const [typed, id] of [["Steph Curry", 20], ["Cam Johnson", 22], ["Ron Artest", 23], ["Penny Hardaway", 24], ["kareem", 25]]) {
    assert.deepEqual(resolve(more, typed).ids, [id], typed);
  }
});
test("a short first name two players could have stays ambiguous", () => {
  assert.equal(resolve(more, "Bob Smith").how, "ambiguous");
});
test("every alias points at a real player", async () => {
  const { readFileSync } = await import("node:fs");
  const { ALIASES } = await import("../site/js/aliases.js");
  const rows = JSON.parse(readFileSync(new URL("../site/data/players.json", import.meta.url)));
  const full = new Set(rows.map((r) => normalize(r[0])));
  assert.deepEqual(Object.entries(ALIASES).filter(([, to]) => ![].concat(to).every((n) => full.has(normalize(n)))), []);
  // an alias that is itself a listed player would never be reached
  assert.deepEqual(Object.keys(ALIASES).filter((a) => full.has(normalize(a))), []);
});
