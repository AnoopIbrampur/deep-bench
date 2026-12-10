import { localDayNumber, dateForDay, archiveDays } from "./daily.js";
import { createStage, REEL_MS } from "./jumbotron.js";
import { R, nameParts } from "./crossovercore.js";
import {
  MISTAKES, GROUPS, SITE_URL, boardFor, allIds, apply, newState, summarize, sanitizeState,
  reshuffle, stageLabel, shareText, summarizeSquads, HINTS, nextHint, useHint, hintsLeft, hintView,
} from "./squadscore.js";

const KEY = "deepbench:squads:v1";
const app = document.getElementById("app");

let players = [], byId = new Map(), schedule = null;
let today = 1;
// The board on screen: {kind:"day"|"pre", n, label, dateText, storageKey, live}
let current = null;
let board = null; // {groups, order}
let st = null; // {started, order, found, guesses, done, won}
let selected = new Set(); // ids of the selected tiles
let shown = new Set(); // criterion indexes of every band on screen (found, plus revealed misses after a loss)
let stage = null;
let landing = null; // pending timeout that lands the verdict with the board
let landFn = null;
let active = false; // a play screen with a running game is on screen
let revealed = false;
let railMode = "idle"; // "idle" | "verdict"
let restTimers = [];

const nameOf = (id) => (byId.get(id) || [])[R.name] ?? "";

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
  save(current.storageKey, { started: true, order: st.order, found: st.found, guesses: st.guesses, hints: st.hints || [], done: st.done, won: st.won });
}

// Every route/render starts from here so timers and stages never stack.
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
  revealed = false;
  selected = new Set();
  shown = new Set();
  railMode = "idle";
}

window.addEventListener("pagehide", () => { if (active) persist(); });

// ---------------------------------------------------------------- puzzle
function makePuzzle(kind, n) {
  if (kind === "pre") return { kind, n, label: `Squads · Preseason ${n}`, dateText: "", storageKey: `pre:${n}`, live: false };
  const dt = dateForDay(n).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  return { kind, n, label: `Squads #${n}`, dateText: dt, storageKey: `day:${n}`, live: n === today };
}

function setCurrent(p) {
  current = p;
  document.getElementById("puzzle-tag").textContent = p.kind === "pre" ? `Preseason ${p.n}` : `#${p.n}`;
}

function loadState() {
  board = boardFor(current.kind, current.n, schedule);
  if (board) st = sanitizeState(load(current.storageKey, null), board);
}

function archiveNote() {
  return current.live ? "" : `<p class="archive-note"><span class="pill">Archive</span> Doesn't count toward your streak or stats.</p>`;
}

// A game is only created on the first interaction, never by looking at the board.
function ensureStarted() {
  if (st.started) return;
  st.started = true;
  persist();
}

const groupByCi = (ci) => board.groups.find((g) => g.ci === ci);
// Ids lit by a second hint on a group that is still unfound.
const litIds = () => new Set(hintView(st, board).flatMap((h) => h.ids));
const remainingIds = () => {
  const gone = new Set();
  for (const ci of shown) for (const id of groupByCi(ci).ids) gone.add(id);
  return st.order.filter((id) => !gone.has(id));
};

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
  const s = summarize(st);
  const k = selected.size;
  const t = k === GROUPS ? "Ready to submit" : k ? `${k} of ${GROUPS} selected` : "Pick four players with a link";
  const sub = s.found ? `${plural(GROUPS - s.found, "group", "groups")} to go` : "Every player fits exactly one group";
  return `<span class="vchip">Board</span>
    <div class="main"><div class="t">${esc(t)}</div><div class="s">${esc(sub)}</div></div>
    <div class="p" aria-hidden="true">${s.found}<small>of ${GROUPS}</small></div>`;
}

// Selection changes update the idle text in place; coming back from a verdict crossfades once.
function railIdle() {
  const rail = document.getElementById("rail");
  if (!rail || st.done) return;
  const s = summarize(st);
  if (railMode === "idle") {
    const slot = rail.querySelector(".slot:not(.out)");
    if (slot) slot.innerHTML = idleSlot();
    rail.querySelector(".meter i").style.transform = `scaleX(${Math.max(0.02, s.found / GROUPS)})`;
  } else {
    railSet(rail, idleSlot(), false, s.found / GROUPS);
    railMode = "idle";
  }
}

function foundSlot(g, s) {
  return `<span class="vchip good">Level ${g.level}</span>
    <div class="main"><div class="t">${esc(g.label)}</div><div class="s">${esc(g.ids.map((id) => nameOf(id)).join(", "))}</div></div>
    <div class="p" aria-hidden="true">${s.found}<small>of ${GROUPS}</small></div>`;
}

function wrongSlot(oneAway, s) {
  return `<span class="vchip miss">${oneAway ? "One away" : "No good"}</span>
    <div class="main"><div class="t">${oneAway ? "One away…" : "Not a group"}</div>
    <div class="s">${oneAway ? "Three of those four share a link. " : ""}${plural(s.left, "mistake", "mistakes")} left</div></div>
    <div class="p low" aria-hidden="true">${s.left}<small>left</small></div>`;
}

// ---------------------------------------------------------------- views
function render() {
  teardown();
  setNav(current.live ? "play" : "archive");
  loadState();
  if (!board) {
    app.innerHTML = `<section class="card"><h2>Couldn't load this board</h2><p>Refresh and try again.</p></section>`;
    return;
  }
  renderPlay();
}

function tickerText() {
  return `${current.kind === "pre" ? "SQUADS PRESEASON " + current.n : "SQUADS #" + current.n} · FOUR GROUPS OF FOUR`;
}

function clockText() {
  return `${summarize(st).left} LEFT`;
}

function pipsHTML(left) {
  let h = "";
  for (let i = 0; i < MISTAKES; i++) h += `<span class="sq-pip${i < left ? " on" : ""}"></span>`;
  return h;
}

function renderPlay() {
  const eyebrow = current.dateText ? `${current.label} · ${current.dateText}` : current.label;
  app.innerHTML = `
    <section class="card xo-card sq-card court">
     <div class="court-l">
      <div class="q-head"><p class="eyebrow" id="eyebrow" style="margin:0">${esc(eyebrow)}</p>
        <div class="sq-mist"><span class="sq-mist-k">Mistakes left</span><span class="sq-pips" id="pips" role="img"></span></div></div>
      ${archiveNote()}
      <div class="arena" aria-hidden="true"><canvas width="240" height="72"></canvas></div>
      <div class="rail" id="rail" aria-live="polite">
        <div class="slot"></div>
        <div class="meter"><i></i></div>
      </div>
      <div class="sq-hints" id="hints"></div>
     </div>
     <div class="court-r">
      <div class="sq-board">
        <div class="sq-solved" id="solved"></div>
        <div class="sq-tiles" id="tiles" role="group" aria-label="Sixteen players. Select four that share a link."></div>
      </div>
      <div class="sq-actions" id="actions-row">
        <button class="ghost" id="shuffle" type="button">Shuffle</button>
        <button class="ghost" id="deselect" type="button" aria-label="Deselect all">Clear</button>
        <button class="ghost sq-hint" id="hintbtn" type="button"></button>
        <button class="btn" id="submit" type="button" disabled>Submit</button>
      </div>
      <div class="hint" id="hint"></div>
     </div>
    </section>`;
  stage = createStage(app.querySelector(".arena canvas"), { reduceMotion: reducedMotion() });
  stage.setTicker(tickerText());
  const rail = document.getElementById("rail");

  document.getElementById("tiles").addEventListener("click", (e) => {
    const b = e.target.closest(".sq-tile");
    if (b) onTile(Number(b.dataset.id));
  });

  if (st.done) {
    // reload of a finished game: everything is revealed, no rail, just the result
    for (const g of board.groups) shown.add(g.ci);
    revealed = true;
    paintBoard();
    rail.hidden = true;
    stage.reveal(endReveal(true));
    mountActions();
    return;
  }

  active = true;
  for (const ci of st.found) shown.add(ci);
  stage.setClockText(clockText());
  paintBoard();
  rail.querySelector(".slot").innerHTML = idleSlot();
  rail.querySelector(".meter i").style.transform = `scaleX(${Math.max(0.02, summarize(st).found / GROUPS)})`;
  document.getElementById("shuffle").onclick = onShuffle;
  document.getElementById("deselect").onclick = onDeselect;
  document.getElementById("submit").onclick = onSubmit;
  document.getElementById("hintbtn").onclick = onHint;
}

// ---------------------------------------------------------------- board painting
function tileHTML(id, lights = new Set()) {
  const { first, last } = nameParts(nameOf(id));
  const len = last.length;
  const cls = len >= 12 ? " xlong" : len >= 9 ? " long" : "";
  const on = selected.has(id);
  const lit = lights.has(id);
  return `<button type="button" class="sq-tile${cls}${on ? " sel" : ""}${lit ? " lit" : ""}" data-id="${id}" aria-pressed="${on}" aria-label="${esc(nameOf(id))}${lit ? ", hint" : ""}">` +
    `<span class="sq-first">${first ? esc(first) : "&nbsp;"}</span><span class="sq-last">${esc(last)}</span></button>`;
}

function bandHTML(g, missed, fresh) {
  const pips = [1, 2, 3, 4].map((l) => `<i class="${l <= g.level ? "on" : ""}"></i>`).join("");
  return `<div class="sq-band l${g.level}${missed ? " missed" : ""}${fresh ? " in" : ""}" role="group" aria-label="Level ${g.level}${missed ? ", missed" : ""}: ${esc(g.label)}: ${esc(g.ids.map(nameOf).join(", "))}">
    <span class="sq-lv"><span class="sq-lvpips" aria-hidden="true">${pips}</span>Level ${g.level}${missed ? " · missed" : ""}</span>
    <b class="sq-label">${esc(g.label)}</b>
    <span class="sq-names">${esc(g.ids.map(nameOf).join(" · "))}</span>
  </div>`;
}

// Bands for found groups in the order found, then any missed groups revealed after a loss (level order).
function bandOrder() {
  const found = st.found.filter((ci) => shown.has(ci));
  const rest = board.groups.filter((g) => shown.has(g.ci) && !found.includes(g.ci)).map((g) => g.ci);
  return [...found.map((ci) => ({ ci, missed: false })), ...rest.map((ci) => ({ ci, missed: true }))];
}

function paintBoard(freshCi = null) {
  document.getElementById("solved").innerHTML = bandOrder()
    .map(({ ci, missed }) => bandHTML(groupByCi(ci), missed, ci === freshCi)).join("");
  const ids = remainingIds();
  const tiles = document.getElementById("tiles");
  const lights = litIds();
  tiles.innerHTML = ids.map((id) => tileHTML(id, lights)).join("");
  tiles.hidden = ids.length === 0;
  paintHints();
  paintMeta();
}

// The strip of revealed links: one row per hinted group that is still unfound.
function paintHints() {
  const el = document.getElementById("hints");
  if (!el) return;
  el.innerHTML = hintView(st, board).map((h) =>
    `<div class="sq-hintrow"><span class="sq-hinttag">Hint</span><span class="sq-hintlabel">${esc(h.label)}</span>` +
    `${h.ids.length ? `<span class="sq-hintmore">two of them are lit</span>` : ""}</div>`).join("");
  el.hidden = !el.children.length;
}

function paintMeta() {
  const s = summarize(st);
  const pips = document.getElementById("pips");
  if (pips) {
    pips.innerHTML = pipsHTML(s.left);
    pips.setAttribute("aria-label", plural(s.left, "mistake", "mistakes") + " left");
  }
  syncButtons();
}

function syncButtons() {
  const submit = document.getElementById("submit");
  if (submit) submit.disabled = selected.size !== GROUPS || !active;
  const des = document.getElementById("deselect");
  if (des) des.disabled = selected.size === 0;
  const hb = document.getElementById("hintbtn");
  if (hb) {
    hb.disabled = !active || !nextHint(st, board);
    hb.textContent = `Hint · ${hintsLeft(st)}`;
    hb.setAttribute("aria-label", `Hint, ${hintsLeft(st)} left`);
  }
}

function paintSelection() {
  document.querySelectorAll(".sq-tile").forEach((b) => {
    const on = selected.has(Number(b.dataset.id));
    b.classList.toggle("sel", on);
    b.setAttribute("aria-pressed", String(on));
  });
  syncButtons();
}

function focusFirstTile() {
  const t = document.querySelector(".sq-tile");
  if (t) t.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- input
function flush() {
  clearTimeout(landing);
  landing = null;
  if (landFn) { const f = landFn; landFn = null; f(); }
}

function idleStage() {
  if (revealed && stage && !landing && !st.done) { stage.idle(); revealed = false; }
}

function onTile(id) {
  if (!active || st.done) return;
  if (landFn) flush();
  if (!remainingIds().includes(id)) return;
  ensureStarted();
  idleStage();
  if (selected.has(id)) selected.delete(id);
  else if (selected.size >= GROUPS) { toast("Four at a time. Deselect one first."); return; }
  else selected.add(id);
  paintSelection();
  railIdle();
}

function onDeselect() {
  if (!active || st.done) return;
  if (landFn) flush();
  selected.clear();
  paintSelection();
  railIdle();
}

function onShuffle() {
  if (!active || st.done) return;
  if (landFn) flush();
  ensureStarted();
  const locked = new Set(allIds(board).filter((id) => !remainingIds().includes(id)));
  st.order = reshuffle(st.order, locked);
  persist();
  paintBoard();
}

function onHint() {
  if (!active || st.done) return;
  if (landFn) flush();
  if (!active || st.done) return;
  const h = nextHint(st, board);
  if (!h) return;
  ensureStarted();
  st = useHint(st, board);
  persist();
  const g = groupByCi(h.ci);
  const lastNames = (g.ids.slice(0, 2)).map((id) => nameParts(nameOf(id)).last);
  paintBoard();
  const rail = document.getElementById("rail");
  const left = hintsLeft(st);
  const names = g.ids.slice(0, 2).map(nameOf);
  const link = h.kind === "link";
  if (rail) {
    railSet(rail, `<span class="vchip">Hint</span>
      <div class="main"><div class="t">${esc(link ? g.label : names.join(" + "))}</div><div class="s">${link ? "One of the groups left" : "These two belong together"}</div></div>
      <div class="p" aria-hidden="true">${left}<small>${left === 1 ? "hint left" : "hints left"}</small></div>`, false, summarize(st).found / GROUPS);
    railMode = "verdict";
  }
  if (stage) {
    stage.reveal({ reel: [], final: link ? stageLabel(g.label) : lastNames.join(" + "), sub: "HINT", points: 0, miss: false, instant: true });
    revealed = true;
  }
  if (document.getElementById("hintbtn").disabled) focusFirstTile(); // the last hint: don't strand the keyboard
}

// ---------------------------------------------------------------- choreography
function reelOf(ids) {
  return ids.map((id) => nameOf(id).toUpperCase());
}

// Names from across the whole board, for the end-of-game reel.
function reelAny() {
  const pool = [...allIds(board)];
  const out = [];
  for (let i = 0; i < 10 && pool.length; i++) out.push(nameOf(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]).toUpperCase());
  return out;
}

function endReveal(instant) {
  const s = summarize(st);
  const perfect = s.won && s.mistakes === 0 && !(st.hints || []).length;
  const sub = perfect ? "PERFECT" : plural(s.mistakes, "mistake", "mistakes");
  return {
    reel: reelAny(), final: `SQUADS ${s.found}/${GROUPS}`, sub: sub.toUpperCase(),
    points: s.won ? (perfect ? 100 : 80) : Math.min(30, s.found * 8), miss: !s.won, instant,
  };
}

function mountActions() {
  const row = document.getElementById("actions-row");
  const s = summarize(st);
  const nh = (st.hints || []).length;
  const a = document.createElement("div");
  a.className = "xo-end sq-end";
  a.id = "actions";
  const levels = board.groups.map((g) => `<li><span class="sq-dot l${g.level}" aria-hidden="true"></span><b>${esc(g.label)}</b> <span class="muted">Level ${g.level}${st.found.includes(g.ci) ? "" : " · missed"}</span></li>`).join("");
  a.innerHTML = `<div class="xo-result">
      <div class="total"><b>${s.found}/${GROUPS}</b><span class="muted">${s.won ? (s.mistakes === 0 && !nh ? "Perfect board" : "Solved") : "Out of mistakes"} · ${plural(s.mistakes, "mistake", "mistakes")}${nh ? ` · ${plural(nh, "hint", "hints")}` : ""}</span></div>
      <ul class="xo-facts sq-facts">${levels}</ul>
    </div>
    <div class="scout-actions"><button class="btn" id="share" type="button">Share result</button>
    <a class="ghost" href="#archive">Archive</a><a class="ghost" href="../">All games</a></div>`;
  if (row) row.replaceWith(a);
  else if (!document.getElementById("actions")) document.getElementById("hint").before(a);
  const hintEl = document.getElementById("hint");
  hintEl.textContent = current.live ? `Next board in ${untilMidnight()}` : "";
  hintEl.classList.add("next");
  document.getElementById("share").onclick = doShare;
}

async function doShare() {
  const text = shareText({ label: current.label, state: st, board, url: SITE_URL });
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); toast("Copied to clipboard"); }
  } catch { /* cancelled */ }
}

function recordHistory() {
  const h = load("history", {});
  const s = summarize(st);
  h[current.n] = s.won ? s.mistakes : "X";
  save("history", h);
  if ((st.hints || []).length) { // hinted days never count as perfect
    const hd = load("hinted", {}) || {};
    hd[current.n] = st.hints.length;
    save("hinted", hd);
  }
}

function finish() {
  active = false;
  persist();
  if (current.live) recordHistory();
}

// After a loss, show the groups that were never found, one by one in level order.
function revealRest(instant) {
  const rest = board.groups.filter((g) => !shown.has(g.ci));
  rest.forEach((g, k) => {
    const go = () => {
      if (!document.getElementById("solved")) return;
      shown.add(g.ci);
      paintBoard(g.ci);
    };
    if (instant) go();
    else restTimers.push(setTimeout(go, 500 + k * 650));
  });
}

// Land the end of the game on the board.
function landEnd(instant, lastCi) {
  const rail = document.getElementById("rail");
  stage.reveal(endReveal(instant));
  revealed = true;
  mountActions();
  const land = () => {
    landing = null;
    landFn = null;
    if (!rail || !rail.isConnected) return;
    selected.clear();
    if (lastCi !== null) shown.add(lastCi);
    paintBoard(lastCi);
    rail.hidden = true; // the done panel below carries the result; a second summary just repeats it
    if (!st.won) revealRest(instant);
    const sh = document.getElementById("share");
    if (sh) sh.focus({ preventScroll: true }); // focus arrives with the verdict
  };
  if (instant) return land();
  landFn = land;
  landing = setTimeout(land, REEL_MS);
}

function onSubmit() {
  if (!active || st.done) return;
  if (landFn) flush();
  if (selected.size !== GROUPS) return;
  ensureStarted();
  const ids = [...selected].sort((a, b) => a - b);
  const res = apply(st, board, ids);
  if (res.result === "repeat") { toast("Already tried"); return; }
  st = res.state;
  const over = st.done;
  if (over) finish();
  else persist();

  const instant = reducedMotion();
  const rail = document.getElementById("rail");
  document.getElementById("hint").textContent = "";
  const checking = `<span class="vchip">Review</span><div class="main"><div class="t">Checking the film…</div><div class="s">${esc(ids.map(nameOf).join(", "))}</div></div>`;
  const found = res.result === "found";

  if (over) {
    document.getElementById("submit").disabled = true;
    syncButtons();
    if (!instant) {
      railSet(rail, checking, false, null).setAttribute("aria-hidden", "true");
      railMode = "verdict";
    }
    landEnd(instant, found ? res.group.ci : null);
    return;
  }

  stage.reveal({
    reel: reelOf(ids),
    final: found ? stageLabel(res.group.label) : "NOT A MATCH",
    sub: found ? `LEVEL ${res.group.level}` : res.oneAway ? "ONE AWAY" : "NO GOOD",
    miss: !found,
    points: found ? 40 + (res.group.level - 1) * 15 : 0,
    instant,
  });
  revealed = true;

  const land = () => {
    landing = null;
    landFn = null;
    if (!rail.isConnected) return;
    stage.setClockText(clockText());
    const s = summarize(st);
    if (found) {
      selected.clear();
      shown.add(res.group.ci);
      paintBoard(res.group.ci);
      railSet(rail, foundSlot(res.group, s), false, s.found / GROUPS);
      railMode = "verdict";
      if (document.activeElement === document.body || !document.activeElement || document.activeElement.disabled) focusFirstTile();
    } else {
      paintMeta();
      railSet(rail, wrongSlot(res.oneAway, s), true, s.found / GROUPS);
      railMode = "verdict";
      if (!instant) {
        document.querySelectorAll(".sq-tile.sel").forEach((b) => {
          b.classList.add("shake");
          setTimeout(() => b.classList.remove("shake"), 420);
        });
      }
    }
  };

  if (instant) { land(); return; }
  railSet(rail, checking, false, null).setAttribute("aria-hidden", "true");
  railMode = "verdict";
  landFn = land;
  landing = setTimeout(land, REEL_MS);
}

// ---------------------------------------------------------------- archive / how / stats
const daysShort = (n) => dateForDay(n).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

function archiveRow(p) {
  const b = boardFor(p.kind, p.n, schedule);
  const s = b ? sanitizeState(load(p.storageKey, null), b) : null;
  const sum = s ? summarize(s) : null;
  let res;
  if (sum && s.started && sum.done) {
    res = sum.won
      ? `<span class="res done">Solved · ${sum.mistakes}</span>`
      : `<span class="res miss">Missed</span>`;
  } else if (s && s.started) res = `<span class="res play">${sum.found} of ${GROUPS} found</span>`;
  else res = `<span class="res play">Play <span aria-hidden="true">→</span></span>`;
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
    : `<p class="muted">Your first past board arrives tomorrow.</p>`;
  const pre = schedule.preseason || [];
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">Archive</p>
      <h2>Past days</h2>
      ${pastHTML}
    </section>
    <section class="card">
      <h2>Preseason</h2>
      <p class="muted">${pre.length} extra boards to play any time. They never count toward your streak or stats.</p>
      <div class="alist">${pre.map((_, k) => archiveRow(makePuzzle("pre", k + 1))).join("")}</div>
    </section>`;
}

function renderHow() {
  teardown();
  setNav("how");
  document.getElementById("puzzle-tag").textContent = `#${today}`;
  const sw = (l, cap) => `<div class="ex-cell"><span class="sq-swatch l${l}"><span class="sq-lvpips" aria-hidden="true">${[1, 2, 3, 4].map((x) => `<i class="${x <= l ? "on" : ""}"></i>`).join("")}</span>Level ${l}</span><span class="cap">${cap}</span></div>`;
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">How to play</p>
      <h2>Find four groups of four.</h2>
      <p>Sixteen NBA players sit on the board. They split into four groups, and each group shares a link.</p>
      <ul class="how-list">
        <li><b>Pick four players</b> you think share a link, then press Submit. Each player belongs to exactly one group.</li>
        <li><b>The link can be almost anything:</b> a team, a college, a draft fact, an award, a stat line, a championship, or even a first name.</li>
        <li><b>Right?</b> The four collapse into a banner showing the link. <b>Wrong?</b> It costs a mistake. If three of your four belong together, you'll hear "One away…".</li>
        <li><b>${MISTAKES} mistakes allowed.</b> Run out and the remaining groups are revealed. Submitting a set you already tried is free.</li>
        <li><b>${HINTS} hints a board.</b> A hint shows the link of the easiest group you haven't found. Use another on the same group and two of its players light up. Hints never cost a mistake, but a board with hints isn't perfect.</li>
        <li><b>Four levels.</b> Level 1 is the most familiar link and Level 4 is the trickiest. Shuffle reorders the tiles that are left.</li>
      </ul>
      <div class="ex-row" aria-label="Group levels">
        ${sw(1, "Most familiar")}${sw(2, "Familiar")}${sw(3, "Tricky")}${sw(4, "Trickiest")}
      </div>
      <p class="muted">Share your result as a row of squares per guess, one square for each player's level. A new board arrives every day at local midnight.</p>
      <div class="row" style="margin-top:8px"><button class="btn" id="back" type="button">Back to today</button></div>
    </section>`;
  document.getElementById("back").onclick = () => navigate("");
}

function renderStats() {
  teardown();
  setNav("stats");
  document.getElementById("puzzle-tag").textContent = `#${today}`;
  const s = summarizeSquads(load("history", {}) || {}, today, load("hinted", {}) || {});
  const keys = ["0", "1", "2", "3", "X"];
  const names = { 0: "0 mistakes", 1: "1 mistake", 2: "2 mistakes", 3: "3 mistakes", X: "Missed" };
  const max = Math.max(1, ...keys.map((k) => s.dist[k]));
  const bars = keys.map((k) => {
    const v = s.dist[k];
    const scale = v ? Math.max(0.04, v / max) : 0;
    return `<div class="drow${k === "X" ? " x" : ""}"><span class="sr-only">${names[k]}: ${plural(v, "board", "boards")}</span><span class="k" aria-hidden="true">${k}</span><span class="track" aria-hidden="true"><span class="bar" style="transform:scaleX(${scale})"></span></span><b aria-hidden="true">${v}</b></div>`;
  }).join("");
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">Your stats · this device</p>
      <div class="stats xo-stats">
        <div class="stat"><b>${s.played}</b><span>Played</span></div>
        <div class="stat"><b>${s.winPct}%</b><span>Solved</span></div>
        <div class="stat"><b>${s.perfect}</b><span>Perfect boards</span></div>
        <div class="stat"><b>${s.streak}</b><span>Streak</span></div>
        <div class="stat"><b>${s.maxStreak}</b><span>Max streak</span></div>
      </div>
      <h2 style="margin-top:22px">Mistakes per board</h2>
      ${s.played ? `<div class="dist sq-dist">${bars}</div>`
        : `<p class="muted">No boards yet. Finish today's board and your stats start here.</p>`}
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
    const [pl, sch] = await Promise.all([get("players.json"), get("squads-schedule.json")]);
    players = pl;
    schedule = sch;
    byId = new Map(players.map((p) => [p[R.id], p]));
  } catch {
    app.innerHTML = `<section class="card"><h2>Couldn't load the board</h2><p>Check your connection and refresh.</p></section>`;
    return;
  }
  const hashFor = { play: "", archive: "#archive", how: "#how", stats: "#stats" };
  document.querySelectorAll(".nav button").forEach((b) => (b.onclick = () => navigate(hashFor[b.dataset.view])));
  window.addEventListener("hashchange", route);
  route();
}

boot();
