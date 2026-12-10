import { localDayNumber, dateForDay, archiveDays } from "./daily.js";
import { createStage, REEL_MS } from "./jumbotron.js";
import { nameParts } from "./crossovercore.js";
import {
  ROW, ROUNDS, GAMES, SITE_URL, BANDS, assign, blocked, categories, season, longestStreak, puzzleFor, spinKey,
  pool, findRow, newState, sanitizeState, draft, callTimeout, recordText, verdict, perfectStatus, shareText,
  summarizePerfect,
} from "./perfectcore.js";

const KEY = "deepbench:perfect:v1";
const app = document.getElementById("app");

// The 30 current teams, used only as the opponents on the schedule.
const OPPONENTS = [
  "ATL", "BOS", "BKN", "CHA", "CHI", "CLE", "DAL", "DEN", "DET", "GSW", "HOU", "IND", "LAC", "LAL", "MEM",
  "MIA", "MIL", "MIN", "NOP", "NYK", "OKC", "ORL", "PHI", "PHX", "POR", "SAC", "SAS", "TOR", "UTA", "WAS",
];
const SEASON_MS = 4000; // time to fill the 82 cells, not counting the pause on the first loss
const LOSS_PAUSE_MS = 900;
const SORTS = [
  ["pts", "Points"], ["reb", "Rebounds"], ["ast", "Assists"], ["stl", "Steals"], ["blk", "Blocks"], ["name", "Name"],
];
const FILTERS = [["all", "All"], ["G", "Guards"], ["F", "Forwards"], ["C", "Centers"]];
const STATS = [["pts", "PTS"], ["reb", "REB"], ["ast", "AST"], ["stl", "STL"], ["blk", "BLK"]];

let data = null, schedule = null;
let today = 1;
// The game on screen: {kind:"day"|"pre", n, label, dateText, storageKey, live}
let current = null;
let puz = null; // {spins, timeouts, bestWins, best}
let st = null; // the core state
let stage = null;
let landing = null; // pending timeout that lands the reel
let landFn = null;
let active = false; // a game with picks left is on screen
let railMode = "idle"; // "idle" | "verdict"
let restTimers = [];
let spinRows = []; // rows of the spin on screen
let spinInfo = null; // {team, decade}
let sel = null; // index into spinRows of the tapped row
let filter = "all";
let sortKey = "pts"; // persists for the whole game
let run = null; // the season animation: {games, n, acc, pause, last, per, losses, wins, firstLoss, raf}
let seasonGames = null;

const nameOf = (r) => r[ROW.name];

// ---------------------------------------------------------------- storage
function load(k, fallback) {
  try { return JSON.parse(localStorage.getItem(`${KEY}:${k}`)) ?? fallback; } catch { return fallback; }
}
function save(k, v) {
  try { localStorage.setItem(`${KEY}:${k}`, JSON.stringify(v)); } catch { /* private mode */ }
}

// ---------------------------------------------------------------- helpers
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const two = (n) => String(n % 100).padStart(2, "0");
const seasonLong = (y) => `${y}–${two(y + 1)}`;
const seasonShort = (y) => `'${two(y)}–${two(y + 1)}`;
// stats.nba.com's old team codes, in the form fans know.
const CODES = { GOS: "GSW", PHL: "PHI", SAN: "SAS", UTH: "UTA", BLT: "BAL" };
const teamOf = (r) => CODES[r[ROW.team]] || r[ROW.team];
const num = (v) => (v === null || v === undefined ? "–" : Number(v).toFixed(1));
const spinTitle = (s) => `${s.decade}s ${s.team}`;
const score = (a, b) => `${a}–${b}`;
const bestText = (w) => `${w}–${GAMES - w}`;

function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 1800);
}

function setNav(view) {
  document.querySelectorAll(".nav button").forEach((b) => {
    if (b.dataset.view === view) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
}

function untilMidnight() {
  const n = new Date();
  const m = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1);
  const mins = Math.round((m - n) / 60000);
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

function persist() {
  if (!current || !st || !st.started) return;
  save(current.storageKey, st);
}

// Every route/render starts from here so timers, frames and stages never stack.
function teardown() {
  if (active) persist();
  active = false;
  if (stage) stage.stop();
  stage = null;
  clearTimeout(landing);
  landing = null;
  landFn = null;
  restTimers.forEach(clearTimeout);
  restTimers = [];
  if (run && run.raf) cancelAnimationFrame(run.raf);
  run = null;
  seasonGames = null;
  railMode = "idle";
  sel = null;
  filter = "all";
}

window.addEventListener("pagehide", () => { if (active) persist(); });

// ---------------------------------------------------------------- puzzle
function makePuzzle(kind, n) {
  if (kind === "pre") return { kind, n, label: `Perfect Season · Preseason ${n}`, dateText: "", storageKey: `pre:${n}`, live: false };
  const dt = dateForDay(n).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  return { kind, n, label: `Perfect Season #${n}`, dateText: dt, storageKey: `day:${n}`, live: n === today };
}

function setCurrent(p) {
  current = p;
  document.getElementById("puzzle-tag").textContent = p.kind === "pre" ? `Preseason ${p.n}` : `#${p.n}`;
}

// Two years of days; past that the schedule starts over.
function puzzleOf(kind, n) {
  const list = kind === "pre" ? schedule.preseason : schedule.days;
  return puzzleFor(kind, ((n - 1) % list.length) + 1, schedule);
}

function loadState() {
  puz = puzzleOf(current.kind, current.n);
  if (puz) st = sanitizeState(load(current.storageKey, null));
  sortKey = "pts";
}

function archiveNote() {
  return current.live ? "" : `<p class="archive-note"><span class="pill">Archive</span> Doesn't count toward your streak or stats.</p>`;
}

// ---------------------------------------------------------------- rail
function railSet(rail, html, miss, frac) {
  const old = rail.querySelector(".slot:not(.out)");
  const n = document.createElement("div");
  n.className = "slot pre";
  n.innerHTML = html;
  rail.appendChild(n);
  rail.classList.toggle("miss", miss);
  requestAnimationFrame(() => requestAnimationFrame(() => n.classList.remove("pre")));
  setTimeout(() => n.classList.remove("pre"), 60); // rAF stalls in background tabs
  if (old) {
    old.classList.add("out");
    setTimeout(() => old.remove(), 180);
  }
  rail.querySelector(".meter i").style.transform = `scaleX(${frac === null ? 0 : Math.max(0.02, frac)})`;
  return n;
}

function idleSlot() {
  const k = st.picks.length;
  const t = k === 0 && !st.started ? "Five spins, five players" : "Pick one player";
  const s = st.timeout === k ? "Timeout used on this spin" : "He arrives with his best season there";
  return `<span class="vchip">Round ${Math.min(k + 1, ROUNDS)}</span>
    <div class="main"><div class="t">${esc(t)}</div><div class="s">${esc(s)}</div></div>
    <div class="p" aria-hidden="true">${k}<small>of ${ROUNDS}</small></div>`;
}

function joinSlot(row, last) {
  return `<span class="vchip good">Drafted</span>
    <div class="main"><div class="t">${esc(nameOf(row))} ${last ? "completes your five" : "joins your five"}</div>
    <div class="s">${esc(seasonLong(row[ROW.year]))} ${esc(teamOf(row))} · ${num(row[ROW.pts])} pts</div></div>
    <div class="p" aria-hidden="true">${st.picks.length}<small>of ${ROUNDS}</small></div>`;
}

function seasonSlot() {
  return `<span class="vchip">Season</span>
    <div class="main"><div class="t">Playing 82 games</div><div class="s">Same five, same record, every time</div></div>
    <div class="p" aria-hidden="true">${GAMES}<small>games</small></div>`;
}

function railIdle() {
  const rail = document.getElementById("rail");
  if (!rail || st.done) return;
  const frac = st.picks.length / ROUNDS;
  if (railMode === "idle") {
    const slot = rail.querySelector(".slot:not(.out)");
    if (slot) slot.innerHTML = idleSlot();
    rail.querySelector(".meter i").style.transform = `scaleX(${Math.max(0.02, frac)})`;
  } else {
    railSet(rail, idleSlot(), false, frac);
    railMode = "idle";
  }
}

// ---------------------------------------------------------------- views
function render() {
  teardown();
  setNav(current.live ? "play" : "archive");
  loadState();
  if (!puz) {
    app.innerHTML = `<section class="card"><h2>Couldn't load this game</h2><p>Refresh and try again.</p></section>`;
    return;
  }
  renderPlay();
}

function tickerText() {
  return current.kind === "pre" ? `PERFECT SEASON · PRESEASON ${current.n}` : `PERFECT SEASON #${current.n}`;
}

function renderPlay() {
  const eyebrow = current.dateText ? `${current.label} · ${current.dateText}` : current.label;
  app.innerHTML = `
    <section class="card xo-card ps-card court">
     <div class="court-l">
      <div class="q-head"><p class="eyebrow" id="eyebrow" style="margin:0">${esc(eyebrow)}</p></div>
      ${archiveNote()}
      <div class="arena" aria-hidden="true"><canvas width="240" height="72"></canvas></div>
      <div class="rail" id="rail" aria-live="polite">
        <div class="slot"></div>
        <div class="meter"><i></i></div>
      </div>
      <ol class="ps-lineup" id="lineup" aria-label="Your lineup"></ol>
     </div>
     <div class="court-r">
      <div id="area"></div>
      <div id="result"></div>
      <div class="hint" id="hint"></div>
     </div>
    </section>`;
  stage = createStage(app.querySelector(".arena canvas"), { reduceMotion: reducedMotion() });
  stage.setTicker(tickerText());
  const rail = document.getElementById("rail");
  paintLineup();

  if (st.done) {
    rail.hidden = true;
    mountSeason();
    paintAllGames();
    stage.reveal(endReveal(true));
    hideRunningRecord();
    mountResult();
    return;
  }
  rail.querySelector(".slot").innerHTML = idleSlot();
  rail.querySelector(".meter i").style.transform = `scaleX(${Math.max(0.02, st.picks.length / ROUNDS)})`;

  if (!st.started) {
    document.getElementById("area").innerHTML = `
      <div class="ps-start">
        <button class="btn ps-spin" id="spin" type="button">Spin</button>
        <p class="ps-rules">Five spins, one player each. Draft a lineup that can go 82–0.</p>
      </div>`;
    document.getElementById("spin").onclick = onSpin;
    return;
  }
  active = true;
  startRound(true);
}

// ---------------------------------------------------------------- lineup strip
function paintLineup(freshId = null) {
  const el = document.getElementById("lineup");
  if (!el) return;
  const slots = assign(st.picks.map((r) => r[ROW.pos])) || [];
  const bySlot = [null, null, null, null, null];
  st.picks.forEach((r, i) => { bySlot[slots[i]] = r; });
  const letters = ["G", "G", "F", "F", "C"];
  el.innerHTML = bySlot.map((r, s) => {
    if (!r) {
      return `<li class="ps-spot"><span class="ps-pos">${letters[s]}</span><span class="sr-only">Empty ${letters[s] === "G" ? "guard" : letters[s] === "F" ? "forward" : "center"} spot</span></li>`;
    }
    const fresh = r[ROW.id] === freshId;
    return `<li class="ps-spot filled${fresh ? " pop" : ""}"><span class="ps-pos">${letters[s]}</span>` +
      `<b class="ps-last">${esc(nameParts(nameOf(r)).last)}</b>` +
      `<span class="ps-yr">${esc(seasonShort(r[ROW.year]))} <span class="ps-tm">${esc(teamOf(r))}</span></span></li>`;
  }).join("");
}

// ---------------------------------------------------------------- rounds
function reelTeams(except) {
  const names = [...new Set(Object.values(data.spins).map((s) => s.team))].filter((t) => t !== except);
  const out = [];
  for (let i = 0; i < 10 && names.length; i++) out.push(names.splice(Math.floor(Math.random() * names.length), 1)[0].toUpperCase());
  return out;
}

function onSpin() {
  if (st.started) return;
  st = { ...st, started: true };
  persist();
  active = true;
  railIdle();
  startRound(reducedMotion());
}

// Reel the current round's spin onto the board; the list appears when it lands.
function startRound(instant) {
  clearTimeout(landing);
  landing = null;
  landFn = null;
  const r = st.picks.length;
  const key = spinKey(puz, st, r);
  spinInfo = data.spins[key];
  spinRows = pool(data, key);
  sel = null;
  filter = "all";
  stage.setClockText(`ROUND ${r + 1} OF ${ROUNDS}`);
  stage.reveal({
    reel: reelTeams(spinInfo.team), final: spinInfo.team, sub: `${spinInfo.decade}S`, points: 20, instant,
  });
  const area = document.getElementById("area");
  const land = () => {
    landing = null;
    landFn = null;
    if (!area.isConnected) return;
    paintDraft();
    const h = document.getElementById("ps-head");
    if (h && (document.activeElement === document.body || !document.activeElement || !document.activeElement.isConnected)) h.focus({ preventScroll: true });
  };
  if (instant) {
    land();
  } else {
    area.innerHTML = `<div class="ps-spinning" role="status"><span class="ps-spinner" aria-hidden="true"></span>Spinning…</div>`;
    landFn = land;
    landing = setTimeout(land, REEL_MS);
  }
}

// ---------------------------------------------------------------- draft area
function sortedIndexes() {
  const idx = spinRows.map((_, i) => i).filter((i) => filter === "all" || spinRows[i][ROW.pos].includes(filter));
  const col = ROW[sortKey];
  if (sortKey === "name") {
    const key = (i) => { const p = nameParts(nameOf(spinRows[i])); return `${p.last} ${p.first}`.toLowerCase(); };
    idx.sort((a, b) => key(a).localeCompare(key(b)));
  } else {
    const v = (i) => (spinRows[i][col] === null ? -1 : spinRows[i][col]);
    idx.sort((a, b) => v(b) - v(a) || spinRows[b][ROW.pts] - spinRows[a][ROW.pts]);
  }
  return idx;
}

function paintDraft() {
  const left = st.timeout === null;
  document.getElementById("area").innerHTML = `
    <div class="ps-draft">
      <div class="ps-dhead">
        <h2 id="ps-head" tabindex="-1">${esc(spinTitle(spinInfo))}</h2>
        <button class="ghost ps-timeout" id="ps-timeout" type="button"${left ? "" : " disabled"}>${left ? "Timeout · new spin (1 left)" : "Timeout used"}</button>
      </div>
      <div class="ps-tools">
        <div class="ps-chips" role="group" aria-label="Filter by position">
          ${FILTERS.map(([k, l]) => `<button type="button" class="ps-chip" data-f="${k}" aria-pressed="${k === filter}">${l}</button>`).join("")}
        </div>
        <label class="ps-sort"><span>Sort</span>
          <select id="ps-sort" aria-label="Sort players">
            ${SORTS.map(([k, l]) => `<option value="${k}"${k === sortKey ? " selected" : ""}>${l}</option>`).join("")}
          </select></label>
      </div>
      <p class="ps-count" id="ps-count"></p>
      <div class="ps-listwrap" id="ps-wrap">
        <div class="ps-list" id="ps-list" role="group" aria-label="Players in this spin">
          <div class="ps-rows" id="ps-rows"></div>
          <div class="ps-bar" id="ps-bar" hidden><button class="btn" id="ps-draft" type="button"></button></div>
        </div>
      </div>
    </div>`;
  paintRows();
  const list = document.getElementById("ps-list");
  list.addEventListener("scroll", fadeState, { passive: true });
  list.addEventListener("click", (e) => {
    const b = e.target.closest(".ps-row");
    if (!b || b.disabled) return;
    const i = Number(b.dataset.i);
    // A keyboard press on the row that is already selected drafts it; a tap on it again deselects.
    if (sel === i) {
      if (e.detail === 0) return doDraft();
      sel = null;
    } else sel = i;
    paintRows(i);
  });
  document.getElementById("ps-draft").onclick = doDraft;
  document.getElementById("ps-timeout").onclick = onTimeout;
  document.getElementById("ps-sort").onchange = (e) => {
    sortKey = e.target.value;
    paintRows();
  };
  document.querySelector(".ps-chips").addEventListener("click", (e) => {
    const b = e.target.closest(".ps-chip");
    if (!b) return;
    filter = b.dataset.f;
    document.querySelectorAll(".ps-chip").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.f === filter)));
    if (sel !== null && !sortedIndexes().includes(sel)) sel = null;
    paintRows();
  });
}

function rowHTML(i) {
  const r = spinRows[i];
  const why = blocked(st.picks, r);
  const on = sel === i && !why;
  const reason = why ? `<span class="ps-why">${why === "drafted" ? "Drafted" : "No spot"}</span>` : "";
  const cells = STATS.map(([k, l]) => `<span class="ps-st"><i>${l}</i><b>${num(r[ROW[k]])}</b></span>`).join("");
  const more = on
    ? `<span class="ps-more">${r[ROW.gp]} games played · his best season for ${esc(teamOf(r))} in the ${spinInfo.decade}s</span>`
    : "";
  return `<button type="button" class="ps-row${on ? " sel" : ""}" data-i="${i}" aria-pressed="${on}"${why ? " disabled" : ""}>
    <span class="ps-id"><b class="ps-name">${esc(nameOf(r))}</b><span class="ps-meta">${esc(r[ROW.pos])} · ${esc(seasonLong(r[ROW.year]))} ${esc(teamOf(r))}</span>${reason}</span>
    <span class="ps-stats">${cells}</span>${more}</button>`;
}

function paintRows(focusI = null) {
  const rows = document.getElementById("ps-rows");
  if (!rows) return;
  const idx = sortedIndexes();
  rows.innerHTML = idx.map(rowHTML).join("") || `<p class="muted ps-none">No players at that position in this spin.</p>`;
  document.getElementById("ps-count").textContent =
    `${idx.length === spinRows.length ? `${idx.length} players` : `${idx.length} of ${spinRows.length} players`}${idx.length > 6 ? " · scroll for more" : ""}`;
  const bar = document.getElementById("ps-bar");
  const on = sel !== null && !blocked(st.picks, spinRows[sel]);
  bar.hidden = !on;
  document.getElementById("ps-wrap").classList.toggle("has-bar", on);
  if (on) document.getElementById("ps-draft").textContent = `Draft ${nameOf(spinRows[sel])}`;
  if (focusI !== null) {
    const b = rows.querySelector(`[data-i="${focusI}"]`);
    if (b) b.focus({ preventScroll: true });
  }
  fadeState();
}

function fadeState() {
  const list = document.getElementById("ps-list");
  const wrap = document.getElementById("ps-wrap");
  if (!list || !wrap) return;
  wrap.classList.toggle("end", list.scrollTop + list.clientHeight >= list.scrollHeight - 4);
}

function onTimeout() {
  if (!active || st.done) return;
  const next = callTimeout(st);
  if (next === st) return;
  clearTimeout(landing);
  landing = null;
  landFn = null;
  st = next;
  persist();
  showBoard();
  startRound(reducedMotion());
  railIdle();
}

function doDraft() {
  if (!active || st.done || sel === null) return;
  const row = spinRows[sel];
  const next = draft(st, row, data.model);
  if (next === st) return;
  st = next;
  sel = null;
  persist();
  paintLineup(row[ROW.id]);
  showBoard();
  const rail = document.getElementById("rail");
  railSet(rail, joinSlot(row, st.done), false, st.picks.length / ROUNDS);
  railMode = "verdict";
  if (st.done) {
    active = false;
    if (current.live) recordHistory();
    document.getElementById("area").innerHTML = "";
    restTimers.push(setTimeout(() => { if (rail.isConnected) startSeason(); }, reducedMotion() ? 0 : 700));
    return;
  }
  startRound(reducedMotion());
  restTimers.push(setTimeout(() => { if (rail.isConnected && !st.done) railIdle(); }, 1600));
}

function recordHistory() {
  const h = load("history", {});
  h[current.n] = st.wins;
  save("history", h);
}

// ---------------------------------------------------------------- season
function games() {
  if (!seasonGames) seasonGames = season(st.picks, st.wins, OPPONENTS);
  return seasonGames;
}

function endReveal(instant) {
  const w = st.wins;
  return {
    reel: [], final: recordText(w), sub: verdict(w).toUpperCase(),
    points: w === GAMES ? 100 : w >= 73 ? 80 : w >= 42 ? 40 : 0, miss: w < 42, instant,
  };
}

function mountSeason(withSkip = false) {
  document.getElementById("area").innerHTML = `
    <div class="ps-season" id="ps-season">
      <div class="ps-recrow">
        <div class="ps-rec" aria-hidden="true"><b id="ps-rec">0-0</b><span>record</span></div>
        <button class="ghost" id="ps-skip" type="button">Skip</button>
      </div>
      <div class="ps-grid" id="ps-grid" role="img" aria-label="Season results, game by game">
        ${Array.from({ length: GAMES }, (_, i) => `<span class="ps-g" data-i="${i}"></span>`).join("")}
      </div>
      <p class="ps-key" aria-hidden="true"><span class="ps-g w"></span> Win <span class="ps-g l"></span> Loss</p>
    </div>`;
  const skip = document.getElementById("ps-skip");
  skip.onclick = onSkip;
  skip.hidden = !withSkip;
}

// the result panel shows the final record; no need for it twice
function hideRunningRecord() {
  const el = document.querySelector(".ps-recrow");
  if (el) el.hidden = true;
}

// On a phone the list is below the board: bring the board back so you see what happens.
function showBoard() {
  const el = app.querySelector(".arena");
  if (el && el.getBoundingClientRect().top < 60) el.scrollIntoView({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" });
}

function cellOf(i) {
  return document.querySelector(`#ps-grid .ps-g[data-i="${i}"]`);
}

function paintGame(i, g) {
  const c = cellOf(i);
  if (c) c.className = `ps-g ${g.win ? "w" : "l"}`;
}

function setRecord(w, l) {
  const el = document.getElementById("ps-rec");
  if (el) el.textContent = `${w}-${l}`;
}

function paintAllGames() {
  const gs = games();
  gs.forEach((g, i) => paintGame(i, g));
  setRecord(st.wins, GAMES - st.wins);
  const grid = document.getElementById("ps-grid");
  if (grid) grid.setAttribute("aria-label", `Season results: ${st.wins} wins, ${GAMES - st.wins} losses`);
}

function startSeason() {
  const rail = document.getElementById("rail");
  railSet(rail, seasonSlot(), false, 1);
  railMode = "verdict";
  mountSeason(!reducedMotion());
  if (reducedMotion()) {
    paintAllGames();
    finishSeason(true);
    return;
  }
  stage.reveal({ reel: [], final: "TIP-OFF", sub: "82 GAMES", points: 0, instant: false });
  run = { n: 0, acc: 0, pause: 0, last: 0, per: SEASON_MS / GAMES, w: 0, l: 0, firstLoss: false, raf: 0 };
  run.raf = requestAnimationFrame(tick);
}

function tick(ts) {
  if (!run) return;
  const s = run;
  s.raf = 0;
  const gs = games();
  const dt = s.last ? Math.min(100, ts - s.last) : 0;
  s.last = ts;
  if (s.pause > 0) {
    s.pause -= dt;
  } else {
    s.acc += dt;
    while (s.acc >= s.per && s.n < GAMES) {
      s.acc -= s.per;
      const g = gs[s.n];
      paintGame(s.n, g);
      if (g.win) s.w++; else s.l++;
      s.n++;
      setRecord(s.w, s.l);
      if (!g.win && !s.firstLoss) {
        s.firstLoss = true;
        stage.reveal({ final: "LOSS", sub: `GAME ${s.n} · ${g.us}-${g.them} ${g.opp}`, miss: true, instant: true });
        s.pause = LOSS_PAUSE_MS;
        s.acc = 0;
        break;
      }
    }
  }
  if (s.n >= GAMES) { finishSeason(false); return; }
  s.raf = requestAnimationFrame(tick);
}

function onSkip() {
  if (!run) return;
  paintAllGames();
  finishSeason(true);
}

function finishSeason(instant) {
  if (run && run.raf) cancelAnimationFrame(run.raf);
  run = null;
  paintAllGames();
  stage.reveal(endReveal(instant));
  const rail = document.getElementById("rail");
  if (rail) rail.hidden = true; // the panel below carries the result; a second summary just repeats it
  const skip = document.getElementById("ps-skip");
  if (skip) skip.hidden = true;
  hideRunningRecord();
  mountResult();
  const sh = document.getElementById("share");
  if (sh) sh.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- result panel
function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

function lineHTML(r) {
  return STATS.filter(([k]) => r[ROW[k]] !== null).map(([k, l]) => `${num(r[ROW[k]])} ${l}`).join(" · ");
}

function spinLabelFor(row) {
  const hit = (key) => pool(data, key).some((r) => r[ROW.id] === row[ROW.id] && r[ROW.year] === row[ROW.year] && r[ROW.team] === row[ROW.team]);
  for (let k = 0; k < puz.spins.length; k++) if (hit(puz.spins[k])) return `Spin ${k + 1} · ${spinTitle(data.spins[puz.spins[k]])}`;
  for (let k = 0; k < puz.timeouts.length; k++) if (hit(puz.timeouts[k])) return `Timeout spin ${k + 1} · ${spinTitle(data.spins[puz.timeouts[k]])}`;
  return "";
}

function orderedBySlot(rows) {
  const slots = assign(rows.map((r) => r[ROW.pos]));
  const letters = ["G", "G", "F", "F", "C"];
  const out = rows.map((r, i) => ({ r, s: slots ? slots[i] : i }));
  out.sort((a, b) => a.s - b.s);
  return out.map(({ r, s }) => ({ r, letter: slots ? letters[s] : r[ROW.pos] }));
}

function mountResult() {
  const w = st.wins;
  const gs = games();
  const fl = gs.findIndex((g) => !g.win);
  const firstLoss = fl < 0 ? "No losses. Every game won."
    : `First loss: game ${fl + 1}, ${score(gs[fl].us, gs[fl].them)} to ${gs[fl].opp}`;
  const cats = categories(st.picks, data.model);
  const bars = cats.map((c) => {
    const pct = Math.round(clamp((c.z + 2) / 10, 0, 1) * 100);
    const zt = `${c.z < 0 ? "−" : "+"}${Math.abs(c.z).toFixed(1)}`;
    return `<div class="ps-cat${c.hole ? " hole" : ""}">
      <div class="ps-cat-top"><span class="ps-cat-l">${esc(c.label)}</span>${c.hole ? `<span class="ps-weak">Weak spot</span>` : ""}<span class="ps-cat-v">${zt}</span></div>
      <div class="ps-track" role="img" aria-label="${esc(c.label)}: ${zt} standard deviations${c.hole ? ", a weak spot" : ""}. A good team needs +1.0."><i class="ps-fill" style="width:${pct}%"></i><u class="ps-tick" style="left:30%"></u></div>
    </div>`;
  }).join("");
  const five = orderedBySlot(st.picks).map(({ r, letter }) => `<li><span class="ps-pos">${letter}</span>
      <div class="ps-fmain"><b>${esc(nameOf(r))}</b><span class="ps-fyr">${esc(seasonLong(r[ROW.year]))} ${esc(teamOf(r))}</span></div>
      <span class="ps-fline">${lineHTML(r)}</span></li>`).join("");
  const bestRows = puz.best.map((b) => findRow(data, b)).filter(Boolean);
  const bestList = orderedBySlot(bestRows).map(({ r, letter }) => `<li><span class="ps-pos">${letter}</span>
      <div class="ps-fmain"><b>${esc(nameOf(r))}</b><span class="ps-fyr">${esc(seasonLong(r[ROW.year]))} ${esc(teamOf(r))}</span><span class="ps-from">${esc(spinLabelFor(r))}</span></div>
      <span class="ps-fline">${lineHTML(r)}</span></li>`).join("");
  const matched = w >= puz.bestWins;
  document.getElementById("result").innerHTML = `
    <div class="ps-res" id="ps-res">
      <div class="xo-result ps-top">
        <div class="total"><b>${recordText(w)}</b><span class="ps-verdict">${esc(verdict(w))}</span></div>
        <ul class="xo-facts">
          <li>Longest winning streak: <b>${longestStreak(gs)}</b></li>
          <li>${esc(firstLoss)}</li>
        </ul>
      </div>
      <div class="xo-result">
        <h3 class="ps-h3">Where the wins came from</h3>
        <div class="ps-scale" aria-hidden="true"><span style="left:30%">what a good team needs</span></div>
        <div class="ps-cats">${bars}</div>
      </div>
      <div class="xo-result">
        <h3 class="ps-h3">Your five</h3>
        <ol class="ps-five">${five}</ol>
      </div>
      <div class="xo-result">
        <h3 class="ps-h3">Best possible from ${current.live ? "today's" : "these"} spins: <span style="white-space:nowrap">${bestText(puz.bestWins)}</span></h3>
        ${matched ? `<p class="ps-matched">You matched the best possible.</p>` : ""}
        <details class="ps-best"><summary>Show that lineup</summary><ol class="ps-five">${bestList}</ol></details>
      </div>
      <div class="scout-actions"><button class="btn" id="share" type="button">Share result</button>
        <a class="ghost" href="#archive">Archive</a><a class="ghost" href="../">All games</a></div>
    </div>`;
  const hintEl = document.getElementById("hint");
  hintEl.textContent = current.live ? `Next spins in ${untilMidnight()}` : "";
  hintEl.classList.add("next");
  document.getElementById("share").onclick = doShare;
}

async function doShare() {
  const text = shareText({ label: current.label, state: st, model: data.model, bestWins: puz.bestWins, url: SITE_URL });
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); toast("Copied to clipboard"); }
  } catch { /* cancelled */ }
}

// ---------------------------------------------------------------- archive / how / stats
const daysShort = (n) => dateForDay(n).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

function archiveRow(p) {
  const s = sanitizeState(load(p.storageKey, null));
  const status = perfectStatus(s);
  let res;
  if (s.done) res = `<span class="res ${s.wins < 42 ? "miss" : "done"}">${recordText(s.wins)}</span>`;
  else if (status.button === "Play") res = `<span class="res play">Play <span aria-hidden="true">→</span></span>`;
  else res = `<span class="res play">${status.pill}</span>`;
  const mid = p.kind === "pre" ? "Preseason" : daysShort(p.n);
  const href = p.kind === "pre" ? `#p/${p.n}` : `#d/${p.n}`;
  return `<a class="arow" href="${href}"><span class="num">${p.kind === "pre" ? "P" : "#"}${p.n}</span><span class="when">${mid}</span>${res}</a>`;
}

function renderArchive() {
  teardown();
  setNav("archive");
  document.getElementById("puzzle-tag").textContent = `#${today}`;
  const past = archiveDays(today);
  const pastHTML = past.length
    ? `<div class="alist">${past.map((n) => archiveRow(makePuzzle("day", n))).join("")}</div>`
    : `<p class="muted">Your first past day arrives tomorrow.</p>`;
  const pre = schedule.preseason || [];
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">Archive</p>
      <h2>Past days</h2>
      ${pastHTML}
    </section>
    <section class="card">
      <h2>Preseason</h2>
      <p class="muted">${pre.length} extra sets of spins to play any time. They never count toward your streak or stats.</p>
      <div class="alist">${pre.map((_, k) => archiveRow(makePuzzle("pre", k + 1))).join("")}</div>
    </section>`;
}

function renderHow() {
  teardown();
  setNav("how");
  document.getElementById("puzzle-tag").textContent = `#${today}`;
  const cats = data.model.cats.map((c) => c.label.toLowerCase());
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">How to play</p>
      <h2>Draft a lineup that can go 82–0.</h2>
      <ul class="how-list">
        <li><b>Five spins, one player each.</b> Every spin lands on a team and a decade. Pick one player from it. He arrives with his best season for that team in that decade.</li>
        <li><b>Five spots:</b> two guards, two forwards and a center. Some players fit two spots, and the game shuffles them to make your five work. A player you can't fit, or already drafted, is greyed out.</li>
        <li><b>One Timeout per game.</b> Use it to swap the current spin for a different one. There is no undo.</li>
        <li><b>Stats are scaled to the era</b>, so a 1970s season and a 2020s season are compared fairly.</li>
        <li><b>Five categories count:</b> ${cats.join(", ")}. Stacking one category has diminishing returns, and a weak category costs you extra, so balance beats a pile of one thing.</li>
        <li><b>Then the season plays.</b> Same spins and the same simulator for everyone. The same five players always finish with the same record. There is no luck.</li>
        <li><b>Where the weights come from:</b> the category weights were fitted to 1,380 real team seasons since 1976–77. Steals and blocks before 1973–74 weren't recorded, so those are estimates. Only completed seasons through 2025–26 are in the game.</li>
        <li><b>Every day has a way to go 82–0.</b> Some lineup from that day's spins can go 82–0. After your season you can see the best five.</li>
      </ul>
      <p class="muted">A new set of spins arrives every day at local midnight.</p>
      <div class="row" style="margin-top:8px"><button class="btn" id="back" type="button">Back to today</button></div>
    </section>`;
  document.getElementById("back").onclick = () => navigate("");
}

function renderStats() {
  teardown();
  setNav("stats");
  document.getElementById("puzzle-tag").textContent = `#${today}`;
  const s = summarizePerfect(load("history", {}) || {}, today);
  const rec = (w) => (s.played ? recordText(w) : "–");
  const max = Math.max(1, ...s.dist);
  const bars = BANDS.map((b, i) => {
    const v = s.dist[i];
    const scale = v ? Math.max(0.04, v / max) : 0;
    return `<div class="drow"><span class="sr-only">${b} wins: ${v} ${v === 1 ? "season" : "seasons"}</span><span class="k" aria-hidden="true">${b}</span><span class="track" aria-hidden="true"><span class="bar" style="transform:scaleX(${scale})"></span></span><b aria-hidden="true">${v}</b></div>`;
  }).join("");
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">Your stats · this device</p>
      <div class="stats ps-stats-grid">
        <div class="stat"><b>${s.played}</b><span>Played</span></div>
        <div class="stat"><b>${rec(s.avg)}</b><span>Average record</span></div>
        <div class="stat"><b>${rec(s.best)}</b><span>Best</span></div>
        <div class="stat"><b>${s.perfect}</b><span>Perfect seasons</span></div>
        <div class="stat"><b>${s.streak}</b><span>Streak</span></div>
        <div class="stat"><b>${s.maxStreak}</b><span>Max streak</span></div>
      </div>
      <h2 style="margin-top:22px">Wins per season</h2>
      ${s.played ? `<div class="dist ps-dist">${bars}</div>`
        : `<p class="muted">No seasons yet. Finish today's draft and your stats start here.</p>`}
      <div class="row" style="margin-top:20px"><button class="btn" id="back" type="button">Back to today</button></div>
    </section>`;
  document.getElementById("back").onclick = () => navigate("");
}

// ---------------------------------------------------------------- routing
// "" = today, "#archive", "#how", "#stats", "#d/N" = past real day, "#p/N" = preseason.
function navigate(hash) {
  if (location.hash === hash || (!hash && !location.hash)) return route();
  if (hash) location.hash = hash; // hashchange routes
  else {
    history.pushState(null, "", location.pathname + location.search);
    route();
  }
}

function route() {
  teardown();
  today = localDayNumber();
  const h = location.hash;
  if (h === "#archive") return renderArchive();
  if (h === "#how") return renderHow();
  if (h === "#stats") return renderStats();
  let m = /^#d\/(\d+)$/.exec(h);
  if (m && +m[1] >= 1 && +m[1] < today) {
    setCurrent(makePuzzle("day", +m[1]));
    return render();
  }
  m = /^#p\/(\d+)$/.exec(h);
  if (m && +m[1] >= 1 && +m[1] <= schedule.preseason.length) {
    setCurrent(makePuzzle("pre", +m[1]));
    return render();
  }
  if (h) history.replaceState(null, "", location.pathname + location.search); // bad hash, today, or future: go home
  setCurrent(makePuzzle("day", today));
  render();
}

// ---------------------------------------------------------------- boot
async function boot() {
  try {
    const get = (f) => fetch(new URL(`../data/${f}`, import.meta.url)).then((r) => { if (!r.ok) throw new Error(f); return r.json(); });
    [data, schedule] = await Promise.all([get("perfect-pool.json"), get("perfect-schedule.json")]);
  } catch {
    app.innerHTML = `<section class="card"><h2>Couldn't load the spins</h2><p>Check your connection and refresh.</p></section>`;
    return;
  }
  const hashFor = { play: "", archive: "#archive", how: "#how", stats: "#stats" };
  document.querySelectorAll(".nav button").forEach((b) => (b.onclick = () => navigate(hashFor[b.dataset.view])));
  window.addEventListener("hashchange", route);
  route();
}

boot();
