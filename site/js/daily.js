// Deterministic daily puzzle. Everyone on the same LOCAL calendar date gets
// the same 7 prompts. The prompt pool is walked in a seeded shuffle, so no
// prompt repeats until the whole pool has been used.

export const LAUNCH = [2026, 12, 9]; // puzzle #1
export const PER_DAY = 7;

export function localDayNumber(date = new Date()) {
  const start = Date.UTC(LAUNCH[0], LAUNCH[1] - 1, LAUNCH[2]);
  const today = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.floor((today - start) / 86400000) + 1;
}

// Local-midnight Date for puzzle `n` (1-based). Pure: no clock involved.
export function dateForDay(n) {
  return new Date(LAUNCH[0], LAUNCH[1] - 1, LAUNCH[2] + n - 1);
}

// Past real puzzle numbers, newest first: today-1 down to 1. Empty on launch day.
export function archiveDays(today) {
  const out = [];
  for (let n = today - 1; n >= 1; n--) out.push(n);
  return out;
}

export function dateKey(date = new Date()) {
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${m}-${d}`;
}

// mulberry32
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffled(n, seed) {
  const order = Array.from({ length: n }, (_, i) => i);
  const r = rng(seed);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

// Returns pool indices for puzzle `day` (1-based).
export function promptsForDay(day, poolSize, perDay = PER_DAY) {
  const usable = poolSize - (poolSize % perDay); // whole days per cycle
  const daysPerCycle = usable / perDay;
  const d = Math.max(day, 1) - 1;
  const cycle = Math.floor(d / daysPerCycle);
  const slot = d % daysPerCycle;
  const order = shuffled(poolSize, 0x0dee9 + cycle * 7919);
  return order.slice(slot * perDay, slot * perDay + perDay);
}
