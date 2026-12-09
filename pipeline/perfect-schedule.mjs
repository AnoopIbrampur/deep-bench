// Two years of Perfect Season spins -> site/data/perfect-schedule.json.
//   node pipeline/perfect-schedule.mjs
// A day is kept only if some lineup from the five spins goes 82-0 (no timeout needed), only
// just, and taking the best player available every round falls short.
// Deterministic. Run after perfect.py. Published days must not change: past the first release,
// a re-run keeps every day that is already in the file unless --fresh is passed.
import fs from "node:fs";
import { ROW, ROUNDS, blocked, strength, record } from "../site/js/perfectcore.js";

const at = (p) => new URL(`../site/data/${p}`, import.meta.url);
const data = JSON.parse(fs.readFileSync(at("perfect-pool.json")));
const W = data.model.cats.map((c) => c.w);
const value = (r) => r[ROW.z].reduce((s, z, i) => s + z * W[i], 0);
const ranked = Object.fromEntries(Object.entries(data.spins).map(([k, s]) => {
  const rows = s.rows.map((i) => data.rows[i]).sort((a, b) => value(b) - value(a));
  const keep = new Set(rows.slice(0, 8));
  for (const p of "GFC") rows.filter((r) => r[ROW.pos].includes(p)).slice(0, 5).forEach((r) => keep.add(r));
  for (let c = 0; c < 5; c++) [...rows].sort((a, b) => b[ROW.z][c] - a[ROW.z][c]).slice(0, 2).forEach((r) => keep.add(r));
  return [k, [...keep].sort((a, b) => value(b) - value(a))];
}));
const rate = (L) => strength(L, data.model);

function bestLineup(spins) { // beam search, then swap until nothing improves
  let beam = [[]];
  for (const k of spins) {
    const next = [];
    for (const L of beam) for (const r of ranked[k]) if (!blocked(L, r)) next.push([...L, r]);
    beam = next.map((L) => [L, L.reduce((s, r) => s + value(r), 0)]).sort((a, b) => b[1] - a[1]).slice(0, 150).map((x) => x[0]);
  }
  let best = beam.reduce((a, b) => (rate(b) > rate(a) ? b : a));
  for (let improved = true; improved;) {
    improved = false;
    for (let i = 0; i < ROUNDS; i++) for (const r of ranked[spins[i]]) {
      const rest = best.filter((_, j) => j !== i);
      if (blocked(rest, r)) continue;
      const L = best.map((x, j) => (j === i ? r : x));
      if (rate(L) > rate(best) + 1e-9) { best = L; improved = true; }
    }
  }
  return best;
}
function greedy(spins) {
  const L = [];
  for (const k of spins) L.push(ranked[k].find((r) => !blocked(L, r)));
  return L;
}

let a = 0x820;
const rand = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
const keys = Object.keys(data.spins);
const team = (k) => k.split("-")[0], dec = (k) => k.split("-")[1];
function deal() {
  const out = [];
  while (out.length < 2 * ROUNDS) {
    const k = keys[Math.floor(rand() * keys.length)];
    if (!out.some((o) => team(o) === team(k))) out.push(k);
  }
  return out;
}
function make() {
  for (let tries = 0; ; tries++) {
    const d = deal(), s = d.slice(0, ROUNDS), t = d.slice(ROUNDS);
    if (new Set(s.map(dec)).size < 3) continue;
    if (record(greedy(s), data.model) > 79) continue;
    const L = bestLineup(s);
    if (record(L, data.model) === 82 && rate(L) < 84) return { s, t, w: 82, b: L.map((r) => [r[ROW.id], r[ROW.year], r[ROW.team]]), tries };
  }
}

const file = at("perfect-schedule.json");
const old = !process.argv.includes("--fresh") && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : { days: [], preseason: [] };
const DAYS = 730, PRE = 30;
let tries = 0;
const fill = (list, n) => { while (list.length < n) { const d = make(); tries += d.tries + 1; delete d.tries; list.push(d); } return list; };
const out = { days: fill(old.days, DAYS), preseason: fill(old.preseason, PRE) };
fs.writeFileSync(file, JSON.stringify(out) + "\n");
console.log(`perfect season: ${out.days.length} days, ${out.preseason.length} preseason (${tries} deals tried)`);
