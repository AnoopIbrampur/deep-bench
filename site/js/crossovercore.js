// Crossover rules. Pure and DOM-free so Node can test them.
// Player rows are [name, fame, fromYear, toYear, id]; everything below works in ids.
import { normalize } from "./match.js";
import { dateForDay } from "./daily.js";
import { scoreAnswer, band } from "./score.js";
import { SQUARES } from "./share.js";

export const SHOTS = 9;
export const CELLS = 9;
export const MAX_POINTS = 900;
export const SITE_URL = "https://anoopibrampur.github.io/deep-bench/crossover/";
export const R = { name: 0, fame: 1, from: 2, to: 3, id: 4 };

export function puzzleDate(kind, n) {
  return dateForDay(kind === "pre" ? 1 : n);
}

// Colleges the data spells out, by the name everyone uses.
const KNOWN_AS = {
  "California-Los Angeles": "UCLA", "Nevada-Las Vegas": "UNLV", Connecticut: "UConn", "St. John's (NY)": "St. John's",
  "Louisiana State": "LSU", "Southern California": "USC", "North Carolina State": "NC State",
};

// schedule: {criteria: [[text, short], ...], days: [[r1,r2,r3,c1,c2,c3], ...], preseason: [...]}
export function gridFor(kind, n, schedule) {
  let g;
  if (kind === "pre") g = schedule.preseason[n - 1];
  else {
    const len = schedule.days.length;
    g = schedule.days[(((n - 1) % len) + len) % len];
  }
  if (!g) return null;
  const at = (k) => {
    const [text, short] = schedule.criteria[g[k]];
    return [text, KNOWN_AS[short] || short];
  };
  return { rows: [at(0), at(1), at(2)], cols: [at(3), at(4), at(5)] };
}

// promptsByText: Map or plain object of criterion text -> prompt ({a: row indexes into players}).
// Returns 9 arrays of player ids, cell = row * 3 + col. A criterion that can't be found gives no answers.
export function cellAnswers(grid, promptsByText, players) {
  const get = (t) => (promptsByText instanceof Map ? promptsByText.get(t) : promptsByText[t]);
  const idSet = (text) => {
    const p = get(text);
    const out = new Set();
    if (p) for (const i of p.a) if (players[i]) out.add(players[i][R.id]);
    return out;
  };
  const rows = grid.rows.map((r) => idSet(r[0]));
  const cols = grid.cols.map((c) => idSet(c[0]));
  const out = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out.push([...rows[r]].filter((id) => cols[c].has(id)));
  return out;
}

// The shot that filled each cell, by cell index (first shot with points wins).
export function filledShots(state) {
  const by = new Map();
  for (const s of (state && state.shots) || []) if (s.pts > 0 && !by.has(s.cell)) by.set(s.cell, s);
  return by;
}

export const usedIds = (state) => new Set([...filledShots(state).values()].map((s) => s.id));

// Judges a guess without mutating state. candidateIds: every player the typed name could mean.
// reason: "used" (every fitting candidate is already on the grid; no shot spent), "wrong",
// "unresolved" (no candidates at all; no shot spent) or null for a correct answer.
export function judge(state, cell, candidateIds, cellIds, fameOf) {
  const cands = [...new Set(candidateIds || [])];
  if (!cands.length) return { ok: false, id: null, pts: 0, reason: "unresolved" };
  const valid = new Set(cellIds);
  const used = usedIds(state);
  const fits = cands.filter((id) => valid.has(id));
  const free = fits.filter((id) => !used.has(id));
  if (fits.length && !free.length) return { ok: false, id: fits[0], pts: 0, reason: "used" };
  if (!free.length) {
    const unused = cands.filter((id) => !used.has(id));
    return { ok: false, id: (unused.length ? unused : cands)[0], pts: 0, reason: "wrong" };
  }
  const s = scoreAnswer(free, { answers: cellIds }, fameOf);
  return { ok: true, id: s.id, pts: s.points, reason: null, rank: s.rank, of: s.of };
}

export function summarize(state) {
  const shots = (state && state.shots) || [];
  const f = filledShots(state);
  let total = 0;
  for (const s of f.values()) total += s.pts;
  const shotsLeft = Math.max(0, SHOTS - shots.length);
  return {
    filled: f.size,
    total,
    shotsLeft,
    done: !!(state && state.done) || f.size >= CELLS || shotsLeft <= 0,
  };
}

// Reads a stored blob defensively. Never throws; always returns a usable state.
export function sanitizeState(raw) {
  const shots = [];
  const cellsFilled = new Set();
  const idsFilled = new Set();
  for (const s of raw && Array.isArray(raw.shots) ? raw.shots : []) {
    if (shots.length >= SHOTS) break;
    if (!s || !Number.isInteger(s.cell) || s.cell < 0 || s.cell >= CELLS) continue;
    const pts = Number.isFinite(s.pts) && s.pts > 0 ? Math.min(100, Math.round(s.pts)) : 0;
    const id = Number.isInteger(s.id) ? s.id : null;
    if (pts > 0) {
      if (cellsFilled.has(s.cell) || idsFilled.has(id)) continue;
      cellsFilled.add(s.cell);
      idsFilled.add(id);
    }
    shots.push({ cell: s.cell, id, pts });
  }
  const st = { started: !!(raw && raw.started) || shots.length > 0, shots, done: !!(raw && raw.done) };
  st.done = summarize(st).done;
  return st;
}

export function crossoverStatus(state) {
  if (!state || !state.started) return { pill: "New today", button: "Play" };
  const s = summarize(state);
  if (s.done) return { pill: `${s.total} pts`, button: "See results" };
  return { pill: `${s.filled} of ${CELLS} filled`, button: "Resume" };
}

// 3 lines of 3 squares; empty cells are black.
export function gridLines(state) {
  const f = filledShots(state);
  const lines = [];
  for (let r = 0; r < 3; r++) {
    let line = "";
    for (let c = 0; c < 3; c++) {
      const s = f.get(r * 3 + c);
      line += s ? SQUARES[band(s.pts)] : SQUARES.miss;
    }
    lines.push(line);
  }
  return lines;
}

export function shareText({ label, state, url = SITE_URL }) {
  const s = summarize(state);
  const deepest = Math.max(0, ...[...filledShots(state).values()].map((x) => x.pts));
  return [`${label} · ${s.total}/${MAX_POINTS} · ${s.filled}/${CELLS}`, ...gridLines(state), `Deepest cut: ${deepest}`, url].join("\n");
}

// Most famous and least famous valid player for a square, plus how many fit.
export function cellInfo(cellIds, fameOf) {
  if (!cellIds.length) return { count: 0, most: null, deepest: null };
  const sorted = [...cellIds].sort((a, b) => fameOf(b) - fameOf(a) || a - b);
  return { count: sorted.length, most: sorted[0], deepest: sorted[sorted.length - 1] };
}

const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "v"]);
const PARTICLES = new Set(["van", "von", "de", "del", "der", "da", "di", "la", "le", "st"]);

// "Gary Payton II" -> {first: "Gary", last: "Payton II"}; "Nene" -> {first: "", last: "Nene"}.
export function nameParts(name) {
  const w = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (w.length <= 1) return { first: "", last: w[0] || "" };
  let i = w.length - 1;
  while (i > 1 && SUFFIXES.has(w[i].toLowerCase().replace(/\./g, ""))) i--;
  while (i > 1 && PARTICLES.has(w[i - 1].toLowerCase().replace(/\./g, ""))) i--;
  return { first: w.slice(0, i).join(" "), last: w.slice(i).join(" ") };
}

// Autocomplete over [name, fame, from, to, id] rows: full-name prefix, then every query word
// prefixing some name word, then substring. Within a rank, more famous players first.
const normCache = new WeakMap();
function normalizedNames(players) {
  let n = normCache.get(players);
  if (!n || n.length !== players.length) {
    n = players.map((p) => normalize(p[R.name]));
    normCache.set(players, n);
  }
  return n;
}

export function suggest(query, players, excludeIds = [], limit = 6) {
  const q = normalize(String(query || ""));
  if (!q) return [];
  const skip = new Set(excludeIds);
  const qw = q.split(" ");
  const names = normalizedNames(players);
  const out = [];
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (skip.has(p[R.id])) continue;
    const n = names[i];
    let rank = -1;
    if (n.startsWith(q)) rank = 0;
    else {
      const words = n.split(" ");
      if (qw.every((t) => words.some((w) => w.startsWith(t)))) rank = 1;
      else if (n.includes(q)) rank = 2;
    }
    if (rank >= 0) out.push({ p, rank });
  }
  out.sort((a, b) => a.rank - b.rank || b.p[R.fame] - a.p[R.fame] || a.p[R.name].localeCompare(b.p[R.name]));
  return out.slice(0, limit).map((o) => o.p);
}

export const SCORE_BANDS = ["0–199", "200–399", "400–599", "600–900"];
export const bandIndex = (total) => (total >= 600 ? 3 : total >= 400 ? 2 : total >= 200 ? 1 : 0);

// history: {dayNumber: totalPoints}. filledByDay (optional): {dayNumber: squaresFilled}.
export function summarizeCrossover(history, today, filledByDay = {}) {
  const h = history || {};
  const days = Object.keys(h).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  const totals = days.map((d) => Number(h[d]) || 0);
  const played = days.length;
  const dist = [0, 0, 0, 0];
  for (const t of totals) dist[bandIndex(t)]++;
  let maxStreak = 0, run = 0, prev = null;
  for (const d of days) {
    run = prev !== null && d === prev + 1 ? run + 1 : 1;
    maxStreak = Math.max(maxStreak, run);
    prev = d;
  }
  // An unplayed today doesn't break the streak: it still shows yesterday's run.
  const set = new Set(days);
  let streak = 0;
  let d = set.has(today) ? today : today - 1;
  while (set.has(d)) { streak++; d--; }
  const fills = days.map((x) => filledByDay[x]).filter((v) => Number.isFinite(v));
  return {
    played,
    avg: played ? Math.round(totals.reduce((s, t) => s + t, 0) / played) : 0,
    best: played ? Math.max(...totals) : 0,
    avgFilled: fills.length ? Math.round((fills.reduce((s, v) => s + v, 0) / fills.length) * 10) / 10 : 0,
    streak,
    maxStreak,
    dist,
  };
}
