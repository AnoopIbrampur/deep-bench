// Scouting Report rules. Pure and DOM-free so Node can test them.
import { normalize } from "./match.js";
import { dateForDay } from "./daily.js";

export const MAX_GUESSES = 8;
export const SITE_URL = "https://anoopibrampur.github.io/deep-bench/scout/";
export const DIV_SHORT = { Atlantic: "Atl", Central: "Cen", Southeast: "SE", Northwest: "NW", Pacific: "Pac", Southwest: "SW" };
export const LABELS = { team: "Team", conf: "Conf", div: "Div", pos: "Pos", ht: "Ht", age: "Age", num: "#" };
export const KEYS = ["team", "conf", "div", "pos", "ht", "age", "num"];

// Player rows: [id, name, team, position, heightInches|null, "YYYY-MM-DD"|null, number]
export const P = { id: 0, name: 1, team: 2, pos: 3, ht: 4, born: 5, num: 6 };

// Whole years on `date` (a Date, read in local time). Null for a missing or malformed birth date.
export function ageOn(birthISO, date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthISO || "");
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  let age = date.getFullYear() - y;
  const before = date.getMonth() + 1 < mo || (date.getMonth() + 1 === mo && date.getDate() < d);
  if (before) age--;
  return age;
}

export function answerFor(kind, n, schedule) {
  if (kind === "pre") return schedule.preseason[n - 1];
  const len = schedule.days.length;
  return schedule.days[(((n - 1) % len) + len) % len];
}

export function puzzleDate(kind, n) {
  return dateForDay(kind === "pre" ? 1 : n);
}

const letters = (pos) => new Set(String(pos || "").split("-").filter(Boolean));

export function heightText(inches) {
  return inches == null ? "—" : `${Math.floor(inches / 12)}-${inches % 12}`;
}

// A numeric attribute (height, age): hit / near within 2 / miss, with the direction of the mystery value.
function numeric(key, g, a, fmt) {
  if (g == null || a == null) return { key, label: LABELS[key], value: g == null ? "—" : fmt(g), full: g == null ? "Unknown" : fmt(g), state: "miss", dir: null };
  const diff = a - g;
  const state = diff === 0 ? "hit" : Math.abs(diff) <= 2 ? "near" : "miss";
  return { key, label: LABELS[key], value: fmt(g), full: fmt(g), state, dir: diff === 0 ? null : diff > 0 ? "up" : "down" };
}

export function compare(guess, answer, teams, date) {
  const gt = teams[guess[P.team]] || [guess[P.team], "", ""];
  const at = teams[answer[P.team]] || [answer[P.team], "", ""];
  const cells = [];
  cells.push({ key: "team", label: LABELS.team, value: guess[P.team], full: gt[0], state: guess[P.team] === answer[P.team] ? "hit" : "miss", dir: null });
  cells.push({ key: "conf", label: LABELS.conf, value: gt[1], full: gt[1] + "ern Conference", state: gt[1] === at[1] ? "hit" : "miss", dir: null });
  cells.push({ key: "div", label: LABELS.div, value: DIV_SHORT[gt[2]] || gt[2], full: gt[2], state: gt[2] === at[2] ? "hit" : "miss", dir: null });
  const gp = guess[P.pos], ap = answer[P.pos];
  let ps = "miss";
  if (gp === ap) ps = "hit";
  else { const b = letters(ap); if ([...letters(gp)].some((l) => b.has(l))) ps = "near"; }
  cells.push({ key: "pos", label: LABELS.pos, value: gp, full: gp, state: ps, dir: null });
  cells.push(numeric("ht", guess[P.ht], answer[P.ht], heightText));
  cells.push(numeric("age", ageOn(guess[P.born], date), ageOn(answer[P.born], date), String));
  const gn = guess[P.num], an = answer[P.num];
  const num = { key: "num", label: LABELS.num, value: gn === "" || gn == null ? "—" : gn, full: gn === "" || gn == null ? "No number" : "#" + gn, state: "miss", dir: null };
  if (gn !== "" && gn != null && an !== "" && an != null) {
    if (gn === an) num.state = "hit";
    else if (/^\d+$/.test(gn) && /^\d+$/.test(an)) {
      const diff = Number(an) - Number(gn);
      num.state = Math.abs(diff) <= 2 ? "near" : "miss";
      num.dir = diff === 0 ? null : diff > 0 ? "up" : "down";
    }
  }
  cells.push(num);
  return cells;
}

export function verdictCounts(cells) {
  let hits = 0, near = 0;
  for (const c of cells) { if (c.state === "hit") hits++; else if (c.state === "near") near++; }
  return { hits, near };
}

export function formatClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}

// Autocomplete: full-name prefix, then every query word prefixing some name word, then substring.
export function suggest(query, players, excludeIds = [], limit = 6) {
  const q = normalize(String(query || ""));
  if (!q) return [];
  const skip = new Set(excludeIds);
  const qw = q.split(" ");
  const out = [];
  for (const p of players) {
    if (skip.has(p[P.id])) continue;
    const n = normalize(p[P.name]);
    let rank = -1;
    if (n.startsWith(q)) rank = 0;
    else {
      const words = n.split(" ");
      if (qw.every((t) => words.some((w) => w.startsWith(t)))) rank = 1;
      else if (n.includes(q)) rank = 2;
    }
    if (rank >= 0) out.push({ p, rank });
  }
  out.sort((a, b) => a.rank - b.rank || a.p[P.name].localeCompare(b.p[P.name]));
  return out.slice(0, limit).map((o) => o.p);
}

// history: {dayNumber: guessesUsed (1-8) or 0 for a miss}
export function summarizeScout(history, today) {
  const days = Object.keys(history || {}).map(Number).sort((a, b) => a - b);
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, X: 0 };
  const solved = new Set();
  for (const d of days) {
    const g = history[d];
    if (g >= 1 && g <= MAX_GUESSES) { dist[g]++; solved.add(d); } else dist.X++;
  }
  let maxStreak = 0, run = 0, prev = null;
  for (const d of days) {
    if (!solved.has(d)) { run = 0; prev = null; continue; }
    run = prev !== null && d === prev + 1 ? run + 1 : 1;
    maxStreak = Math.max(maxStreak, run);
    prev = d;
  }
  // A miss today ends the streak; an unplayed today still shows yesterday's run.
  let streak = 0;
  const missedToday = Object.prototype.hasOwnProperty.call(history || {}, today) && !solved.has(today);
  let d = solved.has(today) ? today : today - 1;
  while (!missedToday && solved.has(d)) { streak++; d--; }
  const played = days.length, wins = solved.size;
  return { played, wins, winPct: played ? Math.round((wins / played) * 100) : 0, streak, maxStreak, dist };
}

export function scoutStatus(state) {
  if (!state || !state.started) return { pill: "New today", button: "Play" };
  const n = Array.isArray(state.guesses) ? state.guesses.length : 0;
  if (state.done) return state.solved ? { pill: `Solved in ${n}`, button: "See results" } : { pill: "Missed", button: "See results" };
  return { pill: `Guess ${n + 1} of ${MAX_GUESSES}`, button: "Resume" };
}

const SQUARE = { hit: "🟩", near: "🟨", miss: "⬛" };

export function shareText({ label, guesses, solved, seconds, url = SITE_URL }) {
  const head = `${label} · ${solved ? guesses.length : "X"}/${MAX_GUESSES} · ${formatClock(seconds)}`;
  return [head, ...guesses.map((cells) => cells.map((c) => SQUARE[c.state]).join("")), url].join("\n");
}
