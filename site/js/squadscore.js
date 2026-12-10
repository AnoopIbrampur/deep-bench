// Squads rules. Pure and DOM-free so Node can test them.
// A board is 16 player ids in 4 hidden groups of 4. Everything here works in ids.
import { shuffled } from "./daily.js";
import { SQUARES } from "./share.js";

export const MISTAKES = 4;
export const GROUPS = 4;
export const HINTS = 3; // per board; a hint never costs a mistake
export const SITE_URL = "https://anoopibrampur.github.io/deep-bench/squads/";

// Level 1 (most familiar link) to level 4 (trickiest), in the same tone order as the other games' squares.
export const LEVEL_SQUARES = [SQUARES.deep, SQUARES.bench, SQUARES.rotation, SQUARES.star];

export const seedFor = (kind, n) => (kind === "pre" ? 0x9e5 : 0x5a0d5) + n;

// schedule: {criteria: [[text, label], ...], days: [day, ...], preseason: [day, ...]}
// day = 4 groups, group = [criterionIndex, level, id, id, id, id].
// Groups come back in level order; order is the seeded starting arrangement of the 16 ids.
export function boardFor(kind, n, schedule) {
  let day;
  if (kind === "pre") day = schedule.preseason[n - 1];
  else {
    const len = schedule.days.length;
    day = schedule.days[(((n - 1) % len) + len) % len];
  }
  if (!day) return null;
  const groups = day
    .map((g) => {
      const c = schedule.criteria[g[0]] || ["", ""];
      return { ci: g[0], text: c[0], label: c[1], level: g[1], ids: g.slice(2) };
    })
    .sort((a, b) => a.level - b.level);
  const flat = day.flatMap((g) => g.slice(2)); // schedule order, so the shuffle is stable
  const order = shuffled(flat.length, seedFor(kind, n)).map((i) => flat[i]);
  return { groups, order };
}

export const allIds = (board) => board.groups.flatMap((g) => g.ids);
const keyOf = (ids) => [...ids].sort((a, b) => a - b).join(",");

// Judges a set of 4 ids against the board. oneAway: exactly 3 of the 4 belong to one group (and it isn't a match).
export function check(board, ids4) {
  const set = new Set(ids4);
  let best = 0;
  for (const g of board.groups) {
    const hit = g.ids.filter((id) => set.has(id)).length;
    if (hit === GROUPS && set.size === GROUPS) return { ok: true, group: g, oneAway: false };
    best = Math.max(best, hit);
  }
  return { ok: false, group: null, oneAway: best === GROUPS - 1 };
}

export function newState(board) {
  return { started: true, order: [...board.order], found: [], guesses: [], hints: [], done: false, won: false };
}

// Pure: returns a new state and what happened. result: "found" | "wrong" | "repeat".
// A repeat (a set already tried, or any guess once the game is over) changes nothing and costs nothing.
export function apply(state, board, ids4) {
  const base = state || newState(board);
  const cur = {
    ...base,
    started: true,
    order: [...(base.order || board.order)],
    found: [...(base.found || [])],
    guesses: (base.guesses || []).map((g) => [...g]),
    hints: [...(base.hints || [])],
  };
  const sorted = [...ids4].sort((a, b) => a - b);
  if (cur.done || sorted.length !== GROUPS || new Set(sorted).size !== GROUPS) {
    return { state: cur, result: "repeat", group: null, oneAway: false };
  }
  const key = sorted.join(",");
  if (cur.guesses.some((g) => keyOf(g) === key)) return { state: cur, result: "repeat", group: null, oneAway: false };
  const r = check(board, sorted);
  cur.guesses.push(sorted);
  if (r.ok && !cur.found.includes(r.group.ci)) cur.found.push(r.group.ci);
  const s = summarize(cur);
  cur.done = s.done;
  cur.won = s.won;
  return { state: cur, result: r.ok ? "found" : "wrong", group: r.group, oneAway: r.oneAway };
}

// Every submitted set is either a found group or a mistake, so mistakes need no board.
export function summarize(state) {
  const found = state && Array.isArray(state.found) ? state.found.length : 0;
  const guesses = state && Array.isArray(state.guesses) ? state.guesses.length : 0;
  const mistakes = Math.max(0, guesses - found);
  const won = found >= GROUPS;
  return { found, mistakes, left: Math.max(0, MISTAKES - mistakes), done: won || mistakes >= MISTAKES, won };
}

// Hints: the easiest (lowest level) group not found yet that has had fewer than 2 hints.
// First hint on a group shows its link, the second lights up two of its players.
// Hints never cost a mistake and never end the game; none once the game is done.
const hintCount = (state, ci) => ((state && state.hints) || []).filter((h) => h === ci).length;

export function hintsLeft(state) {
  const used = state && Array.isArray(state.hints) ? state.hints.length : 0;
  return Math.max(0, HINTS - used);
}

export function nextHint(state, board) {
  if (!state || summarize(state).done || hintsLeft(state) === 0) return null;
  const found = new Set(state.found || []);
  const g = board.groups.find((x) => !found.has(x.ci) && hintCount(state, x.ci) < 2);
  if (!g) return null;
  return { ci: g.ci, kind: hintCount(state, g.ci) === 0 ? "link" : "players" };
}

// Pure: returns a new state (unchanged copy when no hint is possible).
export function useHint(state, board) {
  const base = state || newState(board);
  const cur = { ...base, started: true, hints: [...(base.hints || [])] };
  const h = nextHint(cur, board);
  if (h) cur.hints.push(h.ci);
  return cur;
}

// Hinted groups that are still unfound, in level order: [{ci, label, ids: [] | [two ids]}].
export function hintView(state, board) {
  if (!state || summarize(state).done) return [];
  const found = new Set(state.found || []);
  return board.groups
    .filter((g) => !found.has(g.ci) && hintCount(state, g.ci) > 0)
    .map((g) => ({ ci: g.ci, label: g.label, ids: hintCount(state, g.ci) >= 2 ? g.ids.slice(0, 2) : [] }));
}

// "4/4 · 1 mistake", plus " · 2 hints" when any were used
export function scoreText(state) {
  const s = summarize(state);
  const h = state && Array.isArray(state.hints) ? state.hints.length : 0;
  return `${s.found}/${GROUPS} · ${s.mistakes} ${s.mistakes === 1 ? "mistake" : "mistakes"}${h > 0 ? ` · ${h} ${h === 1 ? "hint" : "hints"}` : ""}`;
}

// Reads a stored blob defensively by replaying its guesses; never throws.
export function sanitizeState(raw, board) {
  const ids = new Set(allIds(board));
  const order = raw && Array.isArray(raw.order) ? raw.order : [];
  const goodOrder = order.length === ids.size && new Set(order).size === ids.size && order.every((id) => ids.has(id));
  const cis = new Set(board.groups.map((g) => g.ci));
  const hints = [];
  for (const h of raw && Array.isArray(raw.hints) ? raw.hints : []) {
    if (hints.length >= HINTS || !cis.has(h) || hints.filter((x) => x === h).length >= 2) continue;
    hints.push(h);
  }
  let st = { started: false, order: goodOrder ? [...order] : [...board.order], found: [], guesses: [], hints, done: false, won: false };
  const tries = raw && Array.isArray(raw.guesses) ? raw.guesses : [];
  for (const g of tries) {
    if (!Array.isArray(g) || g.length !== GROUPS || !g.every((id) => ids.has(id))) continue;
    st = apply(st, board, g).state;
  }
  st.started = !!(raw && raw.started) || st.guesses.length > 0;
  return st;
}

export function squadsStatus(state) {
  if (!state || !state.started) return { pill: "New today", button: "Play" };
  const s = summarize(state);
  if (!s.done) return { pill: `${s.found} of ${GROUPS} found`, button: "Resume" };
  if (s.won) return { pill: `Solved · ${s.mistakes} ${s.mistakes === 1 ? "mistake" : "mistakes"}`, button: "See results" };
  return { pill: "Missed", button: "See results" };
}

// Reorders only the ids that are not locked (already solved), keeping locked ids where they are.
// Guarantees a different arrangement whenever 2+ distinct ids are free.
export function reshuffle(order, locked = new Set(), rand = Math.random) {
  const free = order.filter((id) => !locked.has(id));
  if (free.length < 2) return [...order];
  let next = free;
  for (let tries = 0; tries < 8; tries++) {
    next = [...free];
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    if (next.some((id, i) => id !== free[i])) break;
  }
  if (next.every((id, i) => id === free[i])) next = [...free.slice(1), free[0]]; // a stuck rand still moves
  let k = 0;
  return order.map((id) => (locked.has(id) ? id : next[k++]));
}

// A shorter version of a criterion label for the jumbotron, which has room for about 36 characters.
export function stageLabel(label) {
  return String(label || "")
    .replace(/\s*\([^)]*\)/g, "")
    .replace(/^Played for the /, "")
    .replace(/^Won a title with the /, "Title: ")
    .replace(/^Went to college at /, "")
    .replace(/^Was drafted /, "Drafted ")
    .trim();
}

// One line per guess; each square is the level of the group that player belongs to (sorted by level).
export function shareText({ label, state, board, url = SITE_URL }) {
  const level = new Map();
  for (const g of board.groups) for (const id of g.ids) level.set(id, g.level);
  const rows = ((state && state.guesses) || []).map((ids) =>
    ids
      .map((id) => level.get(id) || 1)
      .sort((a, b) => a - b)
      .map((l) => LEVEL_SQUARES[l - 1] || LEVEL_SQUARES[0])
      .join(""),
  );
  return [`${label} · ${scoreText(state)}`, ...rows, url].filter(Boolean).join("\n");
}

// history: {dayNumber: mistakesUsed (0-3) for a solved board, or "X" for a miss}. Real days only.
// hinted: {dayNumber: hintsUsed}. A day with hints is never a perfect board (history values stay as they were).
export function summarizeSquads(history, today, hinted = {}) {
  const h = history || {};
  const hd = hinted || {};
  const days = Object.keys(h).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  const dist = { 0: 0, 1: 0, 2: 0, 3: 0, X: 0 };
  const solved = new Set();
  for (const d of days) {
    const v = h[d];
    if (Number.isInteger(v) && v >= 0 && v < MISTAKES) { dist[v]++; solved.add(d); } else dist.X++;
  }
  let maxStreak = 0, run = 0, prev = null;
  for (const d of days) {
    if (!solved.has(d)) { run = 0; prev = null; continue; }
    run = prev !== null && d === prev + 1 ? run + 1 : 1;
    maxStreak = Math.max(maxStreak, run);
    prev = d;
  }
  // A loss today ends the streak; an unplayed today still shows yesterday's run.
  const lostToday = Object.prototype.hasOwnProperty.call(h, today) && !solved.has(today);
  let streak = 0;
  let d = solved.has(today) ? today : today - 1;
  while (!lostToday && solved.has(d)) { streak++; d--; }
  const played = days.length, wins = solved.size;
  return { played, wins, winPct: played ? Math.round((wins / played) * 100) : 0, streak, maxStreak, perfect: days.filter((d) => h[d] === 0 && !(hd[d] > 0)).length, dist };
}
