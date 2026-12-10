// Forgiving name matching. resolve() still resolves what was typed; suggestNames() lists
// names alphabetically within each match tier, so a suggestion never hints at fame or fit.
//
// Rules:
//  - accents, punctuation, case and suffixes (Jr., Sr., II, III, IV) are ignored
//  - matching is against ALL players, so a common surname can't sneak through
//  - a last name alone counts only if exactly one player in history has it
//  - one typo is forgiven for names of 5+ letters, two for 10+, when the closest
//    full name is unambiguous
//  - well-known nicknames ("Penny Hardaway") and short first names ("Cam", "Steph")
//    count when exactly one player fits

import { ALIASES, FIRST_NAMES } from "./aliases.js";

const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "v"]);

export function normalize(name) {
  const words = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[.'’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((w) => w && !SUFFIXES.has(w));
  return words.join(" ");
}

function lastName(norm) {
  const parts = norm.split(" ");
  return parts[parts.length - 1];
}

// Optimal string alignment distance (Levenshtein + adjacent transposition).
export function editDistance(a, b, cap = 3) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, d[i - 2][j - 2] + 1);
      }
      d[i][j] = v;
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > cap) return cap + 1;
  }
  return d[a.length][b.length];
}

function allowedTypos(len) {
  if (len >= 10) return 2;
  if (len >= 5) return 1;
  return 0;
}

// players: array of {id, name}
export function buildIndex(players) {
  const byFull = new Map();
  const byLast = new Map();
  for (const p of players) {
    const n = normalize(p.name);
    if (!n) continue;
    if (!byFull.has(n)) byFull.set(n, []);
    byFull.get(n).push(p.id);
    const l = lastName(n);
    if (!byLast.has(l)) byLast.set(l, new Set());
    byLast.get(l).add(p.id);
  }
  const aliases = new Map();
  for (const [from, to] of Object.entries(ALIASES)) aliases.set(normalize(from), [].concat(to).map(normalize));
  return { byFull, byLast, aliases, fullNames: [...byFull.keys()] };
}

// "cam johnson" -> "cameron johnson": same last name, first names that are short for each other.
function sameFirst(a, b) {
  if (a === b) return true;
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  return (s.length >= 3 && l.startsWith(s)) || FIRST_NAMES.some((g) => g.includes(a) && g.includes(b));
}
function shortNames(index, q) {
  const [first, ...rest] = q.split(" ");
  if (!rest.length) return [];
  const tail = rest.join(" ");
  return index.fullNames.filter((n) => {
    const i = n.indexOf(" ");
    return i > 0 && n.slice(i + 1) === tail && sameFirst(first, n.slice(0, i));
  });
}

// Returns {ids, how} where ids are every player the text could mean,
// or {ids: [], how: reason} when it can't be resolved.
export function resolve(index, text) {
  const q = normalize(text);
  if (!q) return { ids: [], how: "empty" };
  if (index.byFull.has(q)) return { ids: index.byFull.get(q), how: "exact" };

  const alias = index.aliases.get(q);
  const named = alias ? alias.flatMap((n) => index.byFull.get(n) || []) : [];
  if (named.length) return { ids: named, how: "alias" };

  if (!q.includes(" ")) {
    const set = index.byLast.get(q);
    if (set && set.size === 1) return { ids: [...set], how: "last-name" };
    if (set && set.size > 1) return { ids: [], how: "ambiguous" };
  }

  const short = shortNames(index, q);
  if (short.length === 1) return { ids: index.byFull.get(short[0]), how: "short-name" };
  if (short.length > 1) return { ids: [], how: "ambiguous" };

  const cap = allowedTypos(q.replace(/ /g, "").length);
  if (cap === 0) return { ids: [], how: "unknown" };
  let best = cap + 1;
  let hits = [];
  for (const name of index.fullNames) {
    const dist = editDistance(q, name, cap);
    if (dist < best) {
      best = dist;
      hits = [name];
    } else if (dist === best && dist <= cap) {
      hits.push(name);
    }
  }
  if (best <= cap && hits.length === 1) {
    return { ids: index.byFull.get(hits[0]), how: "typo" };
  }
  if (best <= cap && hits.length > 1) return { ids: [], how: "ambiguous" };
  return { ids: [], how: "unknown" };
}

// Autocomplete for a name box. names: array of unique display names. Pure.
// Full-name prefix first, then every query word prefixing some name word, then substring.
// Ties are ALPHABETICAL, never by fame (fame order would leak who scores more).
const normCache = new WeakMap();
export function suggestNames(query, names, limit = 6) {
  const q = normalize(String(query || ""));
  if (q.replace(/ /g, "").length < 2) return [];
  let norms = normCache.get(names);
  if (!norms) {
    norms = names.map(normalize);
    normCache.set(names, norms);
  }
  const qw = q.split(" ");
  const out = [];
  names.forEach((name, i) => {
    const n = norms[i];
    let rank = -1;
    if (n.startsWith(q)) rank = 0;
    else {
      const words = n.split(" ");
      if (qw.every((t) => words.some((w) => w.startsWith(t)))) rank = 1;
      else if (n.includes(q)) rank = 2;
    }
    if (rank >= 0) out.push({ name, rank });
  });
  out.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  return out.slice(0, limit).map((o) => o.name);
}
