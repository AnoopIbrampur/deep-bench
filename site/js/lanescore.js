// Passing Lanes, the pure part: no DOM, no clock.
import { normalize } from "./match.js";

export const SITE_URL = "https://anoopibrampur.github.io/deep-bench/lanes/";
export const COLS = 6;
export const ROWS = 8;
export const SIZE = 48;
export const MIN_LEN = 4;
export const ASSISTS = 3; // to start with
export const NAMES_PER_ASSIST = 3; // other NBA last names that earn one more

// schedule.days[n-1] = {c: clue, g: 48 letters, s: [word, path], w: [[word, full name or "", path], ...]}
export function puzzleFor(kind, n, schedule) {
  const list = kind === "pre" ? schedule.preseason : schedule.days;
  const d = list[(n - 1) % list.length];
  if (!d || n < 1) return null;
  const answers = [
    ...d.w.map(([word, name, path]) => ({ word, name, path, span: false })),
    { word: d.s[0], name: "", path: d.s[1], span: true },
  ];
  return { clue: d.c, grid: d.g, answers, byWord: new Map(answers.map((a) => [a.word, a])) };
}

export function adjacent(a, b) {
  return a !== b && Math.abs(Math.floor(a / COLS) - Math.floor(b / COLS)) <= 1 && Math.abs((a % COLS) - (b % COLS)) <= 1;
}
export const wordOf = (grid, path) => path.map((c) => grid[c]).join("");

// Add a square to the path being drawn: the next square extends it, stepping back undoes one,
// and anything else leaves it alone.
export function extend(path, cell) {
  if (!path.length) return [cell];
  const last = path[path.length - 1];
  if (cell === path[path.length - 2]) return path.slice(0, -1);
  if (cell === last || path.includes(cell) || !adjacent(last, cell)) return path;
  return [...path, cell];
}

// A way to spell `word` on the board (for typing), or null. Prefers an answer's own squares.
export function trace(puzzle, word) {
  const a = puzzle.byWord.get(word);
  if (a) return a.path;
  const go = (path) => {
    if (path.length === word.length) return path;
    for (let c = 0; c < SIZE; c++) {
      if (puzzle.grid[c] !== word[path.length] || path.includes(c)) continue;
      if (path.length && !adjacent(path[path.length - 1], c)) continue;
      const r = go([...path, c]);
      if (r) return r;
    }
    return null;
  };
  return word ? go([]) : null;
}

// Every NBA last name that can earn an assist: "GOBERT", "ONEAL".
export function lastNames(rows) {
  const out = new Set();
  for (const [name] of rows) {
    const parts = normalize(name).split(" ");
    const w = parts.slice(1).join("").replace(/[^a-z]/g, "").toUpperCase();
    if (w.length >= MIN_LEN) out.add(w);
  }
  return out;
}

// ---------------------------------------------------------------- state
// log: "w" a word, "s" the full-court pass, "a" an assist, in the order they happened.
export const newState = () => ({ started: false, found: [], names: [], assists: 0, target: null, level: 0, log: [], done: false, won: false });

export function sanitizeState(raw, puzzle) {
  if (!raw || !Array.isArray(raw.found)) return newState();
  const found = [...new Set(raw.found)].filter((w) => puzzle.byWord.has(w));
  if (found.length !== raw.found.length) return newState(); // a different board
  const won = found.length === puzzle.answers.length;
  return {
    started: !!raw.started, found, names: (raw.names || []).filter((w) => typeof w === "string"),
    assists: Math.max(0, raw.assists | 0), target: puzzle.byWord.has(raw.target) && !found.includes(raw.target) ? raw.target : null,
    level: raw.level === 2 ? 2 : raw.level === 1 ? 1 : 0, log: (raw.log || []).filter((c) => "wsa".includes(c)),
    done: won || !!raw.done, won,
  };
}

export const earned = (st) => ASSISTS + Math.floor(st.names.length / NAMES_PER_ASSIST);
export const assistsLeft = (st) => earned(st) - st.assists;
// names still needed for the next extra assist
export const toNext = (st) => NAMES_PER_ASSIST - (st.names.length % NAMES_PER_ASSIST);

// -> {state, result}: "word" | "span" | "name" (counts toward an assist) | "repeat" | "short" | "none"
export function submit(st, puzzle, word, names) {
  if (st.done) return { state: st, result: "none" };
  if (word.length < MIN_LEN) return { state: st, result: "short" };
  const a = puzzle.byWord.get(word);
  if (a) {
    if (st.found.includes(word)) return { state: st, result: "repeat" };
    const found = [...st.found, word];
    const won = found.length === puzzle.answers.length;
    const hit = st.target === word;
    return {
      state: { ...st, started: true, found, won, done: won, log: [...st.log, a.span ? "s" : "w"], target: hit ? null : st.target, level: hit ? 0 : st.level },
      result: a.span ? "span" : "word", answer: a,
    };
  }
  if (!names.has(word)) return { state: st, result: "none" };
  if (st.names.includes(word)) return { state: st, result: "repeat" };
  const next = { ...st, started: true, names: [...st.names, word] };
  return { state: next, result: "name", gained: earned(next) > earned(st) };
}

// First assist circles an answer's letters (level 1); another on the same answer draws the order (2).
export function useAssist(st, puzzle) {
  if (st.done || assistsLeft(st) <= 0 || (st.target && st.level === 2)) return st;
  if (st.target) return { ...st, assists: st.assists + 1, level: 2, log: [...st.log, "a"] };
  const left = puzzle.answers.filter((a) => !st.found.includes(a.word));
  const pick = left.find((a) => !a.span) || left[0];
  return { ...st, started: true, assists: st.assists + 1, target: pick.word, level: 1, log: [...st.log, "a"] };
}

export const giveUp = (st) => (st.done ? st : { ...st, started: true, done: true, won: false, target: null, level: 0 });

const assistText = (n) => (n === 0 ? "no assists" : `${n} ${n === 1 ? "assist" : "assists"}`);

export function lanesStatus(st, total) {
  if (!st || (!st.started && !st.done)) return { pill: "New today", button: "Play" };
  if (st.won) return { pill: `Cleared · ${assistText(st.assists)}`, button: "See results" };
  if (st.done) return { pill: "Missed", button: "See results" };
  return { pill: total ? `${st.found.length} of ${total} found` : `${st.found.length} found`, button: "Resume" };
}

export function shareText({ label, clue, state, total, url = SITE_URL }) {
  const marks = { w: "🟦", s: "🟧", a: "💡" };
  const squares = state.log.map((c) => marks[c]);
  const missed = total - state.found.length;
  for (let i = 0; i < missed; i++) squares.push("⬛");
  const lines = [];
  for (let i = 0; i < squares.length; i += 6) lines.push(squares.slice(i, i + 6).join(""));
  const head = state.won ? `Cleared, ${assistText(state.assists)}` : `${state.found.length}/${total}`;
  return [`${label} · ${head}`, `“${clue}”`, ...lines, url].join("\n");
}

// history: {dayNumber: assists used, or "X" if given up}, real days only.
export function summarizeLanes(history, today) {
  const h = history || {};
  const days = Object.keys(h).map(Number).filter((n) => n >= 1 && n <= today).sort((a, b) => a - b);
  const won = (n) => Number.isInteger(h[n]);
  const dist = [0, 0, 0, 0, 0]; // 0, 1, 2, 3+ assists, given up
  let wins = 0, clean = 0, maxStreak = 0, run = 0, prev = null;
  for (const n of days) {
    if (won(n)) {
      wins++;
      if (h[n] === 0) clean++;
      dist[Math.min(3, h[n])]++;
      run = prev === n - 1 && won(prev) ? run + 1 : 1;
    } else {
      dist[4]++;
      run = 0;
    }
    maxStreak = Math.max(maxStreak, run);
    prev = n;
  }
  let streak = 0;
  for (let n = n0(h, today); won(n); n--) streak++;
  return { played: days.length, wins, clean, streak, maxStreak, dist };
}
// today not played yet still shows yesterday's run; a miss today ends it
const n0 = (h, today) => (h[today] === undefined ? today - 1 : today);
