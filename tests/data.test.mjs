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

const hasScout = existsSync(new URL("scout-players.json", dir)) && existsSync(new URL("scout-schedule.json", dir));

test("scout-players.json is well formed", { skip: !hasScout && "no scout data" }, () => {
  const { teams, players } = read("scout-players.json");
  const abbrs = Object.keys(teams);
  assert.equal(abbrs.length, 30);
  for (const [abbr, t] of Object.entries(teams)) {
    assert.equal(t.length, 3, abbr);
    assert.equal(typeof t[0], "string");
    assert.ok(t[1] === "East" || t[1] === "West", `${abbr} conference ${t[1]}`);
    assert.equal(typeof t[2], "string");
  }
  for (const p of players) {
    assert.equal(p.length, 7);
    const [id, name, team, pos, inches, birth, num] = p;
    assert.equal(typeof id, "number");
    assert.equal(typeof name, "string");
    assert.ok(abbrs.includes(team), `${name} team ${team}`);
    assert.equal(typeof pos, "string");
    assert.ok(inches === null || typeof inches === "number", `${name} height`);
    assert.ok(birth === null || typeof birth === "string", `${name} birth`);
    assert.equal(typeof num, "string");
  }
});

test("scout-schedule.json is consistent", { skip: !hasScout && "no scout data" }, () => {
  const { players } = read("scout-players.json");
  const sched = read("scout-schedule.json");
  assert.equal(sched.days.length, 730);
  assert.equal(sched.preseason.length, 30);
  const ids = new Set(players.map((p) => p[0]));
  assert.equal(ids.size, players.length, "duplicate player ids");
  for (const id of [...sched.days, ...sched.preseason]) assert.ok(ids.has(id), `schedule id ${id} not in players`);
});

const hasCross = has && existsSync(new URL("crossover-schedule.json", dir));

test("crossover-schedule.json is well formed", { skip: !hasCross && "no crossover data" }, () => {
  const sched = read("crossover-schedule.json");
  const prompts = read("prompts.json");
  assert.equal(sched.days.length, 730);
  assert.equal(sched.preseason.length, 30);
  const n = sched.criteria.length;
  for (const [text, short] of sched.criteria) {
    assert.equal(typeof text, "string");
    assert.ok(short.length > 0, `${text} has no short label`);
  }
  for (const g of [...sched.days, ...sched.preseason]) {
    assert.equal(g.length, 6);
    assert.equal(new Set(g).size, 6, `grid ${g} repeats a criterion`);
    for (const i of g) assert.ok(Number.isInteger(i) && i >= 0 && i < n, `index ${i} out of range`);
  }
  const texts = new Set(prompts.map((p) => p.t));
  for (const [text] of sched.criteria) assert.ok(texts.has(text), `criterion not in prompts.json: ${text}`);
});

const hasSquads = has && existsSync(new URL("squads-schedule.json", dir));

test("squads-schedule.json is well formed", { skip: !hasSquads && "no squads data" }, () => {
  const sched = read("squads-schedule.json");
  const ids = new Set(read("players.json").map((p) => p[4]));
  assert.equal(sched.days.length, 730);
  assert.equal(sched.preseason.length, 30);
  const n = sched.criteria.length;
  for (const [text, label] of sched.criteria) {
    assert.equal(typeof text, "string");
    assert.ok(label.length > 0, `${text} has no label`);
  }
  for (const day of [...sched.days, ...sched.preseason]) {
    assert.equal(day.length, 4);
    assert.deepEqual(day.map((g) => g[1]).sort(), [1, 2, 3, 4], "each level exactly once");
    assert.equal(new Set(day.map((g) => g[0])).size, 4, "a criterion repeats in one day");
    const all = [];
    for (const g of day) {
      assert.equal(g.length, 6);
      assert.ok(Number.isInteger(g[0]) && g[0] >= 0 && g[0] < n, `criterion index ${g[0]} out of range`);
      all.push(...g.slice(2));
    }
    assert.equal(new Set(all).size, 16, `day ${day} does not have 16 distinct players`);
    for (const id of all) assert.ok(ids.has(id), `player id ${id} not in players.json`);
  }
});

const hasPerfect = existsSync(new URL("perfect-pool.json", dir)) && existsSync(new URL("perfect-schedule.json", dir));

test("perfect-pool.json is well formed", { skip: !hasPerfect && "no perfect data" }, async () => {
  const { ROW } = await import("../site/js/perfectcore.js");
  const pool = read("perfect-pool.json");
  assert.ok(pool.model.cats.length === 5);
  for (const r of pool.rows) {
    assert.equal(r.length, 12);
    assert.ok(Array.isArray(r[ROW.z]) && r[ROW.z].length === 5);
    assert.ok(["G", "F", "C", "GF", "FC"].includes(r[ROW.pos]), `position ${r[ROW.pos]}`);
  }
  for (const [key, s] of Object.entries(pool.spins)) {
    assert.ok(s.rows.length >= 1, key);
    for (const i of s.rows) assert.ok(Number.isInteger(i) && i >= 0 && i < pool.rows.length, `${key} row ${i}`);
  }
});

test("perfect-schedule.json: spins are known, ten distinct teams a day, and each day's best five really goes 82-0", { skip: !hasPerfect && "no perfect data" }, async () => {
  const { ROW, ROUNDS, blocked, record, assign, findRow, pool } = await import("../site/js/perfectcore.js");
  const data = read("perfect-pool.json");
  const sched = read("perfect-schedule.json");
  assert.equal(sched.days.length, 730);
  assert.equal(sched.preseason.length, 30);
  for (const d of [...sched.days, ...sched.preseason]) {
    assert.equal(d.s.length, 5);
    assert.equal(d.t.length, 5);
    for (const k of [...d.s, ...d.t]) assert.ok(data.spins[k], `unknown spin ${k}`);
    assert.equal(new Set([...d.s, ...d.t].map((k) => k.split("-")[0])).size, 10, "ten distinct teams");
    assert.equal(d.b.length, ROUNDS);
    const rows = d.b.map((b) => findRow(data, b));
    rows.forEach((r, i) => assert.ok(r, `best row ${d.b[i]} not found`));
    const lineup = [];
    for (const r of rows) {
      assert.equal(blocked(lineup, r), null, "best five fit together");
      lineup.push(r);
    }
    assert.ok(assign(rows.map((r) => r[ROW.pos])));
    assert.equal(record(rows, data.model), 82);
    assert.equal(d.w, 82);
    // each best player comes from one of the day's spins
    const all = [...d.s, ...d.t].flatMap((k) => pool(data, k));
    for (const r of rows) assert.ok(all.includes(r), `${r[ROW.name]} is in none of the day's spins`);
  }
});
