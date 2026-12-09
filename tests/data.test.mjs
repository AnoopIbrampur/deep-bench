// Consistency checks on the built site data. Skipped until the build has run.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const dir = new URL("../site/data/", import.meta.url);
const has = existsSync(new URL("prompts.json", dir));
const read = (f) => JSON.parse(readFileSync(new URL(f, dir), "utf8"));

test("site data is internally consistent", { skip: !has && "no built data" }, () => {
  const players = read("players.json");
  const prompts = read("prompts.json");
  const schedule = read("schedule.json");
  for (const [name, fame, from, to] of players) {
    assert.ok(name.length > 0);
    assert.ok(fame >= 0 && fame <= 1, `${name} fame ${fame}`);
    assert.ok(from <= to, `${name} years`);
  }
  for (const p of prompts) {
    assert.ok(p.a.length >= 25 || prompts.length < 50, `${p.t} has ${p.a.length}`);
    assert.equal(new Set(p.a).size, p.a.length, `${p.t} duplicate answers`);
    for (const i of p.a) assert.ok(i >= 0 && i < players.length);
  }
  assert.equal(new Set(prompts.map((p) => p.t)).size, prompts.length, "duplicate prompt text");
  for (const day of schedule) {
    assert.equal(new Set(day).size, day.length);
    for (const i of day) assert.ok(i >= 0 && i < prompts.length);
  }
});

test("preseason.json is consistent", { skip: !has && "no built data" }, () => {
  const prompts = read("prompts.json");
  const pre = read("preseason.json");
  assert.equal(pre.length, 30);
  for (const day of pre) {
    assert.equal(day.length, 7);
    assert.equal(new Set(day).size, 7);
    for (const i of day) assert.ok(Number.isInteger(i) && i >= 0 && i < prompts.length);
    assert.equal(new Set(day.map((i) => prompts[i].c)).size, 7, "a preseason day repeats a category");
  }
});
