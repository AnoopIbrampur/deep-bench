// Perfect Season, the pure part: no DOM, no clock. Shared by the page, the tests and
// pipeline/perfect-schedule.mjs, so there is exactly one copy of the scoring.

export const SITE_URL = "https://anoopibrampur.github.io/deep-bench/perfect/";
export const GAMES = 82;
export const ROUNDS = 5;
export const SLOTS = ["G", "G", "F", "F", "C"];
export const ROW = { id: 0, name: 1, pos: 2, team: 3, year: 4, gp: 5, pts: 6, reb: 7, ast: 8, stl: 9, blk: 10, z: 11 };

// A lineup's category score is in standard deviations from an average real team's top five.
const SCALE = 15; // wins per unit of model strength
const DIMINISH = 4; // past this, more of the same counts half
const NEED = 1; // below this, a category is a hole and costs extra
const HOLE = 0.15;

// ---------------------------------------------------------------- lineups
// Which of the five spots each player takes, or null if they can't all play together.
export function assign(positions) {
  const out = [];
  const go = (i, used) => {
    if (i === positions.length) return true;
    for (let s = 0; s < SLOTS.length; s++) {
      if (used & (1 << s) || !positions[i].includes(SLOTS[s])) continue;
      out[i] = s;
      if (go(i + 1, used | (1 << s))) return true;
    }
    return false;
  };
  return positions.length <= SLOTS.length && go(0, 0) ? out.slice(0, positions.length) : null;
}

// null when the player can be drafted, else why not.
export function blocked(lineup, row) {
  if (lineup.some((r) => r[ROW.id] === row[ROW.id])) return "drafted";
  return assign([...lineup, row].map((r) => r[ROW.pos])) ? null : "position";
}

// ---------------------------------------------------------------- the simulator
export function categories(lineup, model) {
  return model.cats.map((c, i) => {
    const z = lineup.reduce((s, r) => s + r[ROW.z][i], 0);
    return { key: c.key, label: c.label, z, hole: z < NEED };
  });
}

// Raw wins, uncapped. The category weights come from real teams' records; the scale is set so
// an average real five is 41-41 and 82 takes about as good a five as a day's spins allow.
export function strength(lineup, model) {
  let x = model.b0;
  categories(lineup, model).forEach(({ z }, i) => {
    x += model.cats[i].w * (z <= DIMINISH ? z : DIMINISH + (z - DIMINISH) / 2);
    if (z < NEED) x -= HOLE * (NEED - z);
  });
  return GAMES / 2 + SCALE * x;
}

// The same five players always finish with the same record.
export const record = (lineup, model) => Math.max(0, Math.min(GAMES, Math.round(strength(lineup, model))));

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

// 82 results in order: {win, opp, us, them}. Seeded by the lineup, so a replay is identical.
export function season(lineup, wins, opponents) {
  const ids = lineup.map((r) => r[ROW.id]).sort((a, b) => a - b);
  let seed = 0x82 + wins;
  for (const id of ids) seed = (Math.imul(seed, 31) + id) >>> 0;
  const r = rng(seed);
  const games = Array.from({ length: GAMES }, (_, i) => i < wins);
  for (let i = GAMES - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [games[i], games[j]] = [games[j], games[i]];
  }
  let prev = -1;
  return games.map((win) => {
    let o = Math.floor(r() * opponents.length);
    if (o === prev) o = (o + 1) % opponents.length;
    prev = o;
    const low = 92 + Math.floor(r() * 24);
    const edge = win ? 1 + Math.floor(r() * (4 + wins / 4)) : 1 + Math.floor(r() * (4 + (GAMES - wins) / 4));
    return { win, opp: opponents[o], us: win ? low + edge : low, them: win ? low : low + edge };
  });
}

export function longestStreak(games) {
  let best = 0, run = 0;
  for (const g of games) { run = g.win ? run + 1 : 0; best = Math.max(best, run); }
  return best;
}

// ---------------------------------------------------------------- puzzles
// schedule.days[n-1] = {s: [5 spin keys], t: [5 timeout spin keys], w: best wins, b: [[id, year, team]...]}
export function puzzleFor(kind, n, schedule) {
  const d = (kind === "pre" ? schedule.preseason : schedule.days)[n - 1];
  return d ? { spins: d.s, timeouts: d.t, bestWins: d.w, best: d.b } : null;
}

export const spinKey = (puzzle, state, round) => (state.timeout === round ? puzzle.timeouts : puzzle.spins)[round];

export function pool(data, key) {
  return data.spins[key].rows.map((i) => data.rows[i]);
}

export function findRow(data, [id, year, team]) {
  return data.rows.find((r) => r[ROW.id] === id && r[ROW.year] === year && r[ROW.team] === team) || null;
}

// ---------------------------------------------------------------- state
export const newState = () => ({ started: false, picks: [], timeout: null, done: false, wins: null });

// Picks are stored as whole rows, so a finished season never changes under you.
export function sanitizeState(raw) {
  const ok = raw && Array.isArray(raw.picks) && raw.picks.length <= ROUNDS &&
    raw.picks.every((r) => Array.isArray(r) && r.length === 12 && Array.isArray(r[ROW.z]) && r[ROW.z].length === 5) &&
    assign(raw.picks.map((r) => String(r[ROW.pos])));
  if (!ok) return newState();
  const done = raw.picks.length === ROUNDS && Number.isInteger(raw.wins);
  return {
    started: !!raw.started, picks: raw.picks, done, wins: done ? raw.wins : null,
    timeout: Number.isInteger(raw.timeout) && raw.timeout >= 0 && raw.timeout < ROUNDS ? raw.timeout : null,
  };
}

export function draft(state, row, model) {
  if (state.done || blocked(state.picks, row)) return state;
  const picks = [...state.picks, row];
  const done = picks.length === ROUNDS;
  return { ...state, started: true, picks, done, wins: done ? record(picks, model) : null };
}

export function callTimeout(state) {
  if (state.done || state.timeout !== null) return state;
  return { ...state, started: true, timeout: state.picks.length };
}

export const recordText = (wins) => `${wins}-${GAMES - wins}`;

export function verdict(wins) {
  if (wins === GAMES) return "Perfect season";
  if (wins >= 73) return "All-time great";
  if (wins >= 60) return "Contender";
  if (wins >= 42) return "Playoff team";
  return "Lottery bound";
}

export function perfectStatus(state) {
  if (!state) return { pill: "New today", button: "Play" };
  if (state.done) return { pill: `Done · ${recordText(state.wins)}`, button: "See results" };
  if (!state.started) return { pill: "New today", button: "Play" };
  return { pill: `${state.picks.length} of ${ROUNDS} drafted`, button: "Resume" };
}

const square = (z) => (z >= DIMINISH ? "🟦" : z >= 2.5 ? "🟩" : z >= NEED ? "🟨" : "🟧");

export function shareText({ label, state, model, bestWins, url = SITE_URL }) {
  const squares = categories(state.picks, model).map((c) => square(c.z)).join("");
  return [`${label} · ${recordText(state.wins)}`, `${squares} ${verdict(state.wins)}`,
    `Best possible: ${recordText(Math.max(bestWins, state.wins))}`, url].join("\n");
}

export const BANDS = ["0–41", "42–59", "60–72", "73–81", "82"];
export const bandIndex = (w) => (w === GAMES ? 4 : w >= 73 ? 3 : w >= 60 ? 2 : w >= 42 ? 1 : 0);

// history: {dayNumber: wins}, real days only. Streak = days in a row played.
export function summarizePerfect(history, today) {
  const days = Object.keys(history || {}).map(Number).filter((n) => n >= 1 && n <= today && Number.isInteger(history[n])).sort((a, b) => a - b);
  const has = new Set(days);
  const dist = [0, 0, 0, 0, 0];
  let sum = 0, best = 0, maxStreak = 0, run = 0, prev = null;
  for (const n of days) {
    const w = history[n];
    sum += w;
    best = Math.max(best, w);
    dist[bandIndex(w)]++;
    run = prev === n - 1 ? run + 1 : 1;
    maxStreak = Math.max(maxStreak, run);
    prev = n;
  }
  let streak = 0;
  for (let n = has.has(today) ? today : today - 1; has.has(n); n--) streak++;
  return { played: days.length, avg: days.length ? Math.round(sum / days.length) : 0, best, perfect: dist[4], streak, maxStreak, dist };
}
