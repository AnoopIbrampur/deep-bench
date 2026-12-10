import { localDayNumber, dateForDay, archiveDays } from "./daily.js";
import { createStage, REEL_MS } from "./jumbotron.js";
import {
  COLS, ROWS, SIZE, MIN_LEN, ASSISTS, NAMES_PER_ASSIST, SITE_URL, puzzleFor, extend, trace, wordOf, lastNames,
  sanitizeState, assistsLeft, toNext, submit, useAssist, giveUp, shareText, summarizeLanes,
} from "./lanescore.js";

const KEY = "deepbench:lanes:v1";
const app = document.getElementById("app");

const HIT = 0.42; // a touch counts for a cell when it lands within this many cell pitches of its center
const FILL_MS = 40; // stagger between letters of a found answer
const MAX_TYPED = 16;
const GIVE_UP_ARM_MS = 3000;
const SVG_NS = "http://www.w3.org/2000/svg";

let names = new Set();
let schedule = null;
let today = 1;
// The board on screen: {kind:"day"|"pre", n, label, dateText, storageKey, live}
let current = null;
let puz = null;
let st = null;
let stage = null;
let active = false; // a board with a running game is on screen
let revealed = false; // the stage shows a reveal rather than the idle ticker
let restTimers = [];
let toastTimer = 0;
let armTimer = 0;
let armed = false;

let path = []; // the path being built (drag or taps)
let kb = null; // the typed word, or null when the path came from touching the board
let drag = null; // {id, down, started}
let fresh = null; // the word that just landed (its cells animate in)
let shownMissed = new Set(); // after giving up: missed answers already filled in
let cells = [];
let board = null;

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
const titleCase = (w) => w.charAt(0) + w.slice(1).toLowerCase();
// What an answer is called on screen: the player's full name, or the word itself.
const label = (a) => (a.span ? a.word : a.name || titleCase(a.word));
const total = () => puz.answers.length;
const cx = (c) => (c % COLS) + 0.5;
const cy = (c) => Math.floor(c / COLS) + 0.5;

function toast(msg, ms = 2200) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), ms);
}

function announce(msg) {
  const el = document.getElementById("ln-live");
  if (el) el.textContent = msg;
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
  if (stage) stage.stop();
  stage = null;
  restTimers.forEach(clearTimeout);
  restTimers = [];
  clearTimeout(armTimer);
  armed = false;
  revealed = false;
  path = [];
  kb = null;
  drag = null;
  fresh = null;
  shownMissed = new Set();
  cells = [];
  board = null;
}

window.addEventListener("pagehide", () => { if (active) persist(); });

// ---------------------------------------------------------------- puzzle
function makePuzzle(kind, n) {
  if (kind === "pre") return { kind, n, label: `Passing Lanes · Preseason ${n}`, dateText: "", storageKey: `pre:${n}`, live: false };
  const dt = dateForDay(n).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  return { kind, n, label: `Passing Lanes #${n}`, dateText: dt, storageKey: `day:${n}`, live: n === today };
}

function setCurrent(p) {
  current = p;
  document.getElementById("puzzle-tag").textContent = p.kind === "pre" ? `Preseason ${p.n}` : `#${p.n}`;
}

function loadState() {
  puz = puzzleFor(current.kind, current.n, schedule);
  if (puz) st = sanitizeState(load(current.storageKey, null), puz);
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

const counter = (n, of) => `<div class="p" aria-hidden="true">${n}<small>of ${of}</small></div>`;

function idleSlot() {
  return `<span class="vchip">Board</span>
    <div class="main"><div class="t">Connect touching letters</div><div class="s">Drag, tap or type a word</div></div>
    ${counter(st.found.length, total())}`;
}

function foundSlot(a) {
  return `<span class="vchip good">${a.span ? "Full court" : "Found"}</span>
    <div class="main"><div class="t">${esc(label(a))}</div><div class="s">${a.span ? "The full-court pass" : a.name ? "Player" : "Basketball word"}</div></div>
    ${counter(st.found.length, total())}`;
}

function endSlot() {
  const sub = st.won ? (st.assists === 0 ? "No assists" : plural(st.assists, "assist", "assists")) : "Answers revealed";
  return `<span class="vchip ${st.won ? "good" : "miss"}">${st.won ? "Cleared" : "Final"}</span>
    <div class="main"><div class="t">${st.won ? "Board cleared" : "Game over"}</div><div class="s">${esc(sub)}</div></div>
    ${counter(st.found.length, total())}`;
}

function railIdle() {
  const rail = document.getElementById("rail");
  if (!rail || st.done) return;
  railSet(rail, idleSlot(), false, st.found.length / total());
}

// ---------------------------------------------------------------- views
function render() {
  teardown();
  setNav(current.live ? "play" : "archive");
  loadState();
  if (!puz) {
    app.innerHTML = `<section class="card"><h2>Couldn't load this board</h2><p>Refresh and try again.</p></section>`;
    return;
  }
  renderPlay();
}

function tickerText() {
  return `${current.kind === "pre" ? "PASSING LANES PRESEASON " + current.n : "PASSING LANES #" + current.n} · ${puz.clue}`;
}

const clockText = () => `${st.found.length} OF ${total()} FOUND`;
const countText = () => `${st.found.length} of ${total()} found`;

const BOARD_HELP = "Letter board. Drag across touching letters, tap letters one at a time, or type a word. Press Enter to submit, Backspace to delete and Escape to clear.";

function renderPlay() {
  const eyebrow = current.dateText ? `${current.label} · ${current.dateText}` : current.label;
  const cellHTML = Array.from({ length: SIZE }, (_, c) => `<div class="ln-cell" data-c="${c}"><b>${esc(puz.grid[c])}</b></div>`).join("");
  app.innerHTML = `
    <section class="card xo-card ln-card court">
     <div class="court-l">
      <div class="q-head"><p class="eyebrow" id="eyebrow" style="margin:0">${esc(eyebrow)}</p></div>
      ${archiveNote()}
      <div class="arena" aria-hidden="true"><canvas width="240" height="72"></canvas></div>
      <div class="rail" id="rail">
        <div class="slot"></div>
        <div class="meter"><i></i></div>
      </div>
      <div class="ln-clue">
        <div class="ln-clue-main"><span class="ln-clue-k">${current.live ? "Today's clue" : "The clue"}</span><b class="ln-clue-t">${esc(puz.clue)}</b></div>
        <span class="ln-count" id="count">${countText()}</span>
      </div>
      <div class="ln-read" id="read" aria-hidden="true"><span class="ln-word" id="word"></span></div>
     </div>
     <div class="court-r">
      <div class="ln-board" id="board" role="application" tabindex="0" aria-label="${esc(BOARD_HELP)}">
        <svg class="ln-svg" id="svg" viewBox="0 0 ${COLS} ${ROWS}" preserveAspectRatio="none" aria-hidden="true" focusable="false">
          <g id="ln-found"></g><g id="ln-hint"></g><path id="ln-path" class="ln-live" d=""></path>
        </svg>
        ${cellHTML}
      </div>
     </div>
     <div class="court-l2">
      <div class="ln-controls" id="controls">
        <div class="ln-row">
          <button class="ghost ln-assist" id="assist" type="button"></button>
          <span class="ln-acts"><button class="ghost" id="clear" type="button" hidden>Clear</button><button class="btn" id="submit" type="button" hidden>Submit</button></span>
        </div>
        <div class="ln-row2">
          <span class="ln-note muted" id="note"></span>
          <button class="ln-link" id="giveup" type="button">Show answers</button>
        </div>
      </div>
      <div class="hint" id="hint"></div>
      <div class="sr-only" id="ln-live" role="status" aria-live="polite"></div>
     </div>
    </section>`;
  stage = createStage(app.querySelector(".arena canvas"), { reduceMotion: reducedMotion() });
  stage.setTicker(tickerText());
  board = document.getElementById("board");
  cells = [...board.querySelectorAll(".ln-cell")];
  wireBoard();

  if (st.done) {
    active = false;
    shownMissed = new Set(puz.answers.filter((a) => !st.found.includes(a.word)).map((a) => a.word));
    paintLines();
    paintCells();
    stage.reveal(endReveal(true));
    railSet(document.getElementById("rail"), endSlot(), !st.won, st.found.length / total());
    mountEnd();
    return;
  }

  active = true;
  stage.setClockText(clockText());
  paintLines();
  paintCells();
  paintControls();
  const rail = document.getElementById("rail");
  rail.querySelector(".slot").innerHTML = idleSlot();
  rail.querySelector(".meter i").style.transform = `scaleX(${Math.max(0.02, st.found.length / total())})`;
  document.getElementById("assist").onclick = onAssist;
  document.getElementById("clear").onclick = () => { clearPath(); refocus(); };
  document.getElementById("submit").onclick = () => { doSubmit(false); refocus(); };
  document.getElementById("giveup").onclick = onGiveUp;
}

function refocus() {
  if (board && board.isConnected) board.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- painting
const pathD = (p) => p.map((c, i) => `${i ? "L" : "M"}${cx(c)} ${cy(c)}`).join("");

function svgPath(cls, p, extra = {}) {
  const el = document.createElementNS(SVG_NS, "path");
  el.setAttribute("class", cls);
  el.setAttribute("d", pathD(p));
  for (const [k, v] of Object.entries(extra)) el.setAttribute(k, v);
  return el;
}

// The tone of a found theme word alternates cyan/blue in the order found; the full-court pass is amber.
function toneOf(word) {
  const a = puz.byWord.get(word);
  if (a.span) return "fs";
  const k = st.found.filter((w) => !puz.byWord.get(w).span).indexOf(word);
  return k < 0 ? "fm" : k % 2 ? "ft1" : "ft0";
}

function lineClass(tone, word) {
  const animate = fresh === word && !reducedMotion();
  return `ln-line ${tone}${animate ? " draw" : ""}`;
}

// One path per found answer, plus the muted ones revealed after giving up.
function paintLines() {
  const g = document.getElementById("ln-found");
  if (!g) return;
  g.textContent = "";
  const add = (word, tone) => {
    const a = puz.byWord.get(word);
    const el = svgPath(lineClass(tone, word), a.path, { pathLength: "1" });
    if (fresh === word && !reducedMotion()) el.style.animationDuration = `${Math.max(300, a.path.length * FILL_MS + 220)}ms`;
    g.appendChild(el);
  };
  for (const w of st.found) add(w, toneOf(w));
  for (const w of shownMissed) add(w, "fm");
  paintHint();
}

// Assist rings (and, at level 2, a dashed line with the order) for the current target.
function paintHint() {
  const g = document.getElementById("ln-hint");
  if (!g) return;
  g.textContent = "";
  if (!st.target || st.done) return;
  if (st.level === 2) g.appendChild(svgPath("ln-order", puz.byWord.get(st.target).path));
}

function paintCells() {
  if (!cells.length) return;
  const cls = new Array(SIZE).fill("");
  const delay = new Array(SIZE).fill(null);
  const num = new Array(SIZE).fill(null);
  const mark = (word, tone) => {
    const a = puz.byWord.get(word);
    a.path.forEach((c, i) => {
      cls[c] = tone;
      if (fresh === word && !reducedMotion()) {
        cls[c] += " pop";
        delay[c] = i * FILL_MS;
      }
    });
  };
  for (const w of st.found) mark(w, toneOf(w));
  for (const w of shownMissed) mark(w, "fm");
  if (st.target && !st.done) {
    const t = puz.byWord.get(st.target);
    t.path.forEach((c, i) => {
      cls[c] += " hint";
      if (st.level === 2) num[c] = i + 1;
    });
  }
  const last = path[path.length - 1];
  cells.forEach((el, c) => {
    const live = path.includes(c);
    el.className = `ln-cell ${cls[c]}${live ? " on" : ""}${live && c === last ? " last" : ""}`.replace(/\s+/g, " ").trim();
    if (delay[c] === null) el.style.removeProperty("--d");
    else el.style.setProperty("--d", `${delay[c]}ms`);
    if (num[c] === null) el.removeAttribute("data-n");
    else el.setAttribute("data-n", String(num[c]));
  });
}

function currentWord() {
  return kb !== null ? kb : wordOf(puz.grid, path);
}

// The path being built, the word readout and the Clear/Submit buttons.
function paintLive() {
  const lp = document.getElementById("ln-path");
  if (lp) lp.setAttribute("d", path.length > 1 ? pathD(path) : "");
  paintCells();
  const w = currentWord();
  const el = document.getElementById("word");
  if (el) {
    el.textContent = w;
    el.classList.toggle("nopath", kb !== null && w !== "" && !path.length);
  }
  const has = w !== "";
  const clear = document.getElementById("clear");
  const sub = document.getElementById("submit");
  if (clear) clear.hidden = !has;
  if (sub) sub.hidden = !has;
}

function paintControls() {
  const left = assistsLeft(st);
  const a = document.getElementById("assist");
  if (a) {
    a.textContent = `Assist (${left} left)`;
    a.disabled = !active || left <= 0 || (st.target !== null && st.level === 2);
  }
  const prog = st.names.length % NAMES_PER_ASSIST;
  const note = document.getElementById("note");
  if (note) note.textContent = prog === 0 ? `${NAMES_PER_ASSIST} other NBA last names earn another` : `${prog} of ${NAMES_PER_ASSIST} NBA last names for another`;
  const count = document.getElementById("count");
  if (count) count.textContent = countText();
  paintLive();
}

// ---------------------------------------------------------------- input: path
function idleStage() {
  if (revealed && stage && !st.done) { stage.idle(); revealed = false; }
}

function clearPath() {
  path = [];
  kb = null;
  paintLive();
}

function hit(e) {
  const r = board.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  const gx = ((e.clientX - r.left) / r.width) * COLS;
  const gy = ((e.clientY - r.top) / r.height) * ROWS;
  let best = null, bd = HIT;
  const c0 = Math.floor(gx), r0 = Math.floor(gy);
  for (let rr = r0 - 1; rr <= r0 + 1; rr++) {
    for (let cc = c0 - 1; cc <= c0 + 1; cc++) {
      if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS) continue;
      const d = Math.hypot(gx - (cc + 0.5), gy - (rr + 0.5));
      if (d < bd) { bd = d; best = rr * COLS + cc; }
    }
  }
  return best;
}

function wireBoard() {
  board.addEventListener("pointerdown", (e) => {
    if (!active || st.done) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    try { board.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    drag = { id: e.pointerId, down: hit(e), started: false, x: e.clientX, y: e.clientY };
  });
  // A quick drag can jump past a letter between events, so walk the gap in small steps.
  const steps = (e) => {
    const from = drag.x === undefined ? [e.clientX, e.clientY] : [drag.x, drag.y];
    const gap = board.getBoundingClientRect().width / COLS / 4;
    const n = Math.max(1, Math.ceil(Math.hypot(e.clientX - from[0], e.clientY - from[1]) / gap));
    const out = [];
    for (let i = 1; i <= n; i++) {
      out.push({ clientX: from[0] + ((e.clientX - from[0]) * i) / n, clientY: from[1] + ((e.clientY - from[1]) * i) / n });
    }
    [drag.x, drag.y] = [e.clientX, e.clientY];
    return out;
  };
  board.addEventListener("pointermove", (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    let changed = false;
    for (const pt of steps(e)) {
      const c = hit(pt);
      if (c === null) continue;
      if (!drag.started) {
        if (drag.down === null) { drag.down = c; continue; }
        if (c === drag.down) continue;
        drag.started = true;
        idleStage();
        kb = null;
        path = [drag.down];
      }
      const next = extend(path, c);
      if (next !== path) { path = next; changed = true; }
    }
    if (changed) paintLive();
  });
  const end = (e, cancelled) => {
    if (!drag || drag.id !== e.pointerId) return;
    const d = drag;
    drag = null;
    try { board.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    if (!active || st.done) return;
    if (d.started) {
      if (cancelled || path.length < 2) clearPath();
      else doSubmit(true);
      return;
    }
    if (cancelled) return;
    const c = hit(e);
    if (c !== null && c === d.down) onTap(c);
  };
  board.addEventListener("pointerup", (e) => end(e, false));
  board.addEventListener("pointercancel", (e) => end(e, true));
  board.addEventListener("lostpointercapture", (e) => end(e, true));
}

function onTap(c) {
  idleStage();
  kb = null;
  const last = path[path.length - 1];
  if (!path.length) path = [c];
  else if (c === last) return doSubmit(false);
  else {
    const next = extend(path, c);
    path = next !== path ? next : [c];
  }
  paintLive();
}

// ---------------------------------------------------------------- input: keyboard
document.addEventListener("keydown", (e) => {
  if (!active || !st || st.done || !board || !board.isConnected) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (t instanceof Element && t.closest("button, input, select, textarea, a, summary")) return;
  const k = e.key;
  if (/^[a-zA-Z]$/.test(k)) {
    e.preventDefault();
    const w = currentWord();
    if (w.length >= MAX_TYPED) return;
    idleStage();
    kb = w + k.toUpperCase();
    path = trace(puz, kb) || [];
    paintLive();
  } else if (k === "Backspace") {
    const w = currentWord();
    if (!w) return;
    e.preventDefault();
    kb = w.length > 1 ? w.slice(0, -1) : null;
    path = kb ? trace(puz, kb) || [] : [];
    paintLive();
  } else if (k === "Escape") {
    if (!currentWord()) return;
    e.preventDefault();
    clearPath();
  } else if (k === "Enter") {
    if (!currentWord()) return;
    e.preventDefault();
    doSubmit(false);
  }
});

// ---------------------------------------------------------------- submit
function shakeRead() {
  const el = document.getElementById("read");
  if (!el || reducedMotion()) return;
  el.classList.remove("shake");
  void el.offsetWidth;
  el.classList.add("shake");
  restTimers.push(setTimeout(() => el.classList.remove("shake"), 420));
}

function doSubmit(fromDrag) {
  if (!active || st.done) return;
  const word = currentWord();
  if (!word) return;
  // A typed word has to be spellable on the board, or any known name would earn an assist.
  if (kb !== null && word.length >= MIN_LEN && !trace(puz, word)) {
    toast("Not on the board");
    shakeRead();
    return;
  }
  const res = submit(st, puz, word, names);
  switch (res.result) {
    case "short":
      if (fromDrag) {
        if (word.length >= 3) toast("Four letters or more");
        clearPath();
      } else toast("Four letters or more");
      return;
    case "repeat":
      toast("Already found");
      if (fromDrag) clearPath();
      return;
    case "none":
      toast("Not a name we know");
      shakeRead();
      if (fromDrag) clearPath();
      return;
    case "name": {
      st = res.state;
      persist();
      clearPath();
      paintControls();
      toast(res.gained ? `${word}: NBA name. Extra assist earned` : `${word}: NBA name. ${toNext(st)} more for an assist`);
      announce(res.gained ? `${word} is an NBA name. Extra assist earned.` : `${word} is an NBA name. ${toNext(st)} more for an assist.`);
      return;
    }
    default:
      onFound(res);
  }
}

// ---------------------------------------------------------------- choreography
function shuffleLetters(word) {
  const a = word.split("");
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  const s = a.join("");
  return s === word && new Set(a).size > 1 ? shuffleLetters(word) : s;
}

// Scrambles of the answer, then the answers already found.
function reelFor(word) {
  const out = [];
  for (let i = 0; i < 7; i++) out.push(shuffleLetters(word));
  const done = st.found.filter((w) => w !== word).map((w) => label(puz.byWord.get(w)).toUpperCase());
  for (let i = 0; i < 3 && done.length; i++) out.splice(2 + i * 2, 0, done.splice(Math.floor(Math.random() * done.length), 1)[0]);
  return out;
}

function endReveal(instant) {
  if (st.won) {
    return {
      reel: [shuffleLetters(st.found[st.found.length - 1] || "CLEARED")], final: "CLEARED",
      sub: st.assists === 0 ? "NO ASSISTS" : plural(st.assists, "ASSIST", "ASSISTS"), points: 100, instant,
    };
  }
  return { reel: [], final: "FINAL", sub: `${st.found.length} OF ${total()}`, points: 0, miss: true, instant };
}

function waveCells() {
  if (reducedMotion()) return;
  cells.forEach((el, c) => {
    el.style.setProperty("--w", `${((c % COLS) + Math.floor(c / COLS)) * 45}ms`);
    el.classList.add("wave");
  });
  restTimers.push(setTimeout(() => cells.forEach((el) => el.classList.remove("wave")), 1800));
}

function onFound(res) {
  const a = res.answer;
  const instant = reducedMotion();
  st = res.state;
  fresh = a.word;
  path = [];
  kb = null;
  idleStage();
  persist();
  paintLines();
  paintControls();
  const rail = document.getElementById("rail");
  announce(`${label(a)} found. ${st.found.length} of ${total()}.`);

  if (st.done) {
    finish();
    stage.reveal(endReveal(instant));
    revealed = true;
    railSet(rail, endSlot(), false, 1);
    waveCells();
    mountEnd();
    return;
  }
  stage.setClockText(clockText());
  stage.reveal({
    reel: reelFor(a.word), final: label(a).toUpperCase(), sub: `${st.found.length} OF ${total()}`,
    points: a.span ? 80 : 30, instant,
  });
  revealed = true;
  railSet(rail, foundSlot(a), false, st.found.length / total());
  restTimers.push(setTimeout(() => { if (rail.isConnected && !st.done) railIdle(); }, 2600));
}

function recordHistory() {
  const h = load("history", {});
  h[current.n] = st.won ? st.assists : "X";
  save("history", h);
}

function finish() {
  active = false;
  persist();
  if (current.live) recordHistory();
}

function onAssist() {
  if (!active || st.done) return;
  const next = useAssist(st, puz);
  if (next === st) return;
  idleStage();
  st = next;
  persist();
  paintHint();
  paintControls();
  const word = puz.byWord.get(st.target);
  announce(st.level === 2 ? `Assist used. The ${word.word.length} letters are numbered in order.` : `Assist used. One answer is circled.`);
  refocus();
}

function onGiveUp() {
  if (!active || st.done) return;
  const btn = document.getElementById("giveup");
  if (!armed) {
    armed = true;
    btn.textContent = "End the game?";
    btn.classList.add("armed");
    armTimer = setTimeout(() => {
      armed = false;
      btn.textContent = "Show answers";
      btn.classList.remove("armed");
    }, GIVE_UP_ARM_MS);
    return;
  }
  clearTimeout(armTimer);
  armed = false;
  const instant = reducedMotion();
  st = giveUp(st);
  path = [];
  kb = null;
  finish();
  idleStage();
  const rail = document.getElementById("rail");
  stage.reveal(endReveal(instant));
  revealed = true;
  railSet(rail, endSlot(), true, st.found.length / total());
  paintLines();
  paintCells();
  mountEnd();
  const missed = puz.answers.filter((a) => !st.found.includes(a.word));
  missed.forEach((a, k) => {
    const go = () => {
      if (!document.getElementById("ln-found")) return;
      shownMissed.add(a.word);
      fresh = a.word;
      paintLines();
      paintCells();
    };
    if (instant) go();
    else restTimers.push(setTimeout(go, 500 + k * 450));
  });
  const sh = document.getElementById("share");
  if (sh) sh.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- end panel
function mountEnd() {
  const controls = document.getElementById("controls");
  const read = document.getElementById("read");
  if (read) read.hidden = true;
  const spanA = puz.answers.find((a) => a.span);
  const rows = [...puz.answers.filter((a) => !a.span), spanA].map((a) => {
    const got = st.found.includes(a.word);
    const tag = [a.span ? "Full-court pass" : a.name ? "" : "Word", got ? "" : "missed"].filter(Boolean).join(" · ");
    return `<li class="${got ? "got" : "missed"}"><span class="ln-dot ${a.span ? "fs" : "ft0"}" aria-hidden="true"></span><b>${esc(label(a))}</b><span class="muted">${tag}</span></li>`;
  }).join("");
  const sub = st.won
    ? (st.assists === 0 ? "No assists used" : plural(st.assists, "assist", "assists") + " used")
    : `${st.found.length} of ${total()} found`;
  const el = document.createElement("div");
  el.className = "xo-end ln-end";
  el.id = "actions";
  el.innerHTML = `<div class="xo-result">
      <div class="total"><b>${st.won ? "Cleared" : "Final"}</b><span class="muted">${esc(sub)}</span></div>
      <p class="ln-theme">Full-court pass: <b>${esc(spanA.word.toUpperCase())}</b></p>
      <ul class="xo-facts ln-facts">${rows}</ul>
    </div>
    <div class="scout-actions"><button class="btn" id="share" type="button">Share result</button>
      <a class="ghost" href="#archive">Archive</a><a class="ghost" href="../">All games</a></div>`;
  if (controls) controls.replaceWith(el);
  const hintEl = document.getElementById("hint");
  hintEl.textContent = current.live ? `Next board in ${untilMidnight()}` : "";
  hintEl.classList.add("next");
  document.getElementById("share").onclick = doShare;
}

async function doShare() {
  const text = shareText({ label: current.label, clue: puz.clue, state: st, total: total(), url: SITE_URL });
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); toast("Copied to clipboard"); }
  } catch { /* cancelled */ }
}

// ---------------------------------------------------------------- archive / how / stats
const daysShort = (n) => dateForDay(n).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

function archiveRow(p) {
  const pz = puzzleFor(p.kind, p.n, schedule);
  const s = pz ? sanitizeState(load(p.storageKey, null), pz) : null;
  let res;
  if (s && s.won) res = `<span class="res done">Cleared · ${s.assists}</span>`;
  else if (s && s.done) res = `<span class="res miss">Missed</span>`;
  else if (s && s.started) res = `<span class="res play">${s.found.length} of ${pz.answers.length} found</span>`;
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

// A 3x3 board with DUNK traced across it, diagonals included.
function exampleSVG() {
  const letters = "DAPOUTWKN";
  const trail = [0, 4, 8, 7];
  const dots = Array.from({ length: 9 }, (_, c) => {
    const on = trail.includes(c);
    return `<circle cx="${cx(c)}" cy="${cy(c)}" r="0.4" fill="${on ? "#70d7e5" : "#22314b"}" stroke="${on ? "#70d7e5" : "#3a4e72"}" stroke-width="0.04"/>` +
      `<text x="${cx(c)}" y="${cy(c) + 0.13}" text-anchor="middle" font-size="0.4" font-weight="700" fill="${on ? "#0d1520" : "#d5cec2"}" font-family="Geist Mono, ui-monospace, monospace">${letters[c]}</text>`;
  }).join("");
  const line = `<path d="${pathD(trail)}" fill="none" stroke="#70d7e5" stroke-width="0.16" stroke-linecap="round" stroke-linejoin="round" opacity="0.6"/>`;
  return `<svg class="ln-example" viewBox="0 0 3 3" role="img" aria-label="A three by three board. D, U, N, K are connected, two of the steps diagonal, spelling DUNK.">${line}${dots}</svg>`;
}

function renderHow() {
  teardown();
  setNav("how");
  document.getElementById("puzzle-tag").textContent = `#${today}`;
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">How to play</p>
      <h2>Find the names hiding on the board.</h2>
      <p>Every letter on the board belongs to exactly one answer. The answers share the clue's theme: mostly NBA last names, sometimes basketball words.</p>
      <div class="ln-how-ex">${exampleSVG()}<p class="muted">Connect touching letters in any direction, diagonals included. Here, D to U to N to K spells DUNK.</p></div>
      <ul class="how-list">
        <li><b>Drag, tap or type.</b> Drag your finger across touching letters and let go, tap the letters one at a time (tap the last one again to submit), or just type the word and press Enter.</li>
        <li><b>The full-court pass.</b> One answer runs from one side of the board to the opposite side and names the theme. It lights up amber.</li>
        <li><b>${ASSISTS} assists to start.</b> The first circles the letters of one answer. A second on the same answer shows the order.</li>
        <li><b>Earn more assists.</b> Any ${NAMES_PER_ASSIST} other NBA last names of ${MIN_LEN} or more letters that you spot on the board earn one more.</li>
        <li><b>No time limit, no penalty</b> for a wrong guess. Show answers gives up and reveals the rest.</li>
      </ul>
      <p class="muted">A new board arrives every day at local midnight.</p>
      <div class="row" style="margin-top:8px"><button class="btn" id="back" type="button">Back to today</button></div>
    </section>`;
  document.getElementById("back").onclick = () => navigate("");
}

function renderStats() {
  teardown();
  setNav("stats");
  document.getElementById("puzzle-tag").textContent = `#${today}`;
  const s = summarizeLanes(load("history", {}) || {}, today);
  const labels = ["0 assists", "1", "2", "3+", "Missed"];
  const max = Math.max(1, ...s.dist);
  const bars = labels.map((k, i) => {
    const v = s.dist[i];
    const scale = v ? Math.max(0.04, v / max) : 0;
    const name = i === 4 ? "Missed" : `${k}${i === 0 ? "" : i === 3 ? " assists" : i === 1 ? " assist" : " assists"}`;
    return `<div class="drow${i === 4 ? " x" : ""}"><span class="sr-only">${name}: ${plural(v, "board", "boards")}</span><span class="k" aria-hidden="true">${k}</span><span class="track" aria-hidden="true"><span class="bar" style="transform:scaleX(${scale})"></span></span><b aria-hidden="true">${v}</b></div>`;
  }).join("");
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">Your stats · this device</p>
      <div class="stats xo-stats">
        <div class="stat"><b>${s.played}</b><span>Played</span></div>
        <div class="stat"><b>${s.wins}</b><span>Cleared</span></div>
        <div class="stat"><b>${s.clean}</b><span>No-assist clears</span></div>
        <div class="stat"><b>${s.streak}</b><span>Streak</span></div>
        <div class="stat"><b>${s.maxStreak}</b><span>Max streak</span></div>
      </div>
      <h2 style="margin-top:22px">Assists per board</h2>
      ${s.played ? `<div class="dist ln-dist">${bars}</div>`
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
    const [pl, sch] = await Promise.all([get("players.json"), get("lanes-schedule.json")]);
    names = lastNames(pl);
    schedule = sch;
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
