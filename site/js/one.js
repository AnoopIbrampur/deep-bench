import { localDayNumber, dateForDay, archiveDays } from "./daily.js";
import { createStage, REEL_MS } from "./jumbotron.js";
import {
  PLAYERS, MAX_POINTS, PENALTY, MAX_WRONG, SITE_URL, BANDS, CHIPS, usableFacts, orderFacts, search, teamNames, factsForTeam,
  factChips, basePoints, puzzleFor, newState, sanitizeState, activePlayer, isDone, playerScore, basePointsOf, totalPoints, tryFact, take, skip,
  best, othersFitting, categoryText, verdict, oneStatus, shareText, summarizeOne,
} from "./onecore.js";

const KEY = "deepbench:one:v1";
const app = document.getElementById("app");
const GIVE_UP_ARM_MS = 3000;
const NAME = "One of One";
const ROW_CAP = 300;

// players.json rows: [name, fame, from, to, id]
const P = { name: 0, from: 2, to: 3, id: 4 };

let rows = [], byId = new Map(), data = null;
let facts = [], ordered = [], factByT = new Map(), factByI = new Map(), teams = [];
let today = 1;
// The game on screen: {kind:"day"|"pre", n, label, dateText, storageKey, live}
let current = null;
let ids = null; // the day's five player ids
let st = null; // the core state
let stage = null;
let landing = null; // pending timeout that lands a reveal
let landFn = null;
let active = false; // a player in play is on screen
let ending = false; // the last action ended the player; its reveal may still be pending
let shown = -1; // index of the player on screen
let armTimer = 0;
let armed = false;
// the picker: query, chip, team, and the fact picked but not yet locked in
let pick = { q: "", chip: null, team: null, sel: null };

const pidxOf = (id) => (byId.has(id) ? byId.get(id) : -1);
const nameOf = (id) => (rows[pidxOf(id)] || [])[P.name] || "Unknown player";
const yearsOf = (id) => {
  const r = rows[pidxOf(id)];
  if (!r) return "";
  return r[P.from] === r[P.to] ? `${r[P.from]}` : `${r[P.from]}–${r[P.to]}`;
};
// "(incl. …)" notes settle which franchise a fact means (the two Hornets), so the picker shows them, muted.
const factHTML = (f) => {
  const note = f.t.match(/\(incl\.[^)]*\)/);
  return `<span class="oo-fact">${esc(f.label)}${note ? ` <span class="oo-incl">${esc(note[0])}</span>` : ""}</span>`;
};
const labelOfT = (t) => (factByT.get(t) ? factByT.get(t).label : t.replace(/\s*\(incl\.[^)]*\)/g, ""));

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
const coarse = () => matchMedia("(pointer: coarse)").matches;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const $ = (id) => document.getElementById(id);

function toast(msg) {
  const t = $("toast");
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

// Every route/render starts from here so timers and stages never stack.
function teardown() {
  if (active) persist();
  active = false;
  ending = false;
  armed = false;
  shown = -1;
  if (stage) stage.stop();
  stage = null;
  clearTimeout(landing);
  landing = null;
  landFn = null;
  clearTimeout(armTimer);
  armTimer = 0;
}

window.addEventListener("pagehide", () => { if (active) persist(); });

// A newer action (or Next) must not wait for the previous reveal.
function flush() {
  clearTimeout(landing);
  landing = null;
  if (landFn) { const f = landFn; landFn = null; f(); }
}

// ---------------------------------------------------------------- puzzle
function makePuzzle(kind, n) {
  if (kind === "pre") return { kind, n, label: `${NAME} · Preseason ${n}`, dateText: "", storageKey: `pre:${n}`, live: false };
  const dt = dateForDay(n).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  return { kind, n, label: `${NAME} #${n}`, dateText: dt, storageKey: `day:${n}`, live: n === today };
}

function setCurrent(p) {
  current = p;
  $("puzzle-tag").textContent = p.kind === "pre" ? `Preseason ${p.n}` : `#${p.n}`;
}

function loadState() {
  ids = puzzleFor(current.kind, current.n, data);
  if (ids) st = sanitizeState(load(current.storageKey, null), ids);
}

function archiveNote() {
  return current.live ? "" : `<p class="archive-note"><span class="pill">Archive</span> Doesn't count toward your streak or stats.</p>`;
}

function recordHistory() {
  const h = load("history", {});
  h[current.n] = totalPoints(st);
  save("history", h);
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

const fitText = (n) => (n === 1 ? "Only he fits" : `${n} players fit`);

function idleSlot(pi) {
  const p = st.players[pi];
  if (p.facts.length) {
    const n = p.facts[p.facts.length - 1].n;
    return `<span class="vchip good">${p.facts.length === 2 ? "Locked 2" : "Locked"}</span>
      <div class="main"><div class="t">${esc(fitText(n))}</div><div class="s">Worth ${plural(playerScore(p), "point", "points")}</div></div>
      <div class="p" aria-hidden="true">${playerScore(p)}<small>pts</small></div>`;
  }
  return `<span class="vchip">Player ${pi + 1}</span>
    <div class="main"><div class="t">Make a rare category</div>
    <div class="s">${p.wrong.length ? `Wrong facts: ${p.wrong.length} of ${MAX_WRONG}` : `Each wrong fact costs ${PENALTY}`}</div></div>`;
}

const railFrac = (p) => (p.facts.length ? playerScore(p) / 100 : 0);

function lockSlot(res, pi) {
  const p = st.players[pi];
  return `<span class="vchip good">${p.facts.length === 2 ? "Locked 2" : "Locked"}</span>
    <div class="main"><div class="t">${esc(fitText(res.n))}</div><div class="s">Worth ${plural(res.points, "point", "points")}</div></div>
    <div class="p" aria-hidden="true">${res.points}<small>pts</small></div>`;
}

function wrongSlot(res, pi) {
  const p = st.players[pi];
  return `<span class="vchip miss">Not him</span>
    <div class="main"><div class="t wrap">That doesn't fit him. −${PENALTY}</div>
    <div class="s">${res.over ? `Wrong fact ${p.wrong.length} of ${MAX_WRONG}. He's out` : `Wrong fact ${p.wrong.length} of ${MAX_WRONG}`}</div></div>
    <div class="p low" aria-hidden="true">${p.wrong.length}<small>of ${MAX_WRONG}</small></div>`;
}

// ---------------------------------------------------------------- shell
function renderShell() {
  app.innerHTML = `
    <section class="card xo-card oo-card court">
     <div class="court-l">
      <div class="oo-top">
        <p class="eyebrow" id="oo-eyebrow" style="margin:0"></p>
        <span class="oo-total" id="oo-total"></span>
      </div>
      ${archiveNote()}
      <div class="oo-meter" id="oo-meter">
        <div class="pips" id="oo-pips"></div>
        <div class="oo-strikes" id="oo-strikes" role="img"></div>
      </div>
      <div class="arena" aria-hidden="true"><canvas width="240" height="72"></canvas></div>
      <div class="rail" id="rail" aria-live="polite">
        <div class="slot"></div>
        <div class="meter"><i></i></div>
      </div>
     </div>
     <div class="court-r">
      <div id="oo-main"></div>
     </div>
    </section>`;
  stage = createStage(app.querySelector(".arena canvas"), { reduceMotion: reducedMotion() });
}

function render() {
  teardown();
  setNav(current.live ? "play" : "archive");
  loadState();
  if (!ids) {
    app.innerHTML = `<section class="card"><h2>Couldn't load this game</h2><p>Refresh and try again.</p></section>`;
    return;
  }
  renderShell();
  if (isDone(st)) return paintFinal(true);
  paintPlayer();
}

const tickerFor = (name) => (current.kind === "pre"
  ? `ONE OF ONE · Preseason ${current.n} · ${name}` : `ONE OF ONE #${current.n} · ${name}`);

// ---------------------------------------------------------------- header: pips, wrong marks, total
function paintTotal() {
  const el = $("oo-total");
  if (!el) return;
  const t = totalPoints(st);
  el.innerHTML = `Total <b>${t}</b>`;
  el.setAttribute("aria-label", `Total ${plural(t, "point", "points")}`);
}

function paintPips() {
  const el = $("oo-pips");
  el.setAttribute("aria-label", `Player ${shown + 1} of ${PLAYERS}`);
  el.innerHTML = st.players.map((p, i) => `<span class="pip${p.done ? " done" : i === shown ? " on" : ""}"></span>`).join("");
}

function marksHTML(n) {
  const x = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 5l14 14M19 5L5 19" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round"/></svg>`;
  return Array.from({ length: MAX_WRONG }, (_, i) => `<span class="oo-x${i < n ? " on" : ""}">${x}</span>`).join("")
    + `<span class="sr-only">${plural(n, "wrong fact", "wrong facts")}</span>`;
}

function paintMarks(n, animate) {
  const el = $("oo-strikes");
  if (!el) return;
  if (!animate) {
    el.innerHTML = marksHTML(n);
  } else {
    el.querySelectorAll(".oo-x").forEach((x, i) => x.classList.toggle("on", i < n));
    el.querySelector(".sr-only").textContent = plural(n, "wrong fact", "wrong facts");
  }
  el.setAttribute("aria-label", plural(n, "wrong fact", "wrong facts"));
}

// ---------------------------------------------------------------- one player
function paintPlayer() {
  clearTimeout(landing);
  landing = null;
  landFn = null;
  ending = false;
  armed = false;
  clearTimeout(armTimer);
  const pi = activePlayer(st);
  shown = pi;
  active = true;
  const p = st.players[pi];
  pick = { q: "", chip: null, team: null, sel: null };
  app.querySelector(".oo-card").classList.remove("typing");
  $("oo-meter").hidden = false;
  $("rail").hidden = false;
  $("oo-eyebrow").textContent = `Player ${pi + 1} of ${PLAYERS}`;
  paintTotal();
  paintPips();
  paintMarks(p.wrong.length, false);
  $("oo-main").innerHTML = `
    <div class="oo-who">
      <h2 class="oo-name" id="oo-name" tabindex="-1">${esc(nameOf(p.id))}</h2>
      <p class="oo-years">${esc(yearsOf(p.id))}</p>
    </div>
    <div id="oo-ctl"></div>`;
  paintCtl();
  const rail = $("rail");
  rail.classList.remove("miss");
  rail.querySelector(".slot").innerHTML = idleSlot(pi);
  rail.querySelector(".meter i").style.transform = `scaleX(${Math.max(0.02, railFrac(p))})`;
  stage.setTicker(tickerFor(nameOf(p.id)));
  stage.setClockText(`PLAYER ${pi + 1} OF ${PLAYERS}`);
  stage.idle();
  // a phone's keyboard would cover the name, so only focus the search where there is no touch keyboard
  if (coarse()) $("oo-name").focus({ preventScroll: true });
  else focusSearch();
}

function focusSearch() {
  const q = $("oo-q");
  if (q && !coarse()) q.focus({ preventScroll: true });
}

function lockedHTML(p) {
  const last = p.facts[p.facts.length - 1];
  const pts = playerScore(p);
  const cat = p.facts.map((f) => esc(labelOfT(f.t))).join(" + ");
  return `<div class="oo-locked">
    <div class="oo-locked-t"><span class="oo-k">Locked</span> ${cat}
      <span class="oo-locked-n">${esc(fitText(last.n))} · worth ${plural(pts, "point", "points")}</span></div>
    <button class="btn oo-take" id="oo-take" type="button">Take ${plural(pts, "point", "points")}</button>
  </div>`;
}

// The whole control area: locked row, search, chips, list, skip. Rebuilt when the number of locked facts changes.
function paintCtl() {
  const p = st.players[shown];
  const locked = p.facts.length;
  const maxed = locked === 1 && p.facts[0].n === 1;
  const lockedPart = locked ? lockedHTML(p) : "";
  const pickPart = maxed
    ? `<p class="oo-cap">Only he fits. It doesn't get rarer than that.</p>`
    : `${locked ? `<p class="oo-cap">Add a second fact to make it rarer. Players who fit both.</p>` : ""}
      <form class="oo-search" id="oo-form" role="search" autocomplete="off">
        <input id="oo-q" name="q" type="search" placeholder="Search facts: Bulls, 1990s, Duke, steals…" aria-label="Search facts"
          autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search">
      </form>
      <div class="oo-chips" id="oo-chips" role="group" aria-label="Kinds of fact"></div>
      <div id="oo-back"></div>
      <div id="oo-results"></div>`;
  const foot = locked ? "" : `<div class="oo-foot"><button class="pass oo-skip" id="oo-skip" type="button">Skip this player</button></div>`;
  $("oo-ctl").innerHTML = `${lockedPart}${pickPart}${foot}`;
  if (!maxed) wirePicker();
  const take_ = $("oo-take");
  if (take_) take_.onclick = onTake;
  const sk = $("oo-skip");
  if (sk) sk.onclick = onSkipTap;
}

function wirePicker() {
  const q = $("oo-q");
  q.value = pick.q;
  q.oninput = () => {
    if (landFn) flush();
    pick.q = q.value;
    pick.sel = null;
    renderResults();
  };
  // a phone's keyboard covers the bottom half: bring the name and search to the top so results stay visible
  q.onfocus = () => {
    if (!coarse()) return;
    const card = app.querySelector(".oo-card");
    if (card) card.classList.add("typing");
    setTimeout(() => {
      const who = app.querySelector(".oo-who");
      if (who && document.activeElement === q) who.scrollIntoView({ block: "start", behavior: "auto" });
    }, 300);
  };
  q.onkeydown = (e) => {
    if (e.key === "ArrowDown") {
      const first = document.querySelector("#oo-results .oo-row:not([disabled]), #oo-results .oo-team");
      if (first) { e.preventDefault(); first.focus(); }
    } else if (e.key === "Escape" && q.value) {
      q.value = "";
      pick.q = "";
      renderResults();
    }
  };
  $("oo-form").onsubmit = (e) => {
    e.preventDefault();
    const only = document.querySelectorAll("#oo-results .oo-row:not([disabled])");
    if (only.length === 1) only[0].click();
  };
  $("oo-chips").onclick = (e) => {
    const b = e.target.closest("button[data-chip]");
    if (!b) return;
    if (landFn) flush();
    pick.chip = pick.chip === b.dataset.chip ? null : b.dataset.chip;
    pick.team = null;
    pick.sel = null;
    renderChips();
    renderResults();
  };
  const res = $("oo-results");
  res.onclick = onResultsClick;
  res.onkeydown = onResultsKey;
  $("oo-back").onclick = (e) => {
    if (!e.target.closest("button")) return;
    pick.team = null;
    pick.sel = null;
    renderResults();
  };
  renderChips();
  renderResults();
}

function renderChips() {
  const el = $("oo-chips");
  if (!el) return;
  el.innerHTML = CHIPS.map((c) =>
    `<button class="oo-chip" type="button" data-chip="${c.id}" aria-pressed="${pick.chip === c.id}">${esc(c.label)}</button>`).join("");
}

// What the list holds right now: facts (never marked by truth or count) or the 30 teams.
function currentPool() {
  const p = st.players[shown];
  const lockedT = new Set(p.facts.map((f) => f.t));
  let pool = ordered.filter((f) => !lockedT.has(f.t));
  if (pick.chip === "teams" && pick.team) pool = pool.filter((f) => factsForTeam(pick.team, [f]).length);
  else if (pick.chip) pool = pool.filter((f) => factChips(f).includes(pick.chip));
  return pool;
}

function renderResults() {
  const el = $("oo-results");
  if (!el) return;
  const back = $("oo-back");
  back.innerHTML = pick.chip === "teams" && pick.team
    ? `<button class="oo-backrow" type="button"><span aria-hidden="true">‹</span> Teams<span class="oo-backteam">${esc(pick.team)}</span></button>` : "";
  const p = st.players[shown];
  // nothing searched or chosen yet: the kinds of fact, and what rarity is worth
  const blank = !pick.sel && !pick.chip && !pick.q.trim();
  $("oo-chips").classList.toggle("open", blank);
  if (blank) {
    el.innerHTML = `<p class="oo-blank">Pick a kind of fact, or search.</p>
      ${p.facts.length ? "" : `<ul class="oo-scale" aria-label="What a category is worth">${[1, 5, 25, 100].map((n) =>
    `<li><b>${basePoints(n)}</b><span>${n === 1 ? "only he fits" : `${n} fit`}</span></li>`).join("")}</ul>`}`;
    return;
  }
  if (pick.sel) {
    const f = pick.sel;
    el.innerHTML = `<div class="oo-slot" role="group" aria-label="Your pick">
      <p class="oo-slot-t"><span class="oo-k">Fact ${p.facts.length + 1}</span> ${factHTML(f)}</p>
      <div class="oo-slot-act">
        <button class="ghost oo-change" id="oo-change" type="button">Change</button>
        <button class="btn oo-lock" id="oo-lock" type="button">Lock it in</button>
      </div></div>`;
    $("oo-change").onclick = () => {
      if (landFn) flush();
      pick.sel = null;
      renderResults();
      const q = $("oo-q");
      if (q && !coarse()) q.focus({ preventScroll: true });
    };
    $("oo-lock").onclick = onLock;
    return;
  }
  if (pick.chip === "teams" && !pick.team && !pick.q.trim()) {
    el.innerHTML = `<ul class="oo-list oo-teams">${teams.map((t) =>
      `<li><button class="oo-team" type="button" data-team="${esc(t)}">${esc(t)}<span aria-hidden="true">›</span></button></li>`).join("")}</ul>`;
    return;
  }
  const hits = search(pick.q, currentPool());
  if (!hits.length) {
    el.innerHTML = `<p class="oo-empty">No fact like that. Try a team, decade, college or stat.</p>`;
    return;
  }
  const shownRows = hits.slice(0, ROW_CAP);
  el.innerHTML = `<ul class="oo-list" aria-label="Facts">${shownRows.map((f) => {
    const wrong = p.wrong.includes(f.t);
    return `<li><button class="oo-row${wrong ? " wrong" : ""}" type="button" data-i="${f.i}"${wrong ? " disabled" : ""}>`
      + `${wrong ? `<s>${factHTML(f)}</s><span class="sr-only"> (wrong, already tried)</span>` : factHTML(f)}</button></li>`;
  }).join("")}</ul>${hits.length > ROW_CAP ? `<p class="oo-more">Showing ${ROW_CAP} of ${hits.length}. Keep typing to narrow it down.</p>` : ""}`;
}

function onResultsClick(e) {
  if (!active) return;
  const tb = e.target.closest("button[data-team]");
  if (tb) {
    if (landFn) flush();
    pick.team = tb.dataset.team;
    renderResults();
    const first = document.querySelector("#oo-results .oo-row:not([disabled])");
    if (first && !coarse()) first.focus({ preventScroll: true });
    return;
  }
  const b = e.target.closest("button[data-i]");
  if (!b || b.disabled) return;
  if (landFn) flush();
  if (!active || ending) return;
  pick.sel = factByI.get(+b.dataset.i) || null;
  renderResults();
  const lock = $("oo-lock");
  if (lock) lock.focus({ preventScroll: true });
}

function onResultsKey(e) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  const rowsEl = [...document.querySelectorAll("#oo-results .oo-row:not([disabled]), #oo-results .oo-team")];
  const k = rowsEl.indexOf(document.activeElement);
  if (k < 0) return;
  e.preventDefault();
  if (e.key === "ArrowDown") { if (rowsEl[k + 1]) rowsEl[k + 1].focus(); }
  else if (k === 0) { const q = $("oo-q"); if (q) q.focus(); }
  else rowsEl[k - 1].focus();
}

// ---------------------------------------------------------------- reveals
// Spinning counts to land on; never the true one.
function reelNumbers(not) {
  const out = new Set();
  while (out.size < 10) {
    const v = Math.max(1, Math.round(Math.exp(Math.random() * Math.log(700))));
    if (v !== not) out.add(String(v));
  }
  return [...out];
}

function onLock() {
  if (!active || !pick.sel) return;
  if (ending) { flush(); return; }
  if (landFn) flush();
  const pi = activePlayer(st);
  const fact = pick.sel;
  const res = tryFact(st, fact, pidxOf(st.players[pi].id), facts);
  if (res.result === "repeat") {
    toast("Already tried that one");
    pick.sel = null;
    renderResults();
    return;
  }
  st = res.state;
  persist();
  const lock = $("oo-lock"), change = $("oo-change");
  if (lock) lock.disabled = true;
  if (change) change.disabled = true;
  const card = app.querySelector(".oo-card");
  if (card && card.classList.contains("typing")) { // back up to the scoreboard for the reveal
    card.classList.remove("typing");
    window.scrollTo({ top: 0, behavior: "auto" });
  }
  if (res.over) {
    ending = true;
    if (isDone(st) && current.live) recordHistory();
  }
  reveal(pi, res);
}

function reveal(pi, res) {
  const instant = reducedMotion();
  const ok = res.result === "true";
  const one = ok && res.n === 1;
  stage.reveal({
    reel: reelNumbers(res.n), final: !ok ? "NOPE" : one ? "ONE OF ONE" : `${res.n} FIT`,
    sub: !ok ? `-${PENALTY}` : `WORTH ${res.points}`, miss: !ok, instant,
    points: one ? 100 : ok ? res.points : 0,
  });
  const rail = $("rail");
  const land = () => {
    landing = null;
    landFn = null;
    if (!rail.isConnected || shown !== pi) return;
    const p = st.players[pi];
    if (ok) {
      railSet(rail, lockSlot(res, pi), false, railFrac(p));
    } else {
      paintMarks(p.wrong.length, true);
      railSet(rail, wrongSlot(res, pi), true, railFrac(p));
    }
    paintTotal();
    if (res.over) return showEnd(pi);
    pick.sel = null;
    if (ok) {
      pick = { q: "", chip: null, team: null, sel: null };
      paintCtl();
      const t = $("oo-take");
      if (t && !coarse()) t.focus({ preventScroll: true });
    } else {
      renderResults();
      focusSearch();
    }
  };
  if (instant) return land();
  landFn = land;
  landing = setTimeout(land, REEL_MS);
}

function onTake() {
  if (!active) return;
  if (ending) { flush(); return; }
  if (landFn) flush();
  const pi = activePlayer(st);
  const after = take(st);
  if (after === st) return;
  st = after;
  persist();
  ending = true;
  if (isDone(st) && current.live) recordHistory();
  const p = st.players[pi];
  const pts = playerScore(p);
  const n = p.facts[p.facts.length - 1].n;
  stage.reveal({
    reel: [], final: n === 1 ? "ONE OF ONE" : `${pts} PTS`, sub: n === 1 ? `${pts} PTS` : `${n} FIT`, miss: false,
    points: n === 1 ? 100 : pts, instant: true,
  });
  railSet($("rail"), `<span class="vchip good">Taken</span>
    <div class="main"><div class="t">${esc(fitText(n))}</div><div class="s">You took ${plural(pts, "point", "points")}</div></div>
    <div class="p" aria-hidden="true">${pts}<small>pts</small></div>`, false, pts / 100);
  paintTotal();
  showEnd(pi);
}

function onSkipTap() {
  if (!active) return;
  if (ending) { flush(); return; }
  const give = $("oo-skip");
  if (!armed) {
    armed = true;
    give.textContent = "Tap again to skip";
    give.dataset.armed = "1";
    armTimer = setTimeout(disarm, GIVE_UP_ARM_MS);
    return;
  }
  disarm();
  flush();
  const pi = activePlayer(st);
  st = skip(st);
  persist();
  ending = true;
  if (isDone(st) && current.live) recordHistory();
  stage.reveal({ reel: [], final: "SKIPPED", sub: "0 PTS", miss: true, instant: true });
  railSet($("rail"), `<span class="vchip">Skipped</span>
    <div class="main"><div class="t wrap">You skipped this player</div><div class="s">Worth 0</div></div>
    <div class="p low" aria-hidden="true">0<small>pts</small></div>`, true, null);
  paintTotal();
  showEnd(pi);
}

function disarm() {
  armed = false;
  clearTimeout(armTimer);
  armTimer = 0;
  const g = $("oo-skip");
  if (g) { g.textContent = "Skip this player"; g.removeAttribute("data-armed"); }
}

// ---------------------------------------------------------------- end of a player
function factsOf(p) {
  return p.facts.map((f) => factByT.get(f.t)).filter(Boolean);
}

function sameFacts(list, p) {
  return list.length === p.facts.length && list.every((f) => p.facts.some((x) => x.t === f.t));
}

function pointsLine(p) {
  const pts = playerScore(p);
  const w = p.wrong.length;
  if (!p.facts.length && w < MAX_WRONG) return `<b>0</b> points`;
  if (w >= MAX_WRONG) return `<b>0</b> points <span class="oo-pen">${MAX_WRONG} wrong facts</span>`;
  const base = basePointsOf(p);
  return `<b>${pts}</b> ${pts === 1 ? "point" : "points"}${w ? ` <span class="oo-pen">${base} − ${PENALTY * w} for ${plural(w, "wrong fact", "wrong facts")}</span>` : ""}`;
}

// What the finished player looked like: category, count, points, who else fits, the rarest we know.
function detailHTML(p, full) {
  const pidx = pidxOf(p.id);
  const list = factsOf(p);
  const name = nameOf(p.id);
  const n = p.facts.length ? p.facts[p.facts.length - 1].n : 0;
  const cat = p.facts.length ? p.facts.map((f) => esc(labelOfT(f.t))).join(" + ") : "No category";
  const count = !p.facts.length ? "" : n === 1 ? `Only ${esc(name)} fits.` : `He's one of ${n} who fit.`;
  let also = "";
  if (list.length === p.facts.length && n > 1) {
    const o = othersFitting(list, pidx, rows, 5);
    if (o.list.length) {
      also = `<p class="oo-also"><span class="oo-k">Also fit</span> ${o.list.map((i) => esc(rows[i][P.name])).join(", ")}${o.more ? ` and ${o.more} more` : ""}</p>`;
    }
  }
  let rare = "";
  if (full) {
    if (p.facts.length && n === 1) {
      rare = `<p class="oo-rare">That's as rare as it gets.</p>`;
    } else {
      const b = pidx >= 0 ? best(pidx, facts) : null;
      if (b) {
        const same = sameFacts(b.facts, p);
        rare = same
          ? `<p class="oo-rare">That's the rarest we found.</p>`
          : `<p class="oo-rare"><span class="oo-k">Rarest we found</span> ${esc(categoryText(b.facts))}
            <span class="oo-rare-n">${b.n === 1 ? `Only ${esc(name)} fits` : `One of ${b.n}`}</span></p>`;
      }
    }
  }
  return { cat, count, also, rare, points: pointsLine(p) };
}

function showEnd(pi) {
  const p = st.players[pi];
  const last = isDone(st);
  active = false;
  disarm();
  paintPips();
  const d = detailHTML(p, true);
  $("oo-ctl").innerHTML = `
    <div class="oo-end" id="oo-end">
      <p class="oo-endcat">${d.cat}</p>
      ${d.count ? `<p class="oo-count">${d.count}</p>` : ""}
      <p class="oo-endpts">${d.points}</p>
      ${d.also}${d.rare}
      <button class="btn oo-next" id="oo-next" type="button">${last ? "See results" : "Next player"}</button>
    </div>`;
  const next = $("oo-next");
  next.onclick = () => {
    if (landFn) flush();
    if (isDone(st)) paintFinal(false);
    else paintPlayer();
  };
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: "nearest", behavior: "auto" });
}

// ---------------------------------------------------------------- final panel
function playerResultHTML(p, i) {
  const n = p.facts.length ? p.facts[p.facts.length - 1].n : 0;
  const pts = playerScore(p);
  const out = p.wrong.length >= MAX_WRONG;
  const cat = p.facts.length ? p.facts.map((f) => esc(labelOfT(f.t))).join(" + ") : out ? "No category" : "Skipped";
  const bits = p.facts.length ? [n === 1 ? "Only him" : `One of ${n}`] : [];
  if (p.wrong.length && pts > 0) bits.push(`${basePointsOf(p)} − ${PENALTY * p.wrong.length}`);
  if (p.wrong.length && pts === 0) bits.push(plural(p.wrong.length, "wrong fact", "wrong facts"));
  return `<div class="oo-fb">
    <div class="oo-fb-h"><span class="oo-fb-n">${i + 1}</span><b>${esc(nameOf(p.id))}</b><span class="oo-fb-p">${pts}</span></div>
    <p class="oo-fb-q">${cat}</p>
    ${bits.length ? `<p class="oo-fb-c">${esc(bits.join(" · "))}</p>` : ""}</div>`;
}

function paintFinal(instant) {
  clearTimeout(landing);
  landing = null;
  landFn = null;
  clearTimeout(armTimer);
  armTimer = 0;
  armed = false;
  active = false;
  ending = false;
  shown = -1;
  const total = totalPoints(st);
  if (current.live) recordHistory();
  $("oo-meter").hidden = true;
  $("rail").hidden = true; // the panel carries the result; a second summary just repeats it
  $("oo-total").textContent = "";
  $("oo-eyebrow").textContent = current.dateText ? `${current.label} · ${current.dateText}` : current.label;
  $("oo-main").innerHTML = `
    <div class="oo-final">
      <div class="xo-result oo-res-top">
        <div class="total"><b>${total}</b><span class="oo-of">/ ${MAX_POINTS}</span></div>
        <p class="oo-verdict">${esc(verdict(total))}</p>
      </div>
      <div class="oo-boards">${st.players.map(playerResultHTML).join("")}</div>
      <div class="scout-actions"><button class="btn" id="share" type="button">Share result</button>
        <a class="ghost" href="#archive">Archive</a><a class="ghost" href="../">All games</a></div>
      <div class="hint next" id="hint">${current.live ? `Next players in ${untilMidnight()}` : ""}</div>
    </div>`;
  $("share").onclick = doShare;
  stage.setTicker(current.kind === "pre" ? `${NAME} · Preseason ${current.n}` : `${NAME} #${current.n}`);
  stage.setClockText("FINAL");
  stage.reveal({
    reel: [], final: total === MAX_POINTS ? "ONE OF ONE" : `${total} PTS`, sub: verdict(total).toUpperCase(),
    points: total >= 300 ? 100 : 40, miss: total < 100, instant: instant || reducedMotion(),
  });
  if (!instant) $("share").focus({ preventScroll: true });
}

async function doShare() {
  const text = shareText({ label: current.label, state: st, url: SITE_URL });
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); toast("Copied to clipboard"); }
  } catch { /* cancelled */ }
}

// ---------------------------------------------------------------- archive / how / stats
const daysShort = (n) => dateForDay(n).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

function archiveRow(p) {
  const list = puzzleFor(p.kind, p.n, data);
  const raw = load(p.storageKey, null);
  const s = list ? sanitizeState(raw, list) : newState([]);
  const status = oneStatus(s);
  let res;
  if (list && isDone(s)) res = `<span class="res ${totalPoints(s) < 100 ? "miss" : "done"}">${totalPoints(s)} pts</span>`;
  else if (status.button === "Play") res = `<span class="res play">Play <span aria-hidden="true">→</span></span>`;
  else res = `<span class="res play">${esc(status.pill)}</span>`;
  const mid = p.kind === "pre" ? "Preseason" : daysShort(p.n);
  const href = p.kind === "pre" ? `#p/${p.n}` : `#d/${p.n}`;
  return `<a class="arow" href="${href}"><span class="num">${p.kind === "pre" ? "P" : "#"}${p.n}</span><span class="when">${mid}</span>${res}</a>`;
}

function renderArchive() {
  teardown();
  setNav("archive");
  $("puzzle-tag").textContent = `#${today}`;
  const past = archiveDays(today);
  const pastHTML = past.length
    ? `<div class="alist">${past.map((n) => archiveRow(makePuzzle("day", n))).join("")}</div>`
    : `<p class="muted">Your first past day arrives tomorrow.</p>`;
  const pre = data.preseason || [];
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">Archive</p>
      <h2>Past days</h2>
      ${pastHTML}
    </section>
    <section class="card">
      <h2>Preseason</h2>
      <p class="muted">${pre.length} extra sets of players to play any time. They never count toward your streak or stats.</p>
      <div class="alist">${pre.map((_, k) => archiveRow(makePuzzle("pre", k + 1))).join("")}</div>
    </section>`;
}

function renderHow() {
  teardown();
  setNav("how");
  $("puzzle-tag").textContent = `#${today}`;
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">How to play</p>
      <h2>You get the player. You make the category.</h2>
      <ul class="how-list">
        <li><b>Five players a day.</b> Each one is shown, with his years in the league. Your job is to describe him with a category he fits.</li>
        <li><b>One or two facts.</b> Pick a fact from the list, like a team, a college or a stat, and lock it in. Add a second fact and the category is every player who fits both.</li>
        <li><b>Fewer players fit, more points.</b> A category only he fits is worth 100. Five players fit is 77, 25 is 53, 100 is 33. The list never tells you which facts are true, so what you know about him is the game.</li>
        <li><b>Lock one, then decide.</b> After your first fact is locked you see how many players fit and what it's worth. Take the points, or push for something rarer with a second fact.</li>
        <li><b>A wrong fact costs ${PENALTY}.</b> It stays crossed out in the list. Three wrong facts on one player and he's worth 0.</li>
        <li><b>No clock.</b> Take as long as you like. You can skip a player before locking anything in, and he's worth 0.</li>
        <li><b>NBA seasons only.</b> Counts cover the NBA, with no ABA years. "Drafted by" counts the team that made the pick, not where the player ended up.</li>
        <li><b>Only facts in our list count.</b> Search it or browse by team, decade, draft, college, award, season stat and career.</li>
        <li><b>Out of 500.</b> End of the bench under 100, Sixth man to 199, Starter to 299, All-Star to 399, MVP to 499, and 500 is One of one.</li>
      </ul>
      <p class="muted">Five new players arrive every day at local midnight.</p>
      <div class="row" style="margin-top:8px"><button class="btn" id="back" type="button">Back to today</button></div>
    </section>`;
  $("back").onclick = () => navigate("");
}

function renderStats() {
  teardown();
  setNav("stats");
  $("puzzle-tag").textContent = `#${today}`;
  const s = summarizeOne(load("history", {}) || {}, today);
  const max = Math.max(1, ...s.dist);
  const bars = BANDS.map((b, i) => {
    const v = s.dist[i];
    const scale = v ? Math.max(0.04, v / max) : 0;
    return `<div class="drow"><span class="sr-only">${b} points: ${plural(v, "game", "games")}</span><span class="k" aria-hidden="true">${b}</span><span class="track" aria-hidden="true"><span class="bar" style="transform:scaleX(${scale})"></span></span><b aria-hidden="true">${v}</b></div>`;
  }).join("");
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">Your stats · this device</p>
      <div class="stats oo-stats-grid">
        <div class="stat"><b>${s.played}</b><span>Played</span></div>
        <div class="stat"><b>${s.played ? s.avg : "–"}</b><span>Average</span></div>
        <div class="stat"><b>${s.played ? s.best : "–"}</b><span>Best</span></div>
        <div class="stat"><b>${s.perfect}</b><span>Perfect days</span></div>
        <div class="stat"><b>${s.streak}</b><span>Streak</span></div>
        <div class="stat"><b>${s.maxStreak}</b><span>Max streak</span></div>
      </div>
      <h2 style="margin-top:22px">Points per day</h2>
      ${s.played ? `<div class="dist oo-dist">${bars}</div>`
        : `<p class="muted">No games yet. Finish today's five players and your stats start here.</p>`}
      <div class="row" style="margin-top:20px"><button class="btn" id="back" type="button">Back to today</button></div>
    </section>`;
  $("back").onclick = () => navigate("");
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
  if (m && +m[1] >= 1 && +m[1] <= data.preseason.length) {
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
    const [pl, prompts, one] = await Promise.all([get("players.json"), get("prompts.json"), get("one.json")]);
    data = one;
    rows = pl;
    byId = new Map(pl.map((p, i) => [p[P.id], i]));
    facts = usableFacts(prompts);
    ordered = orderFacts(facts);
    factByT = new Map(facts.map((f) => [f.t, f]));
    factByI = new Map(facts.map((f) => [f.i, f]));
    teams = teamNames(facts);
  } catch {
    app.innerHTML = `<section class="card"><h2>Couldn't load the players</h2><p>Check your connection and refresh.</p></section>`;
    return;
  }
  const hashFor = { play: "", archive: "#archive", how: "#how", stats: "#stats" };
  document.querySelectorAll(".nav button").forEach((b) => (b.onclick = () => navigate(hashFor[b.dataset.view])));
  window.addEventListener("hashchange", route);
  route();
}

boot();
