import { buildIndex, resolve } from "./match.js";
import { localDayNumber, dateForDay, archiveDays } from "./daily.js";
import { createStage, REEL_MS } from "./jumbotron.js";
import {
  BOARDS, FIVE, STRIKES, POINTS, MAX_POINTS, SITE_URL, BANDS, puzzleFor, newState, sanitizeState, boardOver, activeBoard,
  isDone, boardPoints, totalPoints, guess, pass, verdict, startingStatus, shareText, summarizeStarting,
} from "./startingcore.js";

const KEY = "deepbench:starting:v1";
const app = document.getElementById("app");
const GIVE_UP_ARM_MS = 3000;
const STAGGER_MS = 120;
const NAME = "Starting Five";

// players.json rows: [name, fame, from, to, id]
const P = { name: 0, from: 2, to: 3, id: 4 };

let byId = new Map(), rindex = null, data = null;
let today = 1;
// The game on screen: {kind:"day"|"pre", n, label, dateText, storageKey, live}
let current = null;
let puz = null; // five boards: [{text, ids}]
let st = null; // the core state
let stage = null;
let landing = null; // pending timeout that lands a reveal
let landFn = null;
let active = false; // a board in play is on screen
let ending = false; // the last guess ended the board; its reveal may still be pending
let shown = -1; // index of the board on screen
let armTimer = 0;
let armed = false;
let restTimers = [];

const nameOf = (id) => (byId.get(id) || [])[P.name] || "Unknown player";
const yearsOf = (id) => {
  const r = byId.get(id);
  if (!r) return "";
  return r[P.from] === r[P.to] ? `${r[P.from]}` : `${r[P.from]}–${r[P.to]}`;
};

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
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const $ = (id) => document.getElementById(id);

// "(incl. …)" notes stay as written, set smaller and muted.
const promptHTML = (t) => esc(t).replace(/\(([^)]*)\)/g, '<span class="sf-incl">($1)</span>');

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
  restTimers.forEach(clearTimeout);
  restTimers = [];
}

window.addEventListener("pagehide", () => { if (active) persist(); });

// A newer guess (or Next) must not wait for the previous reveal.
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
  puz = puzzleFor(current.kind, current.n, data);
  if (puz) st = sanitizeState(load(current.storageKey, null), puz);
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

function idleSlot(bi) {
  const b = st.boards[bi];
  return `<span class="vchip">Board ${bi + 1}</span>
    <div class="main"><div class="t">Name the five, most famous first</div>
    <div class="s">${STRIKES - b.misses.length === 1 ? "One strike left" : `${STRIKES} strikes and the board's over`}</div></div>
    <div class="p" aria-hidden="true">${b.found.length}<small>of ${FIVE}</small></div>`;
}

function setRailIdle(bi) {
  const rail = $("rail");
  const b = st.boards[bi];
  railSet(rail, idleSlot(bi), false, b.found.length / FIVE);
}

function hitSlot(res, bi) {
  const b = st.boards[bi];
  return `<span class="vchip good">No. ${res.rank}</span>
    <div class="main"><div class="t">${esc(nameOf(res.id))}</div><div class="s">${esc(yearsOf(res.id))} · +${res.points} points</div></div>
    <div class="p" aria-hidden="true">+${res.points}<small>board ${boardPoints(b)}</small></div>`;
}

function strikeSlot(res, bi) {
  const b = st.boards[bi];
  const name = esc(nameOf(res.id));
  const t = res.result === "close" ? `${name} fits, but he's No. ${res.rank}` : `${name} doesn't fit`;
  const s = res.over ? "Third strike" : `Strike ${b.misses.length} of ${STRIKES}`;
  return `<span class="vchip miss">${res.result === "close" ? "Close" : "No good"}</span>
    <div class="main"><div class="t wrap">${t}</div><div class="s">${s}</div></div>
    <div class="p low" aria-hidden="true">${b.misses.length}<small>of ${STRIKES}</small></div>`;
}

// ---------------------------------------------------------------- shell
function renderShell() {
  app.innerHTML = `
    <section class="card xo-card sf-card court">
     <div class="court-l">
      <div class="sf-top">
        <p class="eyebrow" id="sf-eyebrow" style="margin:0"></p>
        <span class="sf-total" id="sf-total"></span>
      </div>
      ${archiveNote()}
      <div class="sf-meter" id="sf-meter">
        <div class="pips" id="sf-pips"></div>
        <div class="sf-strikes" id="sf-strikes" role="img"></div>
      </div>
      <div class="arena" aria-hidden="true"><canvas width="240" height="72"></canvas></div>
      <div class="rail" id="rail" aria-live="polite">
        <div class="slot"></div>
        <div class="meter"><i></i></div>
      </div>
     </div>
     <div class="court-r">
      <div id="sf-main"></div>
     </div>
    </section>`;
  stage = createStage(app.querySelector(".arena canvas"), { reduceMotion: reducedMotion() });
}

function render() {
  teardown();
  setNav(current.live ? "play" : "archive");
  loadState();
  if (!puz) {
    app.innerHTML = `<section class="card"><h2>Couldn't load this game</h2><p>Refresh and try again.</p></section>`;
    return;
  }
  renderShell();
  if (isDone(st)) return paintFinal(true);
  paintBoard();
}

const tickerFor = (text) => (current.kind === "pre"
  ? `${NAME} · Preseason ${current.n} · ${text}` : `${NAME} #${current.n} · ${text}`);

// ---------------------------------------------------------------- header: pips, strikes, total
function paintTotal() {
  const el = $("sf-total");
  if (!el) return;
  const t = totalPoints(st);
  el.innerHTML = `Total <b>${t}</b>`;
  el.setAttribute("aria-label", `Total ${plural(t, "point", "points")}`);
}

function paintPips() {
  const el = $("sf-pips");
  el.setAttribute("aria-label", `Board ${shown + 1} of ${BOARDS}`);
  el.innerHTML = st.boards.map((b, i) => `<span class="pip${boardOver(b) ? " done" : i === shown ? " on" : ""}"></span>`).join("");
}

function strikesHTML(n) {
  const x = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 5l14 14M19 5L5 19" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round"/></svg>`;
  return Array.from({ length: STRIKES }, (_, i) => `<span class="sf-x${i < n ? " on" : ""}">${x}</span>`).join("")
    + `<span class="sr-only">${plural(n, "strike", "strikes")}</span>`;
}

function paintStrikes(n, animate) {
  const el = $("sf-strikes");
  if (!el) return;
  if (!animate) {
    el.innerHTML = strikesHTML(n);
  } else {
    el.querySelectorAll(".sf-x").forEach((x, i) => x.classList.toggle("on", i < n));
    el.querySelector(".sr-only").textContent = plural(n, "strike", "strikes");
  }
  el.setAttribute("aria-label", plural(n, "strike", "strikes"));
}

// ---------------------------------------------------------------- board
function slotHTML(b, k) {
  const id = b.top[k];
  const found = b.found.includes(id);
  const sr = found ? `Number ${k + 1}, ${nameOf(id)}, ${POINTS[k]} points` : `Number ${k + 1}, hidden, worth ${POINTS[k]}`;
  return `<li class="sf-slot${found ? " open found" : ""}" data-k="${k}">
    <div class="sf-flip">
      <div class="sf-face sf-hide" aria-hidden="true"><span class="sf-n">${k + 1}</span><span class="sf-dash">— — —</span><span class="sf-pts">${POINTS[k]}</span></div>
      <div class="sf-face sf-show" aria-hidden="true">${found ? frontHTML(id, k, true) : ""}</div>
    </div>
    <span class="sr-only">${esc(sr)}</span></li>`;
}

function frontHTML(id, k, got) {
  return `<span class="sf-n">${k + 1}</span><span class="sf-nm"><b>${esc(nameOf(id))}</b><i>${esc(yearsOf(id))}</i></span><span class="sf-pts">${got ? `+${POINTS[k]}` : "0"}</span>`;
}

// Flip slot k open. kind: "found" or "missed".
function openSlot(k, kind, delay = 0) {
  const li = document.querySelector(`#sf-slots .sf-slot[data-k="${k}"]`);
  if (!li || li.classList.contains("open")) return;
  const b = st.boards[shown];
  const id = b.top[k];
  li.querySelector(".sf-show").innerHTML = frontHTML(id, k, kind === "found");
  li.querySelector(".sr-only").textContent = kind === "found"
    ? `Number ${k + 1}, ${nameOf(id)}, ${POINTS[k]} points`
    : `Number ${k + 1}, ${nameOf(id)}, not found`;
  li.style.setProperty("--d", `${delay}ms`);
  li.classList.add("open", kind);
}

function paintBoard() {
  clearTimeout(landing);
  landing = null;
  landFn = null;
  ending = false;
  armed = false;
  clearTimeout(armTimer);
  const bi = activeBoard(st);
  shown = bi;
  active = true;
  const b = st.boards[bi];
  $("sf-meter").hidden = false;
  $("rail").hidden = false;
  $("sf-eyebrow").textContent = `Board ${bi + 1} of ${BOARDS}`;
  paintTotal();
  paintPips();
  paintStrikes(b.misses.length, false);
  $("sf-main").innerHTML = `
    <div class="sf-q">
      <p class="prompt-lead">Name the five most famous players who…</p>
      <p class="prompt-text sf-qt">${promptHTML(b.q)}</p>
    </div>
    <ol class="sf-slots" id="sf-slots" aria-label="The five names, most famous first">${b.top.map((_, k) => slotHTML(b, k)).join("")}</ol>
    <div id="sf-ctl">${formHTML()}</div>`;
  wireForm();
  const rail = $("rail");
  rail.classList.remove("miss");
  rail.querySelector(".slot").innerHTML = idleSlot(bi);
  rail.querySelector(".meter i").style.transform = `scaleX(${Math.max(0.02, b.found.length / FIVE)})`;
  stage.setTicker(tickerFor(b.q));
  stage.setClockText(`BOARD ${bi + 1} OF ${BOARDS}`);
  stage.idle();
  const inp = $("guess");
  if (inp) inp.focus({ preventScroll: true });
}

function formHTML() {
  return `<form class="answer sf-form" id="form" autocomplete="off">
      <input id="guess" name="guess" type="text" placeholder="Type a player's name" aria-label="Player name"
        autocapitalize="words" autocorrect="off" spellcheck="false" enterkeyhint="go">
      <button class="btn" type="submit">Guess</button>
    </form>
    <div class="sf-foot">
      <div class="hint" id="hint"></div>
      <button class="pass sf-give" id="give" type="button">Give up this board</button>
    </div>`;
}

function wireForm() {
  const input = $("guess");
  $("form").onsubmit = onGuess;
  input.oninput = () => setHint("");
  const give = $("give");
  give.onclick = () => {
    if (!active) return;
    if (ending) { flush(); return; }
    if (!armed) {
      armed = true;
      give.textContent = "Tap again to give up";
      give.dataset.armed = "1";
      armTimer = setTimeout(disarm, GIVE_UP_ARM_MS);
      return;
    }
    disarm();
    flush();
    onGiveUp();
  };
}

function disarm() {
  armed = false;
  clearTimeout(armTimer);
  armTimer = 0;
  const g = $("give");
  if (g) { g.textContent = "Give up this board"; g.removeAttribute("data-armed"); }
}

function setHint(msg) {
  const h = $("hint");
  if (h) h.textContent = msg;
}

// ---------------------------------------------------------------- guessing
// Ten other famous names to spin through: past the top five, never one that shares a name with an unrevealed answer.
function reelFor(bi, finalName) {
  const b = st.boards[bi];
  const hide = new Set(b.top.filter((id) => !b.found.includes(id)).map(nameOf));
  hide.add(finalName);
  const pool = puz[bi].ids.slice(FIVE).filter((id) => !b.top.includes(id)).map(nameOf).filter((n) => !hide.has(n)).slice(0, 40);
  const out = [];
  for (let i = 0; i < 10 && pool.length; i++) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0].toUpperCase());
  return out;
}

function onGuess(e) {
  e.preventDefault();
  if (!active) return;
  if (ending) { flush(); return; }
  const input = $("guess");
  const text = input.value.trim();
  if (!text) return setHint("Type a player's name.");
  const r = resolve(rindex, text);
  if (!r.ids.length) {
    setHint(r.how === "ambiguous"
      ? "More than one player goes by that. Add a first name."
      : "Can't find an NBA player by that name. Check the spelling.");
    input.select();
    return;
  }
  if (landFn) flush();
  disarm();
  const bi = activeBoard(st);
  const res = guess(st, puz, r.ids);
  if (res.result === "repeat") {
    toast("Already guessed");
    input.select();
    return;
  }
  st = res.state;
  persist();
  setHint("");
  input.value = "";
  input.focus({ preventScroll: true });
  if (res.over) {
    ending = true;
    if (isDone(st) && current.live) recordHistory();
  }
  reveal(bi, res);
}

function reveal(bi, res) {
  const instant = reducedMotion();
  const name = nameOf(res.id);
  const hit = res.result === "hit";
  const sub = hit ? `NO. ${res.rank} · +${res.points}`
    : res.result === "close" ? `GOOD, BUT NO. ${res.rank}` : "NO GOOD";
  stage.reveal({
    reel: reelFor(bi, name), final: name, sub, miss: !hit, instant,
    points: hit ? 30 + res.points : 0,
  });
  const rail = $("rail");
  const land = () => {
    landing = null;
    landFn = null;
    if (!rail.isConnected || shown !== bi) return;
    const b = st.boards[bi];
    if (hit) {
      openSlot(res.rank - 1, "found");
      railSet(rail, hitSlot(res, bi), false, b.found.length / FIVE);
    } else {
      paintStrikes(b.misses.length, true);
      railSet(rail, strikeSlot(res, bi), true, b.found.length / FIVE);
    }
    paintTotal();
    if (res.over) showEnd(bi, false, instant);
  };
  if (instant) return land();
  landFn = land;
  landing = setTimeout(land, REEL_MS);
}

function onGiveUp() {
  if (!active || ending) return;
  const bi = activeBoard(st);
  st = pass(st);
  persist();
  ending = true;
  if (isDone(st) && current.live) recordHistory();
  stage.reveal({ reel: [], final: "BOARD OVER", sub: "GAVE UP", miss: true, instant: true });
  const b = st.boards[bi];
  railSet($("rail"), `<span class="vchip">Passed</span>
    <div class="main"><div class="t wrap">You gave up this board</div><div class="s">${plural(b.found.length, "name", "names")} found</div></div>
    <div class="p" aria-hidden="true">${b.found.length}<small>of ${FIVE}</small></div>`, true, b.found.length / FIVE);
  showEnd(bi, true, reducedMotion());
}

// ---------------------------------------------------------------- end of a board
function showEnd(bi, gaveUp, instant) {
  const b = st.boards[bi];
  const last = isDone(st);
  active = false;
  disarm();
  paintPips();
  const missed = b.top.map((_, k) => k).filter((k) => !b.found.includes(b.top[k]));
  missed.forEach((k, n) => openSlot(k, "missed", instant ? 0 : n * STAGGER_MS));
  const pts = boardPoints(b);
  const close = b.misses.filter((m) => m.rank > 0);
  const chips = close.length
    ? `<div class="sf-close"><p class="eyebrow">Close, but not top five</p>
        <ul class="sf-chips">${close.map((m) => `<li class="sf-chip">${esc(nameOf(m.id))} <b>No. ${m.rank}</b></li>`).join("")}</ul></div>`
    : "";
  $("sf-ctl").innerHTML = `
    <div class="sf-end" id="sf-end">
      <p class="sf-sum"><b>${b.found.length} of ${FIVE}</b> · ${plural(pts, "point", "points")}</p>
      ${chips}
      <button class="btn sf-next" id="next" type="button">${last ? "See results" : "Next board"}</button>
    </div>`;
  const next = $("next");
  next.onclick = () => {
    if (landFn) flush();
    if (isDone(st)) paintFinal(false);
    else paintBoard();
  };
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: "nearest", behavior: "auto" });
}

// ---------------------------------------------------------------- final panel
function boardResultHTML(b, i) {
  const items = b.top.map((id, k) => {
    const f = b.found.includes(id);
    return `<li class="${f ? "found" : "missed"}"><span class="sf-n">${k + 1}</span><b>${esc(nameOf(id))}</b>
      <span class="sr-only">${f ? "found" : "missed"}</span><span class="sf-pts" aria-hidden="true">${f ? `+${POINTS[k]}` : "0"}</span></li>`;
  }).join("");
  return `<div class="sf-fb">
    <div class="sf-fb-h"><span class="sf-fb-n">Board ${i + 1}</span><span class="sf-fb-p">${boardPoints(b)}</span></div>
    <p class="sf-fb-q">${promptHTML(b.q)}</p>
    <ol class="sf-fb-list">${items}</ol></div>`;
}

function paintFinal(instant) {
  teardownTimersOnly();
  active = false;
  ending = false;
  shown = -1;
  const total = totalPoints(st);
  if (current.live) recordHistory();
  $("sf-meter").hidden = true;
  $("rail").hidden = true; // the panel carries the result; a second summary just repeats it
  $("sf-total").textContent = "";
  $("sf-eyebrow").textContent = current.dateText ? `${current.label} · ${current.dateText}` : current.label;
  $("sf-main").innerHTML = `
    <div class="sf-final">
      <div class="xo-result sf-res-top">
        <div class="total"><b>${total}</b><span class="sf-of">/ ${MAX_POINTS}</span></div>
        <p class="sf-verdict">${esc(verdict(total))}</p>
      </div>
      <div class="sf-boards">${st.boards.map(boardResultHTML).join("")}</div>
      <div class="scout-actions"><button class="btn" id="share" type="button">Share result</button>
        <a class="ghost" href="#archive">Archive</a><a class="ghost" href="../">All games</a></div>
      <div class="hint next" id="hint">${current.live ? `Next boards in ${untilMidnight()}` : ""}</div>
    </div>`;
  $("share").onclick = doShare;
  stage.setTicker(current.kind === "pre" ? `${NAME} · Preseason ${current.n}` : `${NAME} #${current.n}`);
  stage.setClockText("FINAL");
  stage.reveal({
    reel: [], final: `${total} PTS`, sub: verdict(total).toUpperCase(), points: total >= 400 ? 100 : 40, miss: total < 150,
    instant: instant || reducedMotion(),
  });
  if (!instant) $("share").focus({ preventScroll: true });
}

// paintFinal runs inside the live shell: clear pending reveal timers without touching the stage.
function teardownTimersOnly() {
  clearTimeout(landing);
  landing = null;
  landFn = null;
  clearTimeout(armTimer);
  armTimer = 0;
  armed = false;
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
  const status = startingStatus(s);
  let res;
  if (list && isDone(s)) res = `<span class="res ${totalPoints(s) < 150 ? "miss" : "done"}">${totalPoints(s)} pts</span>`;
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
      <p class="muted">${pre.length} extra sets of boards to play any time. They never count toward your streak or stats.</p>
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
      <h2>Name the five most famous players who fit.</h2>
      <ul class="how-list">
        <li><b>Five boards, five names each.</b> Every board gives you a prompt, like a team or a college. Five players are hiding behind it, ranked most famous first.</li>
        <li><b>Most famous first.</b> The five slots are worth 30, 25, 20, 15 and 10 points. Name the top player and you bank 30.</li>
        <li><b>Three strikes per board.</b> A name that doesn't fit costs a strike. So does a right name outside the top five, but it tells you his rank on the list.</li>
        <li><b>Misspellings and unknown names are free.</b> If the game can't find a player by that name, or you try someone you already guessed, nothing is lost.</li>
        <li><b>No clock.</b> Take as long as you like. You can give up a board any time, and the rest of it is revealed.</li>
        <li><b>"Famous" is measured.</b> It means how often people look the player up on Wikipedia (a typical day over two months), weighted by his career, so both all-time greats and current stars rank high.</li>
        <li><b>The lists are ours to argue with.</b> Fame is a count, not a verdict, and some orders will make you shout.</li>
        <li><b>"Draft" prompts</b> count the team that made the pick, not where the player ended up.</li>
        <li><b>NBA seasons only.</b> Years in the ABA don't count toward a team or a decade.</li>
        <li><b>Out of 500.</b> End of the bench under 150, Sixth man to 279, Starter to 399, All-Star to 499, and a Perfect game is all 500.</li>
      </ul>
      <p class="muted">Five new boards arrive every day at local midnight.</p>
      <div class="row" style="margin-top:8px"><button class="btn" id="back" type="button">Back to today</button></div>
    </section>`;
  $("back").onclick = () => navigate("");
}

function renderStats() {
  teardown();
  setNav("stats");
  $("puzzle-tag").textContent = `#${today}`;
  const s = summarizeStarting(load("history", {}) || {}, today);
  const max = Math.max(1, ...s.dist);
  const bars = BANDS.map((b, i) => {
    const v = s.dist[i];
    const scale = v ? Math.max(0.04, v / max) : 0;
    return `<div class="drow"><span class="sr-only">${b} points: ${plural(v, "game", "games")}</span><span class="k" aria-hidden="true">${b}</span><span class="track" aria-hidden="true"><span class="bar" style="transform:scaleX(${scale})"></span></span><b aria-hidden="true">${v}</b></div>`;
  }).join("");
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">Your stats · this device</p>
      <div class="stats sf-stats-grid">
        <div class="stat"><b>${s.played}</b><span>Played</span></div>
        <div class="stat"><b>${s.played ? s.avg : "–"}</b><span>Average</span></div>
        <div class="stat"><b>${s.played ? s.best : "–"}</b><span>Best</span></div>
        <div class="stat"><b>${s.perfect}</b><span>Perfect games</span></div>
        <div class="stat"><b>${s.streak}</b><span>Streak</span></div>
        <div class="stat"><b>${s.maxStreak}</b><span>Max streak</span></div>
      </div>
      <h2 style="margin-top:22px">Points per game</h2>
      ${s.played ? `<div class="dist sf-dist">${bars}</div>`
        : `<p class="muted">No games yet. Finish today's five boards and your stats start here.</p>`}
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
    const [pl, sf] = await Promise.all([get("players.json"), get("starting.json")]);
    data = sf;
    byId = new Map(pl.map((p) => [p[P.id], p]));
    rindex = buildIndex(pl.map((p) => ({ id: p[P.id], name: p[P.name] })));
  } catch {
    app.innerHTML = `<section class="card"><h2>Couldn't load the boards</h2><p>Check your connection and refresh.</p></section>`;
    return;
  }
  const hashFor = { play: "", archive: "#archive", how: "#how", stats: "#stats" };
  document.querySelectorAll(".nav button").forEach((b) => (b.onclick = () => navigate(hashFor[b.dataset.view])));
  window.addEventListener("hashchange", route);
  route();
}

boot();
