import test from "node:test";
import assert from "node:assert/strict";
import { localDayNumber, promptsForDay, dateKey, dateForDay, archiveDays } from "../site/js/daily.js";

test("launch day is puzzle 1, uses local date", () => {
  assert.equal(localDayNumber(new Date(2026, 11, 9, 0, 1)), 1);
  assert.equal(localDayNumber(new Date(2026, 11, 9, 23, 59)), 1);
  assert.equal(localDayNumber(new Date(2026, 11, 10, 0, 0)), 2);
  assert.equal(localDayNumber(new Date(2027, 11, 9)), 366);
});

test("date key", () => {
  assert.equal(dateKey(new Date(2027, 0, 5)), "2027-01-05");
});

test("same day, same prompts", () => {
  assert.deepEqual(promptsForDay(42, 500), promptsForDay(42, 500));
});

test("seven distinct prompts per day", () => {
  const p = promptsForDay(3, 500);
  assert.equal(p.length, 7);
  assert.equal(new Set(p).size, 7);
});

test("no repeats within a cycle", () => {
  const pool = 70;
  const seen = new Set();
  for (let d = 1; d <= 10; d++) for (const i of promptsForDay(d, pool)) {
    assert.ok(!seen.has(i), `repeat on day ${d}`);
    seen.add(i);
  }
  assert.equal(seen.size, 70);
});

test("next cycle reshuffles", () => {
  assert.notDeepEqual(promptsForDay(1, 70), promptsForDay(11, 70));
});

test("dateForDay is local midnight and inverts localDayNumber", () => {
  const d1 = dateForDay(1);
  assert.deepEqual([d1.getFullYear(), d1.getMonth(), d1.getDate(), d1.getHours(), d1.getMinutes()], [2026, 11, 9, 0, 0]);
  assert.equal(dateKey(dateForDay(3)), "2026-12-11");
  assert.equal(dateKey(dateForDay(24)), "2027-01-01"); // month/year rollover
  for (const n of [1, 2, 23, 24, 100, 366, 730]) assert.equal(localDayNumber(dateForDay(n)), n);
});

test("archiveDays lists past days, newest first", () => {
  assert.deepEqual(archiveDays(1), []);
  assert.deepEqual(archiveDays(2), [1]);
  assert.deepEqual(archiveDays(5), [4, 3, 2, 1]);
});
