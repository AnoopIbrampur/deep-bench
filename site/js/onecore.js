// One of One, the pure part: no DOM, no clock.
//
// A day is five players. For each you build a category out of one or two facts he fits; the fewer
// players in NBA history who fit it, the more it is worth. A fact is a prompt from prompts.json
// (every prompt except SKIP and SKIP_TEXT below); `set` holds the players.json indexes who fit.

export const SITE_URL = "https://anoopibrampur.github.io/deep-bench/one/";
export const PLAYERS = 5;
export const MAX_POINTS = 500;
export const PENALTY = 20;
export const MAX_WRONG = 3;

// Names and career years are printed on screen, so facts about them would be free.
const SKIP = new Set(["name", "two-teams", "era"]);
const SKIP_TEXT = new Set(["Played in the NBA in three different decades"]);

// "Played for the Atlanta Hawks (incl. St. Louis, Milwaukee & Tri-Cities Hawks) (40+ games)" ->
// "Played for the Atlanta Hawks (40+ games)": only the "(incl. …)" notes go.
export const factLabel = (t) => String(t).replace(/\s*\(incl\.[^)]*\)/g, "").replace(/\s+/g, " ").trim();

export function usableFacts(prompts) {
  const out = [];
  prompts.forEach((p, i) => {
    if (SKIP.has(p.c) || SKIP_TEXT.has(p.t)) return;
    out.push({ i, t: p.t, label: factLabel(p.t), c: p.c, set: new Set(p.a) });
  });
  return out;
}

// 1 player -> 100, 2 -> 90, 5 -> 77, 25 -> 53, 100 -> 33, never under 5.
export const basePoints = (n) => Math.max(5, Math.round(100 * (1 - Math.log(Math.max(1, n)) / Math.log(1000))));

// one.json: {days: [[5 player ids]], preseason: [[5 player ids]]}
export function puzzleFor(kind, n, data) {
  const list = kind === "pre" ? data.preseason : data.days;
  if (n < 1 || !list || !list.length) return null;
  return list[(n - 1) % list.length].slice();
}

// ---------------------------------------------------------------- state
// A player: {id, facts: [{t, n}], wrong: [t], done}. `n` is stored when the fact is locked, so a
// nightly data refresh can never move a score that is already earned.
const newPlayer = (id) => ({ id, facts: [], wrong: [], done: false });
export const newState = (ids) => ({ started: false, players: ids.map(newPlayer) });

export const activePlayer = (st) => st.players.findIndex((p) => !p.done);
export const isDone = (st) => activePlayer(st) === -1;

export const basePointsOf = (p) => (p.facts.length ? basePoints(p.facts[p.facts.length - 1].n) : 0);
export function playerScore(p) {
  if (!p.facts.length || p.wrong.length >= MAX_WRONG) return 0;
  return Math.max(0, basePointsOf(p) - PENALTY * p.wrong.length);
}
export const totalPoints = (st) => st.players.reduce((s, p) => s + playerScore(p), 0);

export function intersectionSize(a, b) {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  let n = 0;
  for (const x of small) if (big.has(x)) n++;
  return n;
}

const put = (st, i, np) => ({ ...st, started: true, players: st.players.map((x, k) => (k === i ? np : x)) });

// fact: a usableFacts() row. pidx: the current player's index in players.json. facts: every usable fact
// (needed to find the locked one when a second fact makes the pair).
// -> {state, result: "true" | "false" | "repeat", n, points, over}
export function tryFact(st, fact, pidx, facts) {
  const i = activePlayer(st);
  if (i < 0 || !fact) return { state: st, result: "repeat" };
  const p = st.players[i];
  if (p.wrong.includes(fact.t) || p.facts.some((f) => f.t === fact.t) || p.facts.length >= 2) return { state: st, result: "repeat" };
  if (fact.set.has(pidx)) {
    let n = fact.set.size;
    if (p.facts.length === 1) {
      const first = facts.find((f) => f.t === p.facts[0].t);
      if (!first) return { state: st, result: "repeat" };
      n = intersectionSize(first.set, fact.set);
    }
    const np = { ...p, facts: [...p.facts, { t: fact.t, n }], done: p.facts.length === 1 };
    return { state: put(st, i, np), result: "true", n, points: playerScore(np), over: np.done };
  }
  const np = { ...p, wrong: [...p.wrong, fact.t] };
  np.done = np.wrong.length >= MAX_WRONG;
  return { state: put(st, i, np), result: "false", points: playerScore(np), over: np.done };
}

// Bank what the locked category is worth. Nothing to take until a fact is locked.
export function take(st) {
  const i = activePlayer(st);
  if (i < 0 || !st.players[i].facts.length) return st;
  return put(st, i, { ...st.players[i], done: true });
}

// Give the player up: worth 0 when nothing is locked.
export function skip(st) {
  const i = activePlayer(st);
  if (i < 0) return st;
  return put(st, i, { ...st.players[i], done: true });
}

export function sanitizeState(raw, ids) {
  const ok = raw && Array.isArray(raw.players) && raw.players.length === ids.length &&
    raw.players.every((p, i) => p && p.id === ids[i]);
  if (!ok) return newState(ids);
  const players = raw.players.map((p) => {
    const facts = (Array.isArray(p.facts) ? p.facts : [])
      .filter((f) => f && typeof f.t === "string" && Number.isInteger(f.n) && f.n >= 1).slice(0, 2)
      .map((f) => ({ t: f.t, n: f.n }));
    const wrong = [...new Set((Array.isArray(p.wrong) ? p.wrong : []).filter((t) => typeof t === "string"))].slice(0, MAX_WRONG);
    const done = !!p.done || facts.length === 2 || wrong.length >= MAX_WRONG;
    return { id: p.id, facts, wrong, done };
  });
  return { started: !!raw.started, players };
}

// ---------------------------------------------------------------- the rarest we know
// Best category for a player: the smallest count over every single fact and every pair. A pair only
// counts when it is rarer than both of its halves. Ties go to the pair whose two facts are most
// common (everyday facts that become rare together), then to the text.
export function best(pidx, facts) {
  const mine = facts.filter((f) => f.set.has(pidx));
  let top = null;
  const consider = (fs, n, total) => {
    const key = fs.map((f) => f.t).join("|");
    if (!top || n < top.n || (n === top.n && (total > top.total || (total === top.total && key < top.key)))) top = { fs, n, total, key };
  };
  for (const f of mine) consider([f], f.set.size, f.set.size);
  for (let a = 0; a < mine.length; a++) {
    for (let b = a + 1; b < mine.length; b++) {
      const x = mine[a], y = mine[b];
      const n = intersectionSize(x.set, y.set);
      if (n < x.set.size && n < y.set.size) consider(x.t < y.t ? [x, y] : [y, x], n, x.set.size + y.set.size);
    }
  }
  return top ? { facts: top.fs, n: top.n } : null;
}

// Others who fit the category (the player himself left out): most famous first by players.json fame.
// -> {list: [up to `limit` players.json indexes], more, total}
export function othersFitting(factList, pidx, rows, limit = 5) {
  if (!factList.length) return { list: [], more: 0, total: 0 };
  const sets = factList.map((f) => f.set).sort((a, b) => a.size - b.size);
  const all = [];
  for (const x of sets[0]) if (x !== pidx && sets.every((s) => s.has(x))) all.push(x);
  all.sort((a, b) => (rows[b][1] - rows[a][1]) || String(rows[a][0]).localeCompare(rows[b][0]));
  return { list: all.slice(0, limit), more: Math.max(0, all.length - limit), total: all.length };
}

export const categoryText = (factList) => factList.map((f) => f.label).join(" + ");

// ---------------------------------------------------------------- finding a fact
// Everything the picker is allowed to show: stable order, never by count.
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
export function compareFacts(a, b) {
  const ga = a.t.startsWith("Played for the") ? 0 : 1;
  const gb = b.t.startsWith("Played for the") ? 0 : 1;
  return (ga - gb) || collator.compare(a.label, b.label) || (a.t < b.t ? -1 : a.t > b.t ? 1 : 0);
}
export const orderFacts = (facts) => [...facts].sort(compareFacts);

// Lowercase, accents, apostrophes and periods gone, "15,000" -> "15000", every other symbol a space.
export function fold(s) {
  return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/(\d),(?=\d{3})/g, "$1").replace(/[.'’`]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

// A typed word can stand for other words; each entry is a list of phrases (all of a phrase's words must appear).
const SYN = {
  sixers: ["76ers"], sixer: ["76ers"], cavs: ["cavaliers"], cav: ["cavaliers"], mavs: ["mavericks"], mav: ["mavericks"],
  wolves: ["timberwolves"], blazers: ["blazers"], sonics: ["supersonics"], dubs: ["warriors"], clips: ["clippers"],
  pels: ["pelicans"], nugs: ["nuggets"], bobcats: ["bobcats"],
  ucla: ["california los angeles"], uconn: ["connecticut"], unlv: ["nevada las vegas"], usc: ["southern california"],
  lsu: ["louisiana state"], unc: ["north carolina"], nc: ["north carolina"], uk: ["kentucky"], fsu: ["florida state"],
  msu: ["michigan state"], gt: ["georgia tech"], ncstate: ["north carolina state"],
  dpoy: ["defensive player of the year"], roy: ["rookie of the year"], mip: ["most improved player"],
  allstar: ["all star"], allstars: ["all star"], dd: ["double double"],
  ring: ["championship", "title"], rings: ["championship", "title"], champion: ["championship", "title"],
  champions: ["championship", "title"], champ: ["championship", "title"], champs: ["championship", "title"],
  title: ["title", "championship"], titles: ["title", "championship"],
  ppg: ["points"], rpg: ["rebounds"], apg: ["assists"], spg: ["steals"], bpg: ["blocks"], "3s": ["threes"], "3pt": ["threes"],
  "1st": ["first"], "2nd": ["second"],
};

const wordsCache = new WeakMap();
const wordsOf = (f) => {
  let w = wordsCache.get(f);
  if (!w) { w = fold(f.t).split(" "); wordsCache.set(f, w); }
  return w;
};

function alternatives(tok) {
  const alts = [[tok]];
  for (const phrase of SYN[tok] || []) alts.push(phrase.split(" "));
  if (/^\d0s$/.test(tok)) alts.push([(+tok.slice(0, 2) >= 40 ? "19" : "20") + tok]); // 90s -> 1990s, 10s -> 2010s
  return alts;
}

// Every typed word must start a word of the fact's full text (including the "(incl. …)" note),
// or one of the words it stands for. Order of results: compareFacts.
export function search(query, facts, limit = Infinity) {
  const toks = fold(query).split(" ").filter(Boolean);
  const out = !toks.length ? [...facts] : facts.filter((f) => {
    const words = wordsOf(f);
    return toks.every((tok) => alternatives(tok).some((ph) => ph.every((w) => words.some((x) => x.startsWith(w)))));
  });
  out.sort(compareFacts);
  return limit < out.length ? out.slice(0, limit) : out;
}

// Filter chips. A fact can sit under more than one.
export const CHIPS = [
  { id: "teams", label: "Teams" }, { id: "decades", label: "Decades" }, { id: "draft", label: "Draft" },
  { id: "college", label: "College" }, { id: "awards", label: "Awards & titles" }, { id: "season", label: "Season stats" },
  { id: "career", label: "Career" },
];

export function factChips(f) {
  switch (f.c) {
    case "team": case "team-season": return ["teams"];
    case "team-era": return ["teams", "decades"];
    case "draft-team": return ["teams", "draft"];
    case "titles": return /^Won a title with the /.test(f.t) ? ["teams", "awards"] : ["decades", "awards"];
    case "draft": return / in the \d{4}s$/.test(f.t) ? ["draft", "decades"] : ["draft"];
    case "college": return ["college"];
    case "awards": return ["awards"];
    case "season": return ["season"];
    case "career": return ["career"];
    default: return [];
  }
}

// The 30 teams, alphabetical, read from the "Played for the …" facts.
export const teamNames = (facts) => facts.filter((f) => f.c === "team")
  .map((f) => f.label.replace(/^Played for the /, "")).sort((a, b) => collator.compare(a, b));

export const isTeamFact = (f, team) => factChips(f).includes("teams") && f.label.includes(team);
export const factsForTeam = (team, facts) => facts.filter((f) => isTeamFact(f, team));

// ---------------------------------------------------------------- status, verdict, share, stats
export function verdict(points) {
  if (points >= MAX_POINTS) return "One of one";
  if (points >= 400) return "MVP";
  if (points >= 300) return "All-Star";
  if (points >= 200) return "Starter";
  if (points >= 100) return "Sixth man";
  return "End of the bench";
}

// Works from the stored state alone (the hub has no puzzle loaded).
export function oneStatus(st) {
  if (!st || !st.started || !Array.isArray(st.players)) return { pill: "New today", button: "Play" };
  if (st.players.every((p) => p && p.done)) return { pill: `Done · ${totalPoints(st)} pts`, button: "See results" };
  const k = st.players.findIndex((p) => !(p && p.done));
  return { pill: `Resume · ${k + 1} of ${st.players.length}`, button: "Resume" };
}

export const square = (pts) => (pts >= 85 ? "🟦" : pts >= 60 ? "🟩" : pts >= 35 ? "🟨" : pts > 0 ? "🟧" : "⬛");

// One line per player: a square and how many fit, never the facts or the names.
export function shareText({ label, state, url = SITE_URL }) {
  const rows = state.players.map((p) => {
    const pts = playerScore(p);
    return pts > 0 ? `${square(pts)} 1 of ${p.facts[p.facts.length - 1].n}` : square(0);
  });
  return [`${label} · ${totalPoints(state)}/${MAX_POINTS}`, ...rows, url].join("\n");
}

export const BANDS = ["0–99", "100–199", "200–299", "300–399", "400–499", "500"];
export const bandIndex = (p) => (p >= MAX_POINTS ? 5 : Math.max(0, Math.min(4, Math.floor(p / 100))));

// history: {dayNumber: points}, real days only. Streak = days in a row played.
export function summarizeOne(history, today) {
  const h = history || {};
  const days = Object.keys(h).map(Number).filter((n) => n >= 1 && n <= today && Number.isInteger(h[n])).sort((a, b) => a - b);
  const has = new Set(days);
  const dist = [0, 0, 0, 0, 0, 0];
  let sum = 0, bestPts = 0, maxStreak = 0, run = 0, prev = null;
  for (const n of days) {
    sum += h[n];
    bestPts = Math.max(bestPts, h[n]);
    dist[bandIndex(h[n])]++;
    run = prev === n - 1 ? run + 1 : 1;
    maxStreak = Math.max(maxStreak, run);
    prev = n;
  }
  let streak = 0;
  for (let n = has.has(today) ? today : today - 1; has.has(n); n--) streak++;
  return { played: days.length, avg: days.length ? Math.round(sum / days.length) : 0, best: bestPts, perfect: dist[5], streak, maxStreak, dist };
}
