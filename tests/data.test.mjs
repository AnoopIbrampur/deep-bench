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

const hasLanes = existsSync(new URL("lanes-schedule.json", dir)) && has;

test("lanes-schedule.json: 365 days and 30 preseason boards, each a full 48-letter tiling of its answers", { skip: !hasLanes && "no lanes data" }, async () => {
  const { COLS, ROWS, SIZE, adjacent, wordOf, puzzleFor } = await import("../site/js/lanescore.js");
  const sched = read("lanes-schedule.json");
  const players = read("players.json");
  const known = new Set(players.map((p) => p[0]));
  assert.equal(sched.days.length, 365);
  assert.equal(sched.preseason.length, 30);
  for (const [kind, list] of [["day", sched.days], ["pre", sched.preseason]]) {
    list.forEach((d, i) => {
      const where = `${kind} ${i + 1} (${d.c})`;
      assert.equal(typeof d.c, "string");
      assert.ok(d.c.length > 0, where);
      assert.match(d.g, /^[A-Z]{48}$/, `${where} grid`);
      assert.equal(d.g.length, SIZE);
      const puz = puzzleFor(kind, i + 1, sched);
      assert.equal(puz.grid, d.g);
      assert.ok(d.w.length >= 5 && d.w.length <= 8, `${where} has ${d.w.length} theme words`);
      assert.equal(puz.answers.length, d.w.length + 1);
      const used = [];
      for (const a of puz.answers) {
        assert.equal(wordOf(d.g, a.path), a.word, `${where} path spells ${a.word}`);
        assert.equal(new Set(a.path).size, a.path.length, `${where} ${a.word} reuses a square`);
        for (let k = 1; k < a.path.length; k++) assert.ok(adjacent(a.path[k - 1], a.path[k]), `${where} ${a.word} step ${k}`);
        for (const c of a.path) assert.ok(Number.isInteger(c) && c >= 0 && c < SIZE);
        used.push(...a.path);
        if (a.name) assert.ok(known.has(a.name), `${where}: ${a.name} is not in players.json`);
      }
      assert.equal(used.length, SIZE, `${where} covers the board`);
      assert.deepEqual([...used].sort((x, y) => x - y), Array.from({ length: SIZE }, (_, c) => c), `${where} uses every square exactly once`);
      assert.equal(new Set(puz.answers.map((a) => a.word)).size, puz.answers.length, `${where} repeats a word`);
      // the full-court pass runs from one side to the opposite side
      const span = puz.answers.find((a) => a.span);
      const cols = span.path.map((c) => c % COLS), rows = span.path.map((c) => Math.floor(c / COLS));
      const sides = (Math.min(...cols) === 0 && Math.max(...cols) === COLS - 1) || (Math.min(...rows) === 0 && Math.max(...rows) === ROWS - 1);
      assert.ok(sides, `${where}: ${span.word} does not cross the board`);
    });
  }
});

const hasStarting = existsSync(new URL("starting.json", dir)) && existsSync(new URL("players.json", dir));

test("starting.json: 365 days and 30 preseason sets, five distinct boards each with five different top players", { skip: !hasStarting && "no starting data" }, () => {
  const d = read("starting.json");
  const known = new Set(read("players.json").map((p) => p[4]));
  assert.equal(d.days.length, 365);
  assert.equal(d.preseason.length, 30);
  d.prompts.forEach((p, i) => {
    assert.equal(typeof p.t, "string");
    assert.ok(p.t.length > 0, `prompt ${i}`);
    assert.ok(p.a.length >= 8, `${p.t} has ${p.a.length} players`);
    assert.equal(new Set(p.a).size, p.a.length, `${p.t} repeats a player`);
    for (const id of p.a) assert.ok(known.has(id), `${p.t}: ${id} is not in players.json`);
  });
  assert.equal(new Set(d.prompts.map((p) => p.t)).size, d.prompts.length, "duplicate prompt text");
  for (const [kind, list] of [["day", d.days], ["pre", d.preseason]]) {
    list.forEach((boards, i) => {
      const where = `${kind} ${i + 1}`;
      assert.equal(boards.length, 5, where);
      assert.equal(new Set(boards).size, 5, `${where} repeats a prompt`);
      for (const b of boards) assert.ok(Number.isInteger(b) && b >= 0 && b < d.prompts.length, `${where} prompt index ${b}`);
      const tops = boards.flatMap((b) => d.prompts[b].a.slice(0, 5));
      assert.equal(new Set(tops).size, tops.length, `${where}: two boards share a top-five player`);
    });
  }
});

const hasOne = existsSync(new URL("one.json", dir)) && existsSync(new URL("players.json", dir)) && existsSync(new URL("prompts.json", dir));

test("one.json: 365 days and 30 preseason sets of five distinct known players, each with plenty of facts", { skip: !hasOne && "no One of One data" }, () => {
  const d = read("one.json");
  const rows = read("players.json");
  const index = new Map(rows.map((p, i) => [p[4], i]));
  const facts = new Map();
  for (const p of read("prompts.json")) {
    if (p.c === "name" || p.c === "two-teams") continue;
    for (const i of p.a) facts.set(i, (facts.get(i) || 0) + 1);
  }
  const fold = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  assert.equal(d.days.length, 365);
  assert.equal(d.preseason.length, 30);
  for (const [kind, list] of [["day", d.days], ["pre", d.preseason]]) {
    list.forEach((ids, i) => {
      const where = `${kind} ${i + 1}`;
      assert.equal(ids.length, 5, where);
      assert.equal(new Set(ids).size, 5, `${where} repeats a player`);
      for (const id of ids) {
        assert.ok(index.has(id), `${where}: ${id} is not in players.json`);
        assert.ok((facts.get(index.get(id)) || 0) >= 12, `${where}: ${rows[index.get(id)][0]} fits too few facts`);
      }
      const names = ids.map((id) => fold(rows[index.get(id)][0]));
      assert.equal(new Set(names).size, 5, `${where} has two players with one name`);
    });
  }
  // a star never repeats within 25 days: the first 75 of the pool are the two a day
  const seen = new Map();
  d.days.forEach((ids, n) => {
    for (const id of [ids[0], ids[3]]) {
      assert.ok(!seen.has(id) || n - seen.get(id) >= 25, `${id} comes back after ${n - seen.get(id)} days`);
      seen.set(id, n);
    }
  });
  const rest = new Map();
  d.days.forEach((ids, n) => {
    for (const id of [ids[1], ids[2], ids[4]]) {
      assert.ok(!rest.has(id) || n - rest.get(id) >= 50, `${id} comes back after ${n - rest.get(id)} days`);
      rest.set(id, n);
    }
  });
});
