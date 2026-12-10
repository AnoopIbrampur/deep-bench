import { buildIndex, resolve } from "./match.js";
import { localDayNumber, dateForDay, archiveDays } from "./daily.js";
import { createStage, REEL_MS, spriteSVG, SKIN } from "./jumbotron.js";
import {
  MAX_GUESSES, SITE_URL, KEYS, LABELS, answerFor, puzzleDate, compare, verdictCounts,
  formatClock, suggest, summarizeScout, shareText,
} from "./scoutcore.js";

const KEY = "deepbench:scout:v1";
const app = document.getElementById("app");

let players = [], byId = new Map(), teams = {}, schedule = null, rindex = null;
let today = 1;
// The puzzle on screen: {kind:"day"|"pre", n, label, dateText, storageKey, live}
let current = null;
let st = null; // {started, guesses:[ids], elapsedMs, done, solved}
let answer = null;
let date = null;
let stage = null;
let landing = null; // pending timeout that lands the rail's verdict with the board
let landFn = null;
let timer = null;
let active = false; // a play screen with a running game is on screen
let clk = { running: false, since: 0 };
let revealed = false;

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

// ---------------------------------------------------------------- game clock (active time only)
const elapsedMs = () => st.elapsedMs + (clk.running ? Date.now() - clk.since : 0);
const elapsedSec = () => Math.floor(elapsedMs() / 1000);
function pauseClock() {
  if (!clk.running) return;
  st.elapsedMs += Date.now() - clk.since;
  clk.running = false;
}
function resumeClock() {
  if (clk.running || !st || st.done || document.hidden) return;
  clk = { running: true, since: Date.now() };
}
function persist() {
  if (!current || !st) return;
  save(current.storageKey, { started: st.started, guesses: st.guesses, elapsedMs: Math.round(elapsedMs()), done: st.done, solved: st.solved });
}

// Every route/render starts from here so timers and stages never stack.
function teardown() {
  if (active) { pauseClock(); persist(); }
  active = false;
  if (timer) clearInterval(timer);
  timer = null;
  if (stage) stage.stop();
  stage = null;
  clearTimeout(landing);
  landing = null;
  landFn = null;
  revealed = false;
}

document.addEventListener("visibilitychange", () => {
  if (!active) return;
  if (document.hidden) { pauseClock(); persist(); } else resumeClock();
});
window.addEventListener("pagehide", () => { if (active) { pauseClock(); persist(); } });

// ---------------------------------------------------------------- puzzle
function makePuzzle(kind, n) {
  if (kind === "pre") return { kind, n, label: `Scouting Report · Preseason ${n}`, dateText: "", storageKey: `pre:${n}`, live: false };
  const dt = dateForDay(n).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  return { kind, n, label: `Scouting Report #${n}`, dateText: dt, storageKey: `day:${n}`, live: n === today };
}

function setCurrent(p) {
  current = p;
  document.getElementById("puzzle-tag").textContent = p.kind === "pre" ? `Preseason ${p.n}` : `#${p.n}`;
}

function loadState() {
  const raw = load(current.storageKey, null) || {};
  const seen = new Set();
  const guesses = (Array.isArray(raw.guesses) ? raw.guesses : []).filter((id) => byId.has(id) && !seen.has(id) && seen.add(id)).slice(0, MAX_GUESSES);
  answer = byId.get(answerFor(current.kind, current.n, schedule));
  date = puzzleDate(current.kind, current.n);
  const solved = !!answer && guesses.includes(answer[0]);
  st = {
    started: !!raw.started || guesses.length > 0,
    guesses,
    elapsedMs: Number(raw.elapsedMs) || 0,
    done: solved || guesses.length >= MAX_GUESSES,
    solved,
  };
}

const cellsFor = (p) => compare(p, answer, teams, date);
const shareLabel = () => (current.kind === "pre" ? `Scouting Report · Preseason ${current.n}` : `Scouting Report #${current.n}`);

function archiveNote() {
  return current.live ? "" : `<p class="archive-note"><span class="pill">Archive</span> Doesn't count toward your streak or stats.</p>`;
}

// ---------------------------------------------------------------- report rows
const DIR_TEXT = {
  ht: { up: "taller", down: "shorter" },
  age: { up: "older", down: "younger" },
  num: { up: "higher", down: "lower" },
};
const SR_KEY = { team: "team", conf: "conference", div: "division", pos: "position", ht: "height", age: "age", num: "number" };

function srSentence(prefix, name, cells) {
  const parts = cells.map((c) => {
    const v = c.key === "div" ? c.full : c.value;
    let t;
    if (c.state === "hit") t = "match";
    else if (c.dir) {
      const who = c.key === "num" ? "mystery player's number is" : "mystery player is";
      t = `${c.state === "near" ? "close, " : ""}${who} ${DIR_TEXT[c.key][c.dir]}`;
    } else t = c.state === "near" ? "close" : "no match";
    return `${SR_KEY[c.key]} ${v}, ${t}`;
  });
  return `${prefix}, ${name}: ${parts.join("; ")}.`;
}

function tileHTML(c, i) {
  const arr = c.dir ? `<span class="arr" aria-hidden="true">${c.dir === "up" ? "↑" : "↓"}</span>` : "";
  return `<span class="rep-tile ${c.state}" style="--i:${i}" title="${esc(c.full)}">${esc(c.value)}${arr}</span>`;
}

function repRow(idx, p, cells, { settled = false, mystery = false } = {}) {
  const { hits } = verdictCounts(cells);
  const jersey = mystery || hits >= 5 ? "#34d399" : hits >= 3 ? "#5b84ff" : "#475569";
  const cls = `rep-row${mystery ? " answer rise" : ""}${settled ? " in" : ""}`;
  const prefix = mystery ? "Mystery player" : `Guess ${idx + 1}`;
  const name = mystery
    ? `<span class="nm2"><span class="nt">${esc(p[1])}</span><small>Mystery player</small></span>`
    : `<span class="nt">${esc(p[1])}</span>`;
  return `<li class="${cls}"><span class="sr-only">${esc(srSentence(prefix, p[1], cells))}</span>
    <div class="rep-name" aria-hidden="true">${spriteSVG(jersey, SKIN[idx % 4])}${name}</div>
    <div class="rep-tiles" aria-hidden="true">${cells.map(tileHTML).join("")}</div></li>`;
}

const emptyRow = (i) => `<li class="rep-row empty" aria-hidden="true"><span>${i + 1}</span></li>`;

function toElement(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

function settle(el, instant) {
  if (instant) { el.classList.add("in"); return; }
  void el.offsetWidth; // commit the hidden state, then let the transition run
  el.classList.add("in");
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

function countUp(el, to, ms) {
  if (reducedMotion()) { el.textContent = to; return; }
  const t0 = performance.now();
  const f = (t) => {
    const k = Math.min(1, (t - t0) / ms);
    el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3)));
    if (k < 1 && el.isConnected) requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
}

function idleSlot() {
  const i = Math.min(MAX_GUESSES, st.guesses.length + 1);
  const left = MAX_GUESSES - st.guesses.length;
  return `<span class="vchip">G${i} / ${MAX_GUESSES}</span>
    <div class="main"><div class="t">Guess any current NBA player.</div><div class="s">${plural(left, "guess", "guesses")} left</div></div>
    <div class="p" aria-hidden="true"><span id="clocknum">${formatClock(elapsedSec())}</span><small>game clock</small></div>`;
}

function guessText({ hits, near }) {
  if (!hits && !near) return "No matches";
  const m = hits ? plural(hits, "match", "matches") : "No matches";
  return near ? `${m}, ${near} close` : m;
}

function guessSlot(n, p, counts) {
  return `<span class="vchip">G${n}</span><div class="main"><div class="t">${esc(p[1])}</div><div class="s">${guessText(counts)}</div></div>
    <div class="p" aria-hidden="true"><span class="cu">${counts.hits}</span><small>matches</small></div>`;
}

function endSlot() {
  const t = formatClock(Math.floor(st.elapsedMs / 1000));
  if (st.solved) {
    return `<span class="vchip deep">Got him</span><div class="main"><div class="t">${esc(answer[1])}</div>
      <div class="s">Solved in ${st.guesses.length} · ${t}</div></div>
      <div class="p" aria-hidden="true">${st.guesses.length}<small>of ${MAX_GUESSES}</small></div>`;
  }
  return `<span class="vchip miss">Missed</span><div class="main"><div class="t">It was ${esc(answer[1])}</div>
    <div class="s">${MAX_GUESSES} guesses · ${t}</div></div>
    <div class="p" aria-hidden="true">X<small>of ${MAX_GUESSES}</small></div>`;
}

// ---------------------------------------------------------------- views
function render() {
  teardown();
  setNav(current.live ? "play" : "archive");
  loadState();
  if (!answer) {
    app.innerHTML = `<section class="card"><h2>Couldn't load this puzzle</h2><p>Refresh and try again.</p></section>`;
    return;
  }
  if (!st.started) return renderIntro();
  renderPlay();
}

function renderIntro() {
  const eyebrow = current.dateText ? `${esc(current.label)} · ${esc(current.dateText)}` : esc(current.label);
  const ex = (cls, v) => `<span class="rep-tile ex-tile ${cls}">${v}</span>`;
  app.innerHTML = `
    <section class="card court court-intro">
     <div class="court-l">
      <p class="eyebrow">${eyebrow}</p>
      ${archiveNote()}
      <div class="arena" aria-hidden="true"><canvas width="240" height="72"></canvas></div>
     </div>
     <div class="court-r">
      <h1>Who's the mystery player?</h1>
      <p>Guess any current NBA player. Each guess is compared with the mystery player on team, conference, division, position, height, age and number. You get ${MAX_GUESSES} guesses.</p>
      <ol class="rules">
        <li>${ex("hit", "BOS")}<div><b>Green: exact match</b></div></li>
        <li>${ex("near", "6-4")}<div><b>Amber: close</b><p class="muted">Position shares a letter, or height, age or number within 2.</p></div></li>
        <li>${ex("miss", "30<span class=\"arr\">↑</span>")}<div><b>Arrows: higher or lower</b><p class="muted">The mystery player's number is higher or lower. Height and age work the same way.</p></div></li>
      </ol>
      <div class="row">
        <button class="btn" id="start" type="button">Start scouting</button>
        <a class="ghost" href="#how">How to play</a>
        ${current.live ? `<a class="ghost" href="#archive">Archive</a>` : `<a class="ghost" href="#archive">Back to archive</a>`}
      </div>
     </div>
    </section>`;
  stage = createStage(app.querySelector(".arena canvas"), { reduceMotion: reducedMotion() });
  stage.setTicker("SCOUTING REPORT · WHO'S THE MYSTERY PLAYER? · 8 GUESSES");
  stage.setClockText(current.live ? "TODAY'S MYSTERY PLAYER" : "MYSTERY PLAYER");
  document.getElementById("start").onclick = () => {
    st.started = true;
    st.elapsedMs = 0;
    persist();
    render();
  };
}

function pipsHTML() {
  const n = st.guesses.length;
  return Array.from({ length: MAX_GUESSES }, (_, k) => `<span class="pip ${k < n ? "done" : k === n && !st.done ? "on" : ""}"></span>`).join("");
}

function eyebrowText() {
  return st.done ? `${current.label} · final` : `Guess ${st.guesses.length + 1} of ${MAX_GUESSES}`;
}

function renderPlay() {
  const n = st.guesses.length;
  const rows = Array.from({ length: MAX_GUESSES }, (_, i) => {
    if (i >= n) return emptyRow(i);
    const p = byId.get(st.guesses[i]);
    return repRow(i, p, cellsFor(p), { settled: true });
  }).join("");
  const headLabels = KEYS.map((k) => `<span>${esc(LABELS[k])}</span>`).join("");
  app.innerHTML = `
    <section class="card sr-card court">
     <div class="court-l">
      <div class="q-head"><div>
        <div class="pips" id="pips" aria-hidden="true">${pipsHTML()}</div>
        <p class="eyebrow" id="eyebrow" style="margin:10px 0 0">${esc(eyebrowText())}</p>
      </div></div>
      ${archiveNote()}
      <div class="arena" aria-hidden="true"><canvas width="240" height="72"></canvas></div>
      <div class="rail" id="rail" aria-live="polite">
        <div class="slot">${st.done ? endSlot() : idleSlot()}</div>
        <div class="meter"><i></i></div>
      </div>
      <span class="sr-only" id="shotclock" role="timer" aria-label="Game clock ${formatClock(elapsedSec())}"></span>
     </div>
     <div class="court-r">
      ${st.done ? "" : `<div class="answer guess-row" id="inputrow">
        <div class="combo">
          <label class="sr-only" for="guess">Player name</label>
          <input id="guess" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="sugg" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="go" placeholder="Type a player's name">
          <ul id="sugg" class="sugg" role="listbox" aria-label="Matching players" hidden></ul>
        </div>
        <button class="btn" id="go" type="button">Guess</button>
      </div>`}
      <div class="hint" id="hint"></div>
      <div class="report">
        <div class="rep-head" aria-hidden="true"><span>Player</span>${headLabels}</div>
        <ol class="rep-rows" id="rows" aria-label="Your guesses">${rows}</ol>
      </div>
     </div>
    </section>`;
  const rail = document.getElementById("rail");
  stage = createStage(app.querySelector(".arena canvas"), { reduceMotion: reducedMotion() });
  stage.setTicker("SCOUTING REPORT · WHO'S THE MYSTERY PLAYER? · 8 GUESSES");
  stage.setClockText("GAME CLOCK " + formatClock(elapsedSec()));

  if (st.done) {
    revealed = true;
    const miss = !st.solved;
    if (!miss) rail.querySelector(".meter i").style.transform = "scaleX(1)";
    else { rail.classList.add("miss"); rail.querySelector(".meter i").style.transform = "scaleX(1)"; }
    stage.reveal(endReveal(true));
    if (!st.solved) document.getElementById("rows").appendChild(toElement(repRow(0, answer, cellsFor(answer), { settled: true, mystery: true })));
    mountActions();
    return;
  }

  active = true;
  resumeClock();
  wireInput();
  let shown = elapsedSec();
  timer = setInterval(() => {
    const s = elapsedSec();
    if (s === shown) return; // touch the DOM and board only when the whole second changes
    shown = s;
    const num = document.getElementById("clocknum");
    if (num) num.textContent = formatClock(s);
    const t = document.getElementById("shotclock");
    if (t) t.setAttribute("aria-label", `Game clock ${formatClock(s)}`);
    if (stage) stage.setClockText("GAME CLOCK " + formatClock(s));
  }, 250);
  document.getElementById("guess").focus();
}

// ---------------------------------------------------------------- input
function wireInput() {
  const input = document.getElementById("guess");
  const list = document.getElementById("sugg");
  const hintEl = document.getElementById("hint");
  let sug = [];
  let act = -1;
  let lastPick = 0;

  const hint = (m) => { hintEl.textContent = m; };
  const close = () => {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    act = -1;
  };
  const setActive = (i) => {
    act = i;
    [...list.children].forEach((li, k) => li.setAttribute("aria-selected", String(k === i)));
    if (i >= 0) input.setAttribute("aria-activedescendant", `opt-${sug[i][0]}`);
    else input.removeAttribute("aria-activedescendant");
  };
  const open = () => {
    sug = suggest(input.value, players, st.guesses);
    list.innerHTML = sug.map((p) => `<li role="option" id="opt-${p[0]}" aria-selected="false"><span class="nm">${esc(p[1])}</span><span class="meta">${esc(p[2])} · ${esc(p[3])}</span></li>`).join("");
    act = -1;
    input.removeAttribute("aria-activedescendant");
    list.hidden = sug.length === 0;
    input.setAttribute("aria-expanded", String(sug.length > 0));
  };

  const pick = (id) => {
    if (!active) return;
    if (landFn) flush();
    if (st.guesses.includes(id)) { hint("Already guessed."); return; }
    hint("");
    close();
    const over = submitGuess(id);
    if (!over) {
      input.value = "";
      input.focus();
    }
  };

  const submitText = () => {
    if (act >= 0 && sug[act]) return pick(sug[act][0]);
    const cur = suggest(input.value, players, st.guesses);
    if (cur.length === 1) return pick(cur[0][0]);
    const r = resolve(rindex, input.value);
    if (r.ids.length === 1) return pick(r.ids[0]);
    hint(input.value.trim() && !cur.length ? "No current player by that name." : "Pick a player from the list.");
  };

  input.addEventListener("input", () => {
    hint("");
    if (revealed && stage && !landing) { stage.idle(); revealed = false; }
    open();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (list.hidden) open();
      if (!sug.length) return;
      const len = sug.length;
      setActive(e.key === "ArrowDown" ? (act + 1) % len : act <= 0 ? len - 1 : act - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      submitText();
    } else if (e.key === "Escape") {
      close();
    }
  });
  input.addEventListener("focus", () => { if (input.value.trim()) open(); });
  input.addEventListener("blur", close);
  list.addEventListener("pointerdown", (e) => {
    const li = e.target.closest("li[role=option]");
    if (!li) return;
    e.preventDefault(); // keep focus in the input
    lastPick = Date.now();
    pick(Number(li.id.slice(4)));
  });
  list.addEventListener("click", (e) => {
    const li = e.target.closest("li[role=option]");
    if (!li || Date.now() - lastPick < 600) return;
    pick(Number(li.id.slice(4)));
  });
  const go = document.getElementById("go");
  go.addEventListener("pointerdown", (e) => e.preventDefault()); // keep focus (and the active option) in the input
  go.onclick = () => { submitText(); if (active) input.focus(); };
}

// ---------------------------------------------------------------- guess choreography
function flush() {
  clearTimeout(landing);
  landing = null;
  if (landFn) { const f = landFn; landFn = null; f(); }
}

function reelFor() {
  const pool = players.filter((p) => p[0] !== answer[0]);
  const out = [];
  for (let i = 0; i < 10 && pool.length; i++) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0][1].toUpperCase());
  return out;
}

function endReveal(instant) {
  return st.solved
    ? { reel: reelFor(), final: answer[1], sub: `GOT HIM IN ${st.guesses.length}`, points: 100, miss: false, instant }
    : { reel: reelFor(), final: answer[1], sub: "IT WAS HIM", miss: true, instant };
}

function mountActions() {
  const row = document.getElementById("inputrow");
  const a = document.createElement("div");
  a.className = "scout-actions";
  a.id = "actions";
  if (row) a.style.minHeight = `${row.offsetHeight}px`; // same height as the input row: nothing shifts
  a.innerHTML = `<button class="btn" id="share" type="button">Share result</button>
    <a class="ghost" href="#archive">Archive</a><a class="ghost" href="../">All games</a>`;
  if (row) row.replaceWith(a);
  else document.getElementById("hint").before(a);
  const hintEl = document.getElementById("hint");
  hintEl.textContent = current.live ? `Next mystery player in ${untilMidnight()}` : "";
  hintEl.classList.add("next");
  document.getElementById("share").onclick = doShare;
}

async function doShare() {
  const text = shareText({
    label: shareLabel(),
    guesses: st.guesses.map((id) => cellsFor(byId.get(id))),
    solved: st.solved,
    seconds: Math.floor(st.elapsedMs / 1000),
    url: SITE_URL,
  });
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); toast("Copied to clipboard"); }
  } catch { /* cancelled */ }
}

function recordHistory() {
  const h = load("history", {});
  h[current.n] = st.solved ? st.guesses.length : 0;
  save("history", h);
}

// Returns true when the game ended with this guess.
function submitGuess(id) {
  const p = byId.get(id);
  const cells = cellsFor(p);
  const counts = verdictCounts(cells);
  const solved = id === answer[0];
  st.guesses.push(id);
  const n = st.guesses.length;
  const over = solved || n >= MAX_GUESSES;
  if (over) {
    pauseClock();
    st.done = true;
    st.solved = solved;
    st.elapsedMs = Math.round(st.elapsedMs);
    active = false;
    if (timer) clearInterval(timer);
    timer = null;
  }
  persist();
  if (over && current.live) recordHistory();

  const instant = reducedMotion();
  const rail = document.getElementById("rail");
  const rows = document.getElementById("rows");
  document.getElementById("hint").textContent = "";
  document.getElementById("pips").innerHTML = pipsHTML();
  document.getElementById("eyebrow").textContent = eyebrowText();

  // The row appears at once; its tiles flip over left to right.
  const old = rows.children[n - 1];
  const row = toElement(repRow(n - 1, p, cells, { settled: instant }));
  old.replaceWith(row);
  if (!instant) settle(row, false);

  const none = !counts.hits && !counts.near;
  let reveal;
  if (over) reveal = endReveal(instant);
  else {
    const h = counts.hits;
    reveal = {
      reel: reelFor(), final: p[1], miss: none, instant,
      sub: none ? "NO MATCHES" : `${h} ${h === 1 ? "MATCH" : "MATCHES"} · ${counts.near} CLOSE`,
      points: Math.min(60, counts.hits * 10 + counts.near * 4),
    };
  }
  revealed = true;
  if (stage) stage.reveal(reveal);

  if (over) mountActions();

  const land = () => {
    landing = null;
    landFn = null;
    if (!rail.isConnected) return;
    const slot = over
      ? railSet(rail, endSlot(), !solved, 1)
      : railSet(rail, guessSlot(n, p, counts), none, counts.hits / 7);
    const cu = slot.querySelector(".cu");
    if (cu) countUp(cu, counts.hits, 500);
    if (over && !solved) {
      const mr = toElement(repRow(0, answer, cellsFor(answer), { mystery: true }));
      rows.appendChild(mr);
      settle(mr, instant);
    }
    if (over) {
      const s = document.getElementById("share");
      if (s) s.focus(); // focus arrives with the verdict
    }
  };

  if (instant) { land(); return over; }
  railSet(rail, `<span class="vchip">Scouting</span><div class="main"><div class="t">${esc(p[1])}</div><div class="s">Pulling the file…</div></div>`, false, null)
    .setAttribute("aria-hidden", "true");
  landFn = land;
  landing = setTimeout(land, REEL_MS);
  return over;
}

// ---------------------------------------------------------------- archive / how / stats
const daysShort = (n) => dateForDay(n).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

function archiveRow(p) {
  const raw = load(p.storageKey, null);
  const gs = raw && Array.isArray(raw.guesses) ? raw.guesses : [];
  const solved = !!answerPlayer(p) && gs.includes(answerPlayer(p)[0]);
  const done = solved || gs.length >= MAX_GUESSES;
  let res;
  if (done) res = solved ? `<span class="res done">Solved in ${gs.length}</span>` : `<span class="res miss">Missed</span>`;
  else if (raw && (raw.started || gs.length)) res = `<span class="res play">In progress</span>`;
  else res = `<span class="res play">Play <span aria-hidden="true">→</span></span>`;
  const mid = p.kind === "pre" ? "Preseason" : daysShort(p.n);
  const href = p.kind === "pre" ? `#p/${p.n}` : `#d/${p.n}`;
  return `<a class="arow" href="${href}"><span class="num">${p.kind === "pre" ? "P" : "#"}${p.n}</span><span class="when">${mid}</span>${res}</a>`;
}

const answerPlayer = (p) => byId.get(answerFor(p.kind, p.n, schedule));

function renderArchive() {
  teardown();
  setNav("archive");
  document.getElementById("puzzle-tag").textContent = `#${today}`;
  const past = archiveDays(today);
  const pastHTML = past.length
    ? `<div class="alist">${past.map((n) => archiveRow(makePuzzle("day", n))).join("")}</div>`
    : `<p class="muted">Your first past puzzle arrives tomorrow.</p>`;
  const pre = schedule.preseason || [];
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">Archive</p>
      <h2>Past days</h2>
      ${pastHTML}
    </section>
    <section class="card">
      <h2>Preseason</h2>
      <p class="muted">${pre.length} extra mystery players to play any time. They never count toward your streak or stats.</p>
      <div class="alist">${pre.map((_, k) => archiveRow(makePuzzle("pre", k + 1))).join("")}</div>
    </section>`;
}

function renderHow() {
  teardown();
  setNav("how");
  document.getElementById("puzzle-tag").textContent = `#${today}`;
  const ex = (cls, v, cap) => `<div class="ex-cell"><span class="rep-tile ex-tile ${cls}">${v}</span><span class="cap">${cap}</span></div>`;
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">How to play</p>
      <h2>Find the mystery player in 8 guesses.</h2>
      <p>Guess any current NBA player. Each guess shows how it compares with the mystery player on seven things.</p>
      <ul class="how-list">
        <li><b>Team, conference, division.</b> Green if they match, otherwise gray.</li>
        <li><b>Position.</b> Green if it is the same. Amber if it shares a letter (G, F or C), so G-F is close to F.</li>
        <li><b>Height, age, number.</b> Green if equal. Amber if within 2. An arrow points the way the mystery player goes: up means taller, older or a higher number.</li>
      </ul>
      <div class="ex-row" aria-label="Example tiles">
        ${ex("hit", "BOS", "Exact match")}
        ${ex("near", "G-F", "Shares a letter")}
        ${ex("miss", "6-3<span class=\"arr\">↑</span>", "Mystery player is taller")}
        ${ex("miss", "Cen", "No match")}
      </div>
      <p class="muted">Age is on the puzzle's date. Any current NBA player can be guessed, and any of them can be the mystery player, from superstars to the end of the bench.</p>
      <p class="muted">A game clock counts the time you spend on the page. It only appears in your share text.</p>
      <div class="row" style="margin-top:8px"><button class="btn" id="back" type="button">Back to today</button></div>
    </section>`;
  document.getElementById("back").onclick = () => navigate("");
}

function renderStats() {
  teardown();
  setNav("stats");
  document.getElementById("puzzle-tag").textContent = `#${today}`;
  const s = summarizeScout(load("history", {}) || {}, today);
  const keys = [1, 2, 3, 4, 5, 6, 7, 8, "X"];
  const max = Math.max(1, ...keys.map((k) => s.dist[k]));
  const bars = keys.map((k) => {
    const v = s.dist[k];
    const scale = v ? Math.max(0.04, v / max) : 0;
    const sr = k === "X" ? `Missed: ${plural(v, "game", "games")}` : `${plural(k, "guess", "guesses")}: ${plural(v, "game", "games")}`;
    return `<div class="drow${k === "X" ? " x" : ""}"><span class="sr-only">${sr}</span><span class="k" aria-hidden="true">${k}</span><span class="track" aria-hidden="true"><span class="bar" style="transform:scaleX(${scale})"></span></span><b aria-hidden="true">${v}</b></div>`;
  }).join("");
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">Your stats · this device</p>
      <div class="stats">
        <div class="stat"><b>${s.played}</b><span>Played</span></div>
        <div class="stat"><b>${s.winPct}%</b><span>Win rate</span></div>
        <div class="stat"><b>${s.streak}</b><span>Streak</span></div>
        <div class="stat"><b>${s.maxStreak}</b><span>Max streak</span></div>
      </div>
      <h2 style="margin-top:22px">Guess distribution</h2>
      ${s.played ? `<div class="dist">${bars}</div>`
        : `<p class="muted">No games yet. Finish today's mystery player and your stats start here.</p>`}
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
    const [pd, sch] = await Promise.all([
      fetch(new URL("../data/scout-players.json", import.meta.url)).then((r) => r.json()),
      fetch(new URL("../data/scout-schedule.json", import.meta.url)).then((r) => r.json()),
    ]);
    players = pd.players;
    teams = pd.teams;
    schedule = sch;
    byId = new Map(players.map((p) => [p[0], p]));
    rindex = buildIndex(players.map((p) => ({ id: p[0], name: p[1] })));
  } catch {
    app.innerHTML = `<section class="card"><h2>Couldn't load the rosters</h2><p>Check your connection and refresh.</p></section>`;
    return;
  }
  const hashFor = { play: "", archive: "#archive", how: "#how", stats: "#stats" };
  document.querySelectorAll(".nav button").forEach((b) => (b.onclick = () => navigate(hashFor[b.dataset.view])));
  window.addEventListener("hashchange", route);
  route();
}

boot();
