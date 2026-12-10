// Starting Five, the pure part: no DOM, no clock.

export const SITE_URL = "https://anoopibrampur.github.io/deep-bench/starting/";
export const BOARDS = 5;
export const FIVE = 5;
export const STRIKES = 3;
export const POINTS = [30, 25, 20, 15, 10]; // most famous first
export const MAX_POINTS = 500;

// starting.json: {prompts: [{t, a: [player ids, most famous first]}], days, preseason}
export function puzzleFor(kind, n, data) {
  const list = kind === "pre" ? data.preseason : data.days;
  if (n < 1 || !list.length) return null;
  return list[(n - 1) % list.length].map((i) => ({ text: data.prompts[i].t, ids: data.prompts[i].a }));
}

// Each board keeps the top five it started with, so a nightly data refresh can't change a game.
const newBoard = (b) => ({ q: b.text, top: b.ids.slice(0, FIVE), found: [], misses: [], passed: false });
export const newState = (puzzle) => ({ started: false, boards: puzzle.map(newBoard) });

export const boardOver = (b) => b.passed || b.found.length === FIVE || b.misses.length >= STRIKES;
export const activeBoard = (st) => st.boards.findIndex((b) => !boardOver(b));
export const isDone = (st) => activeBoard(st) === -1;
export const boardPoints = (b) => b.found.reduce((s, id) => s + POINTS[b.top.indexOf(id)], 0);
export const totalPoints = (st) => st.boards.reduce((s, b) => s + boardPoints(b), 0);
export const foundCount = (st) => st.boards.reduce((s, b) => s + b.found.length, 0);

export function sanitizeState(raw, puzzle) {
  const ok = raw && Array.isArray(raw.boards) && raw.boards.length === puzzle.length && raw.boards.every((b, i) =>
    b && b.q === puzzle[i].text && Array.isArray(b.top) && b.top.length === FIVE && Array.isArray(b.found) &&
    b.found.every((id) => b.top.includes(id)) && new Set(b.found).size === b.found.length && Array.isArray(b.misses));
  if (!ok) return newState(puzzle);
  const st = { started: !!raw.started, boards: raw.boards.map((b) => ({
    q: b.q, top: b.top, found: b.found, misses: b.misses.filter((m) => m && Number.isInteger(m.id)), passed: !!b.passed })) };
  // a board nobody has guessed on yet takes tonight's data
  st.boards = st.boards.map((b, i) => (b.found.length || b.misses.length || b.passed ? b : newBoard(puzzle[i])));
  return st;
}

// candidates: every player the typed name could mean.
// -> {state, result: "hit" | "close" (fits, not top five) | "miss" | "repeat", id, rank, points, over}
export function guess(st, puzzle, candidates) {
  const i = activeBoard(st);
  if (i < 0 || !candidates.length) return { state: st, result: "repeat" };
  const b = st.boards[i];
  const ids = puzzle[i].ids;
  const tried = (id) => b.found.includes(id) || b.misses.some((m) => m.id === id);
  const fresh = candidates.filter((id) => !tried(id));
  if (!fresh.length) return { state: st, result: "repeat", id: candidates[0] };
  const put = (nb) => ({ ...st, started: true, boards: st.boards.map((x, k) => (k === i ? nb : x)) });
  const hit = b.top.find((id) => fresh.includes(id));
  if (hit !== undefined) {
    const nb = { ...b, found: [...b.found, hit] };
    const rank = b.top.indexOf(hit) + 1;
    return { state: put(nb), result: "hit", id: hit, rank, points: POINTS[rank - 1], over: boardOver(nb) };
  }
  // Same name as someone already found ("Gary Payton"): don't charge a strike for the other one.
  if (candidates.some(tried)) return { state: st, result: "repeat", id: candidates.find(tried) };
  const fit = ids.find((id) => fresh.includes(id));
  const id = fit ?? fresh[0];
  const rank = fit === undefined ? 0 : Math.max(FIVE + 1, ids.indexOf(fit) + 1);
  const nb = { ...b, misses: [...b.misses, { id, rank }] };
  return { state: put(nb), result: fit === undefined ? "miss" : "close", id, rank, points: 0, over: boardOver(nb) };
}

export function pass(st) {
  const i = activeBoard(st);
  if (i < 0) return st;
  return { ...st, started: true, boards: st.boards.map((b, k) => (k === i ? { ...b, passed: true } : b)) };
}

export function verdict(points) {
  if (points === MAX_POINTS) return "Perfect game";
  if (points >= 400) return "All-Star";
  if (points >= 280) return "Starter";
  if (points >= 150) return "Sixth man";
  return "End of the bench";
}

// Works from the stored state alone (the hub has no puzzle loaded).
export function startingStatus(st) {
  if (!st || !st.started || !Array.isArray(st.boards)) return { pill: "New today", button: "Play" };
  if (isDone(st)) return { pill: `Done · ${totalPoints(st)} pts`, button: "See results" };
  return { pill: `Board ${activeBoard(st) + 1} of ${st.boards.length}`, button: "Resume" };
}

export function shareText({ label, state, url = SITE_URL }) {
  const rows = state.boards.map((b) => b.top.map((id) => (b.found.includes(id) ? "🟩" : "⬛")).join(""));
  return [`${label} · ${totalPoints(state)}/${MAX_POINTS}`, ...rows, url].join("\n");
}

export const BANDS = ["0–149", "150–279", "280–399", "400–499", "500"];
export const bandIndex = (p) => (p >= 500 ? 4 : p >= 400 ? 3 : p >= 280 ? 2 : p >= 150 ? 1 : 0);

// history: {dayNumber: points}, real days only. Streak = days in a row played.
export function summarizeStarting(history, today) {
  const h = history || {};
  const days = Object.keys(h).map(Number).filter((n) => n >= 1 && n <= today && Number.isInteger(h[n])).sort((a, b) => a - b);
  const has = new Set(days);
  const dist = [0, 0, 0, 0, 0];
  let sum = 0, best = 0, maxStreak = 0, run = 0, prev = null;
  for (const n of days) {
    sum += h[n];
    best = Math.max(best, h[n]);
    dist[bandIndex(h[n])]++;
    run = prev === n - 1 ? run + 1 : 1;
    maxStreak = Math.max(maxStreak, run);
    prev = n;
  }
  let streak = 0;
  for (let n = has.has(today) ? today : today - 1; has.has(n); n--) streak++;
  return { played: days.length, avg: days.length ? Math.round(sum / days.length) : 0, best, perfect: dist[4], streak, maxStreak, dist };
}
