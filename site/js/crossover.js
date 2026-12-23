import { buildIndex, resolve } from "./match.js";
import { localDayNumber, dateForDay, archiveDays } from "./daily.js";
import { createStage, REEL_MS } from "./jumbotron.js";
import { band } from "./score.js";
import {
  SHOTS, CELLS, MAX_POINTS, SITE_URL, R, SCORE_BANDS, gridFor, cellAnswers, filledShots, usedIds, judge,
  summarize, sanitizeState, shareText, cellInfo, nameParts, suggest, summarizeCrossover,
} from "./crossovercore.js";
import { headHTML, labelHTML, logoURL } from "./gridhead.js";

const KEY = "deepbench:crossover:v1";
const app = document.getElementById("app");

let players = [], byId = new Map(), schedule = null, promptsByText = new Map(), rindex = null;
let today = 1;
// The puzzle on screen: {kind:"day"|"pre", n, label, dateText, storageKey, live}
let current = null;
let st = null; // {started, shots:[{cell,id,pts}], done}
let grid = null; // {rows:[[text,short]x3], cols:[...]}
let cellIds = []; // 9 arrays of valid player ids
let selected = -1; // selected square, or -1
let stage = null;
let landing = null; // pending timeout that lands the verdict with the board
let landFn = null;
let active = false; // a play screen with a running game is on screen
let revealed = false;
let endTimer = null;

const fameOf = (id) => (byId.get(id) || [])[R.fame] ?? 0;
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
const years = (p) => (p[R.from] === p[R.to] ? `${p[R.from]}` : `${p[R.from]}–${p[R.to]}`);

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

function toElement(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

function persist() {
  if (!current || !st || !st.started) return;
  save(current.storageKey, { started: true, shots: st.shots, done: st.done });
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
  clearTimeout(endTimer);
  endTimer = null;
  revealed = false;
  selected = -1;
}

window.addEventListener("pagehide", () => { if (active) persist(); });

// ---------------------------------------------------------------- puzzle
function makePuzzle(kind, n) {
  if (kind === "pre") return { kind, n, label: `Crossover · Preseason ${n}`, dateText: "", storageKey: `pre:${n}`, live: false };
  const dt = dateForDay(n).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  return { kind, n, label: `Crossover #${n}`, dateText: dt, storageKey: `day:${n}`, live: n === today };
}

function setCurrent(p) {
  current = p;
  document.getElementById("puzzle-tag").textContent = p.kind === "pre" ? `Preseason ${p.n}` : `#${p.n}`;
}

function loadState() {
  grid = gridFor(current.kind, current.n, schedule);
  cellIds = grid ? cellAnswers(grid, promptsByText, players) : [];
  st = sanitizeState(load(current.storageKey, null));
}

function archiveNote() {
  return current.live ? "" : `<p class="archive-note"><span class="pill">Archive</span> Doesn't count toward your streak or stats.</p>`;
}

const rowOf = (i) => Math.floor(i / 3);
const colOf = (i) => i % 3;
const rowShort = (i) => grid.rows[rowOf(i)][1];
const colShort = (i) => grid.cols[colOf(i)][1];
const pairShort = (i) => `${rowShort(i)} × ${colShort(i)}`;
const pairFull = (i) => `${grid.rows[rowOf(i)][0]} × ${grid.cols[colOf(i)][0]}`;
const firstOpen = (from = 0) => {
  const f = filledShots(st);
  for (let k = 0; k < CELLS; k++) {
    const i = (from + k) % CELLS;
    if (!f.has(i)) return i;
  }
  return -1;
};
const bandName = { deep: "Deep cut", bench: "Bench", rotation: "Rotation", star: "Star" };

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
  const s = summarize(st);
  const t = selected >= 0 ? pairShort(selected) : "Pick a square";
  const chip = selected >= 0 ? `R${rowOf(selected) + 1} · C${colOf(selected) + 1}` : "Grid";
  return `<span class="vchip">${chip}</span>
    <div class="main"><div class="t wrap">${esc(t)}</div><div class="s">${plural(s.shotsLeft, "shot", "shots")} left</div></div>
    <div class="p" aria-hidden="true">${s.total}<small>points</small></div>`;
}

function hitSlot(res, p) {
  const b = band(res.pts);
  return `<span class="vchip ${b === "deep" ? "deep" : "good"}">${bandName[b]}</span>
    <div class="main"><div class="t">${esc(p[R.name])}<span class="yrs">${esc(years(p))}</span></div>
    <div class="s">No. ${res.rank} of ${res.of} most famous fits</div></div>
    <div class="p" aria-hidden="true"><span class="cu">${res.pts}</span><small>points</small></div>`;
}

function wrongSlot(p, cell) {
  return `<span class="vchip miss">No good</span>
    <div class="main"><div class="t">${esc(p[R.name])}</div><div class="s">Doesn't fit ${esc(pairShort(cell))}</div></div>
    <div class="p low" aria-hidden="true">0<small>points</small></div>`;
}

// ---------------------------------------------------------------- views
function render() {
  teardown();
  setNav(current.live ? "play" : "archive");
  loadState();
  if (!grid) {
    app.innerHTML = `<section class="card"><h2>Couldn't load this grid</h2><p>Refresh and try again.</p></section>`;
    return;
  }
  if (!st.started) return renderIntro();
  renderPlay();
}

function tickerText() {
  return `${current.kind === "pre" ? "CROSSOVER PRESEASON " + current.n : "CROSSOVER #" + current.n} · FILL THE GRID · ${SHOTS} SHOTS`;
}

function renderIntro() {
  const eyebrow = current.dateText ? `${esc(current.label)} · ${esc(current.dateText)}` : esc(current.label);
  app.innerHTML = `
    <section class="card xo-card court court-intro">
     <div class="court-l">
      <p class="eyebrow">${eyebrow}</p>
      ${archiveNote()}
      <div class="arena" aria-hidden="true"><canvas width="240" height="72"></canvas></div>
     </div>
     <div class="court-r">
      <h1>Fill the grid.</h1>
      <p>Each square needs a player who fits both its row and its column. You get ${SHOTS} shots for the whole grid.</p>
      <ol class="rules xo-rules">
        <li><span class="n">3×3</span><div><b>Fit the row and the column</b><p class="muted">Pick a square, then name a player who matches both headers.</p></div></li>
        <li><span class="n">${SHOTS}</span><div><b>${SHOTS} shots, right or wrong</b><p class="muted">Every guess uses a shot. A wrong guess leaves the square open. Each player can be used once.</p></div></li>
        <li><span class="n">1–100</span><div><b>Deeper cuts score more</b><p class="muted">The most famous fit scores 1, the deepest cut scores 100. ${MAX_POINTS} points possible.</p></div></li>
      </ol>
      <div class="row">
        <button class="btn" id="start" type="button">Start the grid</button>
        <a class="ghost" href="#how">How to play</a>
        ${current.live ? `<a class="ghost" href="#archive">Archive</a>` : `<a class="ghost" href="#archive">Back to archive</a>`}
      </div>
     </div>
    </section>`;
  stage = createStage(app.querySelector(".arena canvas"), { reduceMotion: reducedMotion() });
  stage.setTicker(tickerText());
  stage.setClockText(current.live ? "TODAY'S GRID" : "PRACTICE GRID");
  for (const c of [...grid.rows, ...grid.cols]) if (logoURL(c)) new Image().src = logoURL(c); // ready before the grid opens
  document.getElementById("start").onclick = () => {
    st.started = true;
    persist();
    render();
  };
}

function clockText() {
  const s = summarize(st);
  return `${s.shotsLeft} LEFT`;
}

function gridHTML() {
  const head = grid.cols.map((c, k) => `<div class="xo-h col" data-col="${k}" title="${esc(c[0])}">${headHTML(c, "col")}</div>`).join("");
  let body = "";
  for (let r = 0; r < 3; r++) {
    body += `<div class="xo-h row" data-row="${r}" title="${esc(grid.rows[r][0])}">${headHTML(grid.rows[r], "row")}</div>`;
    for (let c = 0; c < 3; c++) body += `<button type="button" class="xo-cell" data-cell="${r * 3 + c}" aria-pressed="false"></button>`;
  }
  return `<div class="xo-grid" id="grid" role="group" aria-label="Crossover grid">
    <div class="xo-corner" aria-hidden="true"><b id="shotsleft">${SHOTS}</b><small>shots</small></div>${head}${body}</div>`;
}

function renderPlay() {
  app.innerHTML = `
    <section class="card xo-card xg-card court">
     <div class="court-l">
      <div class="q-head"><p class="eyebrow" id="eyebrow" style="margin:0"></p></div>
      ${archiveNote()}
      <div class="arena" aria-hidden="true"><canvas width="240" height="72"></canvas></div>
     </div>
     <div class="court-r">
      ${gridHTML()}
     </div>
     <div class="court-l2">
      <div class="xo-sel" id="xosel"></div>
      <div class="rail" id="rail" aria-live="polite">
        <div class="slot"></div>
        <div class="meter"><i></i></div>
      </div>
      <div class="answer guess-row" id="inputrow" ${st.done ? "hidden" : ""}>
        <div class="combo">
          <label class="sr-only" for="guess" id="glabel">Player name</label>
          <input id="guess" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="sugg" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="go" placeholder="Type a player's name">
          <ul id="sugg" class="sugg" role="listbox" aria-label="Matching players" hidden></ul>
        </div>
        <button class="btn" id="go" type="button">Guess</button>
      </div>
      <div class="hint" id="hint"></div>
      <div class="xo-foot"><button class="pass" id="endgame" type="button" hidden>End game</button></div>
     </div>
    </section>`;
  stage = createStage(app.querySelector(".arena canvas"), { reduceMotion: reducedMotion() });
  stage.setTicker(tickerText());
  stage.setClockText(clockText());
  const rail = document.getElementById("rail");

  const gridEl = document.getElementById("grid");
  gridEl.addEventListener("click", (e) => {
    const b = e.target.closest(".xo-cell");
    if (b) onCell(Number(b.dataset.cell));
  });
  // a logo that can't load gives way to the team's name (image errors don't bubble, so catch them on the way down)
  gridEl.addEventListener("error", (e) => {
    const h = e.target.matches(".xo-logo") && e.target.closest(".xo-h");
    if (h) h.innerHTML = labelHTML(["", e.target.alt], h.classList.contains("col") ? "col" : "row");
  }, true);

  if (st.done) {
    revealed = true;
    selected = -1;
    paintGrid();
    rail.hidden = true; // the done panel carries the result
    stage.reveal(endReveal(true));
    mountActions();
    return;
  }

  active = true;
  selected = firstOpen();
  paintGrid();
  rail.querySelector(".slot").innerHTML = idleSlot();
  rail.querySelector(".meter i").style.transform = `scaleX(${Math.max(0.02, summarize(st).filled / CELLS)})`;
  wireInput();
  wireEnd();
  document.getElementById("guess").focus({ preventScroll: true });
}

// ---------------------------------------------------------------- grid painting
function cellContent(i) {
  const f = filledShots(st).get(i);
  const rc = `Row ${rowShort(i)}, column ${colShort(i)}`;
  if (f) {
    const p = byId.get(f.id);
    const { first, last } = nameParts(p ? p[R.name] : "");
    const b = band(f.pts);
    const len = last.length;
    return {
      cls: `filled b-${b}${len >= 12 ? " xlong" : len >= 9 ? " long" : ""}`,
      label: `${rc}: ${p ? p[R.name] : "player"}, ${f.pts} points`,
      title: p ? p[R.name] : "",
      html: `<span class="xo-last">${esc(last)}</span>${first ? `<span class="xo-first">${esc(first)}</span>` : ""}<span class="xo-pts">${f.pts}</span>`,
    };
  }
  if (st.done && cellIds[i] && cellIds[i].length) {
    // example answer: the most famous fit who isn't already on this grid
    const used = usedIds(st);
    const free = cellIds[i].filter((id) => !used.has(id));
    const ex = cellInfo(free.length ? free : cellIds[i], fameOf).most;
    const p = byId.get(ex);
    const { first, last } = nameParts(p ? p[R.name] : "");
    const len = last.length;
    return {
      cls: `ghost${len >= 12 ? " xlong" : len >= 9 ? " long" : ""}`,
      label: `${rc}: empty. Example answer: ${p ? p[R.name] : ""}`,
      title: p ? `Example: ${p[R.name]}` : "",
      html: `<span class="xo-last">${esc(last)}</span>${first ? `<span class="xo-first">${esc(first)}</span>` : ""}<span class="xo-eg">e.g.</span>`,
    };
  }
  return { cls: "open", label: `${rc}: empty`, title: "", html: `<span class="xo-plus" aria-hidden="true">+</span>` };
}

function paintCell(i, pop = false) {
  const b = document.querySelector(`.xo-cell[data-cell="${i}"]`);
  if (!b) return;
  const c = cellContent(i);
  const was = b.classList.contains("filled");
  b.className = `xo-cell ${c.cls}${i === selected ? " sel" : ""}`;
  if (pop && c.cls.startsWith("filled") && !was && !reducedMotion()) b.classList.add("pop");
  b.innerHTML = c.html;
  b.setAttribute("aria-label", c.label);
  b.setAttribute("aria-pressed", String(i === selected));
  if (c.title) b.title = c.title; else b.removeAttribute("title");
}

function paintHeaders() {
  document.querySelectorAll(".xo-h").forEach((h) => {
    const on = selected >= 0 && (h.dataset.row !== undefined ? +h.dataset.row === rowOf(selected) : +h.dataset.col === colOf(selected));
    h.classList.toggle("hl", on);
  });
}

function paintGrid(pop = false) {
  for (let i = 0; i < CELLS; i++) paintCell(i, pop);
  paintHeaders();
  const s = summarize(st);
  const left = document.getElementById("shotsleft");
  if (left) left.textContent = s.shotsLeft;
  const grid_ = document.getElementById("grid");
  if (grid_) grid_.setAttribute("aria-label", `Crossover grid, ${plural(s.shotsLeft, "shot", "shots")} left`);
  document.getElementById("eyebrow").textContent = st.done
    ? `${current.label} · final`
    : `${current.label} · ${s.filled} of ${CELLS} filled`;
  const eg = document.getElementById("endgame");
  if (eg) eg.hidden = st.done || st.shots.length < 1;
  renderSel();
}

function renderSel() {
  const el = document.getElementById("xosel");
  if (!el) return;
  const input = document.getElementById("glabel");
  if (selected < 0) {
    el.innerHTML = st.done ? `<p class="muted xo-tip">Tap any square to see who else fit.</p>` : "";
    return;
  }
  if (input) input.textContent = `Player for ${pairShort(selected)}`;
  let html = `<p class="xo-crit"><span class="sr-only">Selected square: </span>${esc(pairFull(selected))}</p>`;
  if (st.done) {
    const info = cellInfo(cellIds[selected] || [], fameOf);
    if (info.count) {
      html += `<div class="xo-info" role="status"><b>${plural(info.count, "player fits", "players fit")}</b> · Most famous: ${esc(nameOf(info.most))} · Deepest cut: ${esc(nameOf(info.deepest))}</div>`;
    } else html += `<div class="xo-info" role="status">No player fits this square.</div>`;
  }
  el.innerHTML = html;
}

// Select a square. railToo: refresh the rail's idle text (not when a verdict is being shown).
function select(i, { focus = false, rail = true } = {}) {
  const prev = selected;
  selected = i;
  if (prev >= 0 && prev !== i) paintCell(prev);
  if (i >= 0) paintCell(i);
  paintHeaders();
  renderSel();
  if (!st.done && rail) {
    const r = document.getElementById("rail");
    if (r) railSet(r, idleSlot(), false, summarize(st).filled / CELLS);
  }
  if (focus && !st.done) {
    const g = document.getElementById("guess");
    if (g) g.focus();
  }
}

function onCell(i) {
  if (landFn) flush();
  if (revealed && stage && !landing && !st.done) { stage.idle(); revealed = false; }
  if (st.done) {
    select(selected === i ? -1 : i);
    return;
  }
  const f = filledShots(st).get(i);
  if (f) { toast(`${nameOf(f.id)} · ${f.pts} points`); return; }
  select(i, { focus: true });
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
    if (i >= 0) input.setAttribute("aria-activedescendant", `opt-${sug[i][R.id]}`);
    else input.removeAttribute("aria-activedescendant");
  };
  const open = () => {
    sug = suggest(input.value, players, [...usedIds(st)], 5);
    list.innerHTML = sug.map((p) => `<li role="option" id="opt-${p[R.id]}" aria-selected="false"><span class="nm">${esc(p[R.name])}</span><span class="meta">${esc(years(p))}</span></li>`).join("");
    act = -1;
    input.removeAttribute("aria-activedescendant");
    list.hidden = sug.length === 0;
    input.setAttribute("aria-expanded", String(sug.length > 0));
  };

  // ids: every player the input could mean.
  const submit = (ids) => {
    if (!active) return;
    if (landFn) flush();
    if (st.done || selected < 0) return;
    hint("");
    close();
    const res = judge(st, selected, ids, cellIds[selected] || [], fameOf);
    if (res.reason === "used") { toast("Already used in this grid"); return; }
    if (res.reason === "unresolved") { toast("Couldn't find a player by that name"); return; }
    const over = takeShot(selected, res);
    if (!over) { input.value = ""; input.focus(); }
  };

  const submitText = () => {
    if (act >= 0 && sug[act]) return submit([sug[act][R.id]]);
    const r = resolve(rindex, input.value);
    if (r.ids.length) return submit(r.ids);
    const cur = suggest(input.value, players, [...usedIds(st)], 5);
    if (cur.length === 1) return submit([cur[0][R.id]]);
    if (!input.value.trim()) return hint("Type a player's name.");
    if (cur.length) return hint("Pick a player from the list.");
    toast("Couldn't find a player by that name");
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
    submit([Number(li.id.slice(4))]);
  });
  list.addEventListener("click", (e) => {
    const li = e.target.closest("li[role=option]");
    if (!li || Date.now() - lastPick < 600) return;
    submit([Number(li.id.slice(4))]);
  });
  const go = document.getElementById("go");
  go.addEventListener("pointerdown", (e) => e.preventDefault()); // keep focus (and the active option) in the input
  go.onclick = () => { submitText(); if (active) input.focus(); };
}

function wireEnd() {
  const b = document.getElementById("endgame");
  const reset = () => { b.textContent = "End game"; b.removeAttribute("data-armed"); clearTimeout(endTimer); endTimer = null; };
  b.onclick = () => {
    if (!active || st.done) return;
    if (!b.dataset.armed) {
      b.dataset.armed = "1";
      b.textContent = "Tap again to end";
      endTimer = setTimeout(reset, 4000);
      return;
    }
    reset();
    if (landFn) flush();
    endGame();
  };
}

// ---------------------------------------------------------------- shot choreography
function flush() {
  clearTimeout(landing);
  landing = null;
  if (landFn) { const f = landFn; landFn = null; f(); }
}

function reelFor(cell, exceptId) {
  const pool = (cellIds[cell] || []).filter((id) => id !== exceptId);
  const out = [];
  for (let i = 0; i < 10 && pool.length; i++) out.push(nameOf(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]).toUpperCase());
  return out;
}

// Names from across the whole grid, for the end-of-game reel.
function reelAny() {
  const pool = [...new Set(cellIds.flat())];
  const out = [];
  for (let i = 0; i < 10 && pool.length; i++) out.push(nameOf(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]).toUpperCase());
  return out;
}

function endReveal(instant) {
  const s = summarize(st);
  const party = s.total >= 450 || s.filled >= CELLS;
  return {
    reel: reelAny(), final: `GRID ${s.filled}/${CELLS}`, sub: `${s.total} PTS`,
    points: party ? 100 : Math.min(40, s.filled * 5), miss: s.filled === 0, instant,
  };
}

function mountActions() {
  const row = document.getElementById("inputrow");
  const s = summarize(st);
  const f = [...filledShots(st).values()];
  const deepest = f.length ? f.reduce((a, b) => (b.pts > a.pts ? b : a)) : null;
  const a = document.createElement("div");
  a.className = "xo-end";
  a.id = "actions";
  a.innerHTML = `<div class="xo-result">
      <div class="total"><b>${s.total}</b><span class="muted">of ${MAX_POINTS}</span></div>
      <ul class="xo-facts">
        <li><b>${s.filled}</b> of ${CELLS} squares filled</li>
        <li>Deepest cut: ${deepest ? `<b>${esc(nameOf(deepest.id))}</b> · ${deepest.pts}` : "none"}</li>
      </ul>
    </div>
    <div class="scout-actions"><button class="btn" id="share" type="button">Share result</button>
    <a class="ghost" href="#archive">Archive</a><a class="ghost" href="../">All games</a></div>`;
  if (row) row.replaceWith(a);
  else if (!document.getElementById("actions")) document.getElementById("hint").before(a);
  const eg = document.getElementById("endgame");
  if (eg) eg.hidden = true;
  const hintEl = document.getElementById("hint");
  hintEl.textContent = current.live ? `Next grid in ${untilMidnight()}` : "";
  hintEl.classList.add("next");
  document.getElementById("share").onclick = doShare;
}

async function doShare() {
  const label = current.kind === "pre" ? `Crossover · Preseason ${current.n}` : `Crossover #${current.n}`;
  const text = shareText({ label, state: st, url: SITE_URL });
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); toast("Copied to clipboard"); }
  } catch { /* cancelled */ }
}

function recordHistory() {
  const h = load("history", {});
  h[current.n] = summarize(st).total;
  save("history", h);
}

function finish() {
  st.done = true;
  active = false;
  clearTimeout(endTimer);
  endTimer = null;
  persist();
  if (current.live) recordHistory();
}

// Land the end of the game on the board and the rail.
function landEnd(instant) {
  const rail = document.getElementById("rail");
  const s = summarize(st);
  stage.reveal(endReveal(instant));
  revealed = true;
  mountActions();
  const land = () => {
    landing = null;
    landFn = null;
    if (!rail || !rail.isConnected) return;
    selected = -1;
    paintGrid(true);
    rail.hidden = true; // the done panel below carries the result; a second summary just repeats it
    const sh = document.getElementById("share");
    if (sh) sh.focus(); // focus arrives with the verdict
  };
  if (instant) return land();
  landFn = land;
  landing = setTimeout(land, REEL_MS);
}

function endGame() {
  finish();
  landEnd(reducedMotion());
}

// Spends a shot on `cell` with a judged result. Returns true when the game ended with it.
function takeShot(cell, res) {
  st.started = true;
  st.shots.push({ cell, id: res.id, pts: res.pts });
  const over = summarize(st).done;
  if (over) finish();
  else persist();
  if (over) active = false;

  const instant = reducedMotion();
  const p = byId.get(res.id);
  const rail = document.getElementById("rail");
  document.getElementById("hint").textContent = "";

  if (over) {
    if (!instant) {
      railSet(rail, `<span class="vchip">Review</span><div class="main"><div class="t">${esc(p[R.name])}</div><div class="s">Checking the tape…</div></div>`, false, null)
        .setAttribute("aria-hidden", "true");
    }
    landEnd(instant);
    return true;
  }

  stage.reveal({
    reel: reelFor(cell, res.id), final: p[R.name], miss: !res.ok, instant,
    sub: res.ok ? `+${res.pts}${res.pts >= 90 ? " DEEP CUT" : ""}` : undefined,
    points: res.pts,
  });
  revealed = true;

  const land = () => {
    landing = null;
    landFn = null;
    if (!rail.isConnected) return;
    stage.setClockText(clockText());
    if (res.ok) {
      selected = firstOpen(cell + 1);
      paintGrid(true);
      const slot = railSet(rail, hitSlot(res, p), false, summarize(st).filled / CELLS);
      const cu = slot.querySelector(".cu");
      if (cu) countUp(cu, res.pts, 500);
    } else {
      paintGrid();
      railSet(rail, wrongSlot(p, cell), true, summarize(st).filled / CELLS);
    }
  };

  if (instant) { land(); return false; }
  railSet(rail, `<span class="vchip">Review</span><div class="main"><div class="t">${esc(p[R.name])}</div><div class="s">Checking the tape…</div></div>`, false, null)
    .setAttribute("aria-hidden", "true");
  landFn = land;
  landing = setTimeout(land, REEL_MS);
  return false;
}

// ---------------------------------------------------------------- archive / how / stats
const daysShort = (n) => dateForDay(n).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

function archiveRow(p) {
  const raw = load(p.storageKey, null);
  const s = sanitizeState(raw);
  let res;
  if (summarize(s).done && s.started) res = `<span class="res done">${summarize(s).total} pts</span>`;
  else if (s.started) res = `<span class="res play">In progress</span>`;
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
    : `<p class="muted">Your first past grid arrives tomorrow.</p>`;
  const pre = schedule.preseason || [];
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">Archive</p>
      <h2>Past days</h2>
      ${pastHTML}
    </section>
    <section class="card">
      <h2>Preseason</h2>
      <p class="muted">${pre.length} extra grids to play any time. They never count toward your streak or stats.</p>
      <div class="alist">${pre.map((_, k) => archiveRow(makePuzzle("pre", k + 1))).join("")}</div>
    </section>`;
}

function renderHow() {
  teardown();
  setNav("how");
  document.getElementById("puzzle-tag").textContent = `#${today}`;
  const sw = (cls, v, cap) => `<div class="ex-cell"><span class="xo-swatch ${cls}">${v}</span><span class="cap">${cap}</span></div>`;
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">How to play</p>
      <h2>Fill the 3×3 grid with ${SHOTS} shots.</h2>
      <p>Every square sits where a row and a column meet. Name an NBA player, past or present, who fits both.</p>
      <ul class="how-list">
        <li><b>Pick a square</b>, then type a player's name and choose from the list. A logo means he played for that team; other headers are a short version. The full wording appears under the grid.</li>
        <li><b>${SHOTS} shots for the whole grid.</b> Every guess uses one, right or wrong. A wrong guess leaves the square open. A name we can't find, or a player already on your grid, doesn't cost a shot.</li>
        <li><b>Each player once.</b> The same player can't fill two squares.</li>
        <li><b>Rarer scores more.</b> A square scores 1 to 100 by how famous your player is among everyone who fits it: the most famous fit scores 1, the deepest cut scores 100. A full grid is worth up to ${MAX_POINTS}.</li>
      </ul>
      <div class="ex-row" aria-label="Score colours">
        ${sw("b-deep", "90+", "Deep cut")}
        ${sw("b-bench", "60+", "Bench")}
        ${sw("b-rotation", "25+", "Rotation")}
        ${sw("b-star", "1+", "Star")}
      </div>
      <p class="muted">The grid ends when all nine squares are filled or the shots run out. You can also end it early with the End game link. Afterwards, tap any square to see how many players fit, the most famous and the deepest cut.</p>
      <div class="row" style="margin-top:8px"><button class="btn" id="back" type="button">Back to today</button></div>
    </section>`;
  document.getElementById("back").onclick = () => navigate("");
}

function renderStats() {
  teardown();
  setNav("stats");
  document.getElementById("puzzle-tag").textContent = `#${today}`;
  const history = load("history", {}) || {};
  const filledByDay = {};
  for (const d of Object.keys(history)) {
    const raw = load(`day:${d}`, null);
    if (raw) filledByDay[d] = summarize(sanitizeState(raw)).filled;
  }
  const s = summarizeCrossover(history, today, filledByDay);
  const max = Math.max(1, ...s.dist);
  const bars = s.dist.map((v, k) => {
    const scale = v ? Math.max(0.04, v / max) : 0;
    return `<div class="drow"><span class="sr-only">${SCORE_BANDS[k]} points: ${plural(v, "game", "games")}</span><span class="k" aria-hidden="true">${SCORE_BANDS[k]}</span><span class="track" aria-hidden="true"><span class="bar" style="transform:scaleX(${scale})"></span></span><b aria-hidden="true">${v}</b></div>`;
  }).join("");
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">Your stats · this device</p>
      <div class="stats xo-stats">
        <div class="stat"><b>${s.played}</b><span>Played</span></div>
        <div class="stat"><b>${s.avg}</b><span>Average score</span></div>
        <div class="stat"><b>${s.best}</b><span>Best score</span></div>
        <div class="stat"><b>${s.avgFilled}</b><span>Avg squares filled</span></div>
        <div class="stat"><b>${s.streak}</b><span>Streak</span></div>
        <div class="stat"><b>${s.maxStreak}</b><span>Max streak</span></div>
      </div>
      <h2 style="margin-top:22px">Score distribution</h2>
      ${s.played ? `<div class="dist xo-dist">${bars}</div>`
        : `<p class="muted">No games yet. Finish today's grid and your stats start here.</p>`}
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
    const [pl, pr, sch] = await Promise.all([get("players.json"), get("prompts.json"), get("crossover-schedule.json")]);
    players = pl;
    schedule = sch;
    byId = new Map(players.map((p) => [p[R.id], p]));
    promptsByText = new Map(pr.map((p) => [p.t, p]));
    rindex = buildIndex(players.map((p) => ({ id: p[R.id], name: p[R.name] })));
  } catch {
    app.innerHTML = `<section class="card"><h2>Couldn't load the grid</h2><p>Check your connection and refresh.</p></section>`;
    return;
  }
  const hashFor = { play: "", archive: "#archive", how: "#how", stats: "#stats" };
  document.querySelectorAll(".nav button").forEach((b) => (b.onclick = () => navigate(hashFor[b.dataset.view])));
  window.addEventListener("hashchange", route);
  route();
}

boot();
