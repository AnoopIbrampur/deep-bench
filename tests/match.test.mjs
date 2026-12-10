import test from "node:test";
import assert from "node:assert/strict";
import { normalize, editDistance, buildIndex, resolve, suggestNames } from "../site/js/match.js";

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

const NAMES = ["Nikola Jokić", "Gary Payton", "Gary Payton II", "Magic Johnson", "Kevin Johnson", "Joe Johnson", "Dennis Johnson", "Giannis Antetokounmpo", "Shaquille O'Neal", "Johnny Davis"];

test("suggestNames needs two letters and finds nothing for nonsense", () => {
  assert.deepEqual(suggestNames("", NAMES), []);
  assert.deepEqual(suggestNames("j", NAMES), []);
  assert.deepEqual(suggestNames(" j ", NAMES), []);
  assert.deepEqual(suggestNames("zzzz", NAMES), []);
  assert.deepEqual(suggestNames("jo", NAMES).length > 0, true);
});

test("suggestNames ranks full-name prefix, then word prefixes, then substring", () => {
  // "joh": prefix = Johnny Davis; word-prefix = the Johnsons; no substring-only here
  assert.deepEqual(suggestNames("joh", NAMES), ["Johnny Davis", "Dennis Johnson", "Joe Johnson", "Kevin Johnson", "Magic Johnson"]);
  // "ohn": substring only
  assert.equal(suggestNames("ohn", NAMES)[0], "Dennis Johnson");
  assert.deepEqual(suggestNames("g pay", NAMES), ["Gary Payton", "Gary Payton II"]);
});

test("suggestNames ties are alphabetical, not by input order", () => {
  const rev = [...NAMES].reverse();
  assert.deepEqual(suggestNames("johnson", rev), ["Dennis Johnson", "Joe Johnson", "Kevin Johnson", "Magic Johnson"]);
});

test("suggestNames ignores accents, punctuation and suffixes, and honors the limit", () => {
  assert.deepEqual(suggestNames("jokic", NAMES), ["Nikola Jokić"]);
  assert.deepEqual(suggestNames("oneal", NAMES), ["Shaquille O'Neal"]);
  assert.deepEqual(suggestNames("payton jr", NAMES), ["Gary Payton", "Gary Payton II"]);
  assert.equal(suggestNames("jo", NAMES, 3).length, 3);
  assert.equal(suggestNames("jo", NAMES, 4).length, 4);
});
