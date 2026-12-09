// Forgiving name matching. No autocomplete: we only resolve what the user typed.
//
// Rules:
//  - accents, punctuation, case and suffixes (Jr., Sr., II, III, IV) are ignored
//  - matching is against ALL players, so a common surname can't sneak through
//  - a last name alone counts only if exactly one player in history has it
//  - one typo is forgiven for names of 5+ letters, two for 10+, when the closest
//    full name is unambiguous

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
  return { byFull, byLast, fullNames: [...byFull.keys()] };
}

// Returns {ids, how} where ids are every player the text could mean,
// or {ids: [], how: reason} when it can't be resolved.
export function resolve(index, text) {
  const q = normalize(text);
  if (!q) return { ids: [], how: "empty" };
  if (index.byFull.has(q)) return { ids: index.byFull.get(q), how: "exact" };

  if (!q.includes(" ")) {
    const set = index.byLast.get(q);
    if (set && set.size === 1) return { ids: [...set], how: "last-name" };
    if (set && set.size > 1) return { ids: [], how: "ambiguous" };
  }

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
