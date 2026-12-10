// The Deep Bench hub: a list of daily games. Pure helpers are exported for Node tests;
// everything that touches the DOM runs only under `typeof document !== "undefined"`.
import { createStage, spriteSVG, SKIN } from "./jumbotron.js";
import { localDayNumber, PER_DAY } from "./daily.js";
import { summarize } from "./stats.js";
import { scoutStatus, summarizeScout, MAX_GUESSES } from "./scoutcore.js";
import { crossoverStatus, sanitizeState, summarizeCrossover, SHOTS } from "./crossovercore.js";
import { squadsStatus, summarizeSquads, MISTAKES } from "./squadscore.js";
import { lanesStatus, summarizeLanes } from "./lanescore.js";
import { perfectStatus, summarizePerfect, sanitizeState as sanitizePerfect, ROUNDS } from "./perfectcore.js";

import { startingStatus, summarizeStarting, BOARDS } from "./startingcore.js";
import { oneStatus, summarizeOne, PLAYERS } from "./onecore.js";

const KEY = "deepbench:v1";
const TICKER = "DEEP BENCH · DAILY BASKETBALL GAMES · NEW PUZZLES AT MIDNIGHT";

// Add a game with one entry. `live: false` renders a non-link "coming soon" card.
export const GAMES = [
  {
    id: "cuts",
    title: "Deep Cuts",
    live: true,
    href: "cuts/",
    jersey: "#5b84ff",
    skin: SKIN[0],
    blurb: "Seven prompts, a 24-second shot clock. Name a player who fits; the more obscure, the more points.",
  },
  {
    id: "scouting",
    title: "Scouting Report",
    live: true,
    href: "scout/",
    jersey: "#34d399",
    skin: SKIN[2],
    blurb: "Guess the mystery player in 8 tries. Every guess shows how close you are on team, position, height, age and number.",
  },
  {
    id: "crossover",
    title: "Crossover",
    live: true,
    href: "crossover/",
    jersey: "#f59e0b",
    skin: SKIN[1],
    blurb: "A 3×3 grid of teams and feats. Fill each square with a player who fits both; deeper cuts score more.",
  },
  {
    id: "squads",
    title: "Squads",
    live: true,
    href: "squads/",
    jersey: "#a78bfa",
    skin: SKIN[3],
    blurb: "Sixteen players, four hidden links. Sort them into groups of four before you make four mistakes.",
  },
  {
    id: "perfect",
    title: "Perfect Season",
    live: true,
    href: "perfect/",
    jersey: "#f87171",
    skin: SKIN[1],
    blurb: "Five spins, five legends. Draft a lineup and see if it can go 82-0.",
  },
  {
    id: "lanes",
    title: "Passing Lanes",
    live: true,
    href: "lanes/",
    jersey: "#f472b6",
    skin: SKIN[2],
    blurb: "Connect letters to find the names hiding on the board. One runs the full court.",
  },
  {
    id: "starting",
    title: "Starting Five",
    live: true,
    href: "starting/",
    jersey: "#22d3ee",
    skin: SKIN[0],
    blurb: "Name the five most famous players who fit. Three strikes and the board's over.",
  },
  {
    id: "one",
    title: "One of One",
    live: true,
    href: "one/",
    jersey: "#a3e635",
    skin: SKIN[3],
    blurb: "You get the player, you make the category. The fewer players who fit, the more you score.",
  },
];

export function dateTag(date = new Date()) {
  return date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

const totalOf = (answers) => answers.reduce((s, a) => s + (Number(a && a.points) || 0), 0);

// state: the saved day state ({answers: [...]}) or null/undefined when nothing is saved.
export function cutsStatus(state, perDay = PER_DAY) {
  const answers = state && Array.isArray(state.answers) ? state.answers : [];
  if (!answers.length) return { pill: "New today", button: "Play" };
  if (answers.length >= perDay) return { pill: `Done · ${totalOf(answers)} pts`, button: "See results" };
  return { pill: `Resume · ${answers.length} of ${perDay}`, button: "Resume" };
}

export function cutsMeta(today, streak = 0, perDay = PER_DAY) {
  return `#${today} · ${perDay} prompts · about 3 min` + (streak > 0 ? ` · streak ${streak}` : "");
}

export function scoutMeta(today, streak = 0) {
  return `#${today} · ${MAX_GUESSES} guesses · about 2 min` + (streak > 0 ? ` · streak ${streak}` : "");
}

export function crossoverMeta(today, streak = 0) {
  return `#${today} · ${SHOTS} shots · about 4 min` + (streak > 0 ? ` · streak ${streak}` : "");
}

export function squadsMeta(today, streak = 0) {
  return `#${today} · ${MISTAKES} mistakes · about 3 min` + (streak > 0 ? ` · streak ${streak}` : "");
}

export function perfectMeta(today, streak = 0) {
  return `#${today} · ${ROUNDS} picks · about 3 min` + (streak > 0 ? ` · streak ${streak}` : "");
}

export function lanesMeta(today, streak = 0) {
  return `#${today} · one board · about 4 min` + (streak > 0 ? ` · streak ${streak}` : "");
}

export function startingMeta(today, streak = 0) {
  return `#${today} · ${BOARDS} boards · about 6 min` + (streak > 0 ? ` · streak ${streak}` : "");
}

export function oneMeta(today, streak = 0) {
  return `#${today} · ${PLAYERS} players · about 5 min` + (streak > 0 ? ` · streak ${streak}` : "");
}

// Guards the hub against a hand-edited or old save: the pill reads the boards directly.
const validStarting = (raw) => raw && Array.isArray(raw.boards) &&
  raw.boards.every((b) => b && Array.isArray(b.top) && Array.isArray(b.found) && Array.isArray(b.misses));

export function liveCount(games = GAMES) {
  return games.filter((g) => g.live).length;
}

export function clockLine(count) {
  return `TONIGHT · ${count} ${count === 1 ? "GAME" : "GAMES"}`;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// `k` is the full localStorage key.
function load(k, fallback) {
  try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; }
}

// Each live game supplies its own status pill and meta line.
const VIEWS = {
  cuts: (today) => ({
    st: cutsStatus(load(`${KEY}:day:${today}`, null)),
    meta: cutsMeta(today, summarize(load(`${KEY}:history`, {}) || {}, today).streak),
  }),
  scouting: (today) => ({
    st: scoutStatus(load(`deepbench:scout:v1:day:${today}`, null)),
    meta: scoutMeta(today, summarizeScout(load("deepbench:scout:v1:history", {}) || {}, today).streak),
  }),
  crossover: (today) => {
    const raw = load(`deepbench:crossover:v1:day:${today}`, null);
    return {
      st: crossoverStatus(raw ? sanitizeState(raw) : null),
      meta: crossoverMeta(today, summarizeCrossover(load("deepbench:crossover:v1:history", {}) || {}, today).streak),
    };
  },
  // the saved state records found groups and every guess, so the pill needs no board
  squads: (today) => ({
    st: squadsStatus(load(`deepbench:squads:v1:day:${today}`, null)),
    meta: squadsMeta(today, summarizeSquads(load("deepbench:squads:v1:history", {}) || {}, today).streak),
  }),
  perfect: (today) => {
    const raw = load(`deepbench:perfect:v1:day:${today}`, null);
    return {
      st: perfectStatus(raw ? sanitizePerfect(raw) : null),
      meta: perfectMeta(today, summarizePerfect(load("deepbench:perfect:v1:history", {}) || {}, today).streak),
    };
  },
  // the saved state carries its own found/done/won, so the pill needs no board
  lanes: (today) => {
    const raw = load(`deepbench:lanes:v1:day:${today}`, null);
    return {
      st: lanesStatus(raw && Array.isArray(raw.found) ? raw : null),
      meta: lanesMeta(today, summarizeLanes(load("deepbench:lanes:v1:history", {}) || {}, today).streak),
    };
  },
  // the saved state holds every board's found names and strikes, so the pill needs no puzzle
  starting: (today) => {
    const raw = load(`deepbench:starting:v1:day:${today}`, null);
    return {
      st: startingStatus(validStarting(raw) ? raw : null),
      meta: startingMeta(today, summarizeStarting(load("deepbench:starting:v1:history", {}) || {}, today).streak),
    };
  },
  // the saved state holds every player's facts and wrong tries, so the pill needs no puzzle
  one: (today) => {
    const raw = load(`deepbench:one:v1:day:${today}`, null);
    return {
      st: oneStatus(raw && Array.isArray(raw.players) ? raw : null),
      meta: oneMeta(today, summarizeOne(load("deepbench:one:v1:history", {}) || {}, today).streak),
    };
  },
};

function cardHTML(g, i, today) {
  const style = `style="animation-delay:${i * 60}ms"`;
  const icon = `<span class="game-icon">${spriteSVG(g.jersey, g.skin)}</span>`;
  if (!g.live) {
    return `<li class="game-card soon" ${style}>${icon}
      <div class="game-body"><h2>${esc(g.title)}</h2><p>${esc(g.blurb)}</p></div>
      <div class="game-side"><span class="status-pill">Coming soon</span></div></li>`;
  }
  const { st, meta } = VIEWS[g.id](today);
  return `<li class="game-li" ${style}><a class="game-card" href="${esc(g.href)}">${icon}
    <div class="game-body"><h2>${esc(g.title)}</h2><p>${esc(g.blurb)}</p>
      <div class="game-meta">${esc(meta)}</div></div>
    <div class="game-side"><span class="status-pill${st.button === "Play" ? " fresh" : ""}">${esc(st.pill)}</span>
      <span class="btn">${esc(st.button)}</span></div></a></li>`;
}

if (typeof document !== "undefined") {
  // index.html's inline script redirects old single-page links on load; this covers a hash typed into an open hub.
  const OLD = /^#(archive|how|stats|play|d\/\d+|p\/\d+)$/;
  window.addEventListener("hashchange", () => { if (OLD.test(location.hash)) location.replace("cuts/" + location.hash); });
  const today = localDayNumber();
  const tag = document.getElementById("puzzle-tag");
  if (tag) tag.textContent = dateTag();
  const list = document.getElementById("games");
  if (list) list.innerHTML = GAMES.map((g, i) => cardHTML(g, i, today)).join("");
  const canvas = document.querySelector(".arena canvas");
  if (canvas) {
    const stage = createStage(canvas, { reduceMotion: matchMedia("(prefers-reduced-motion: reduce)").matches });
    stage.setTicker(TICKER);
    stage.setClockText(clockLine(liveCount()));
  }
}
