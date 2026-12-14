import { buildIndex, resolve, suggestNames } from "./match.js";
import { scoreAnswer, band } from "./score.js";
import { localDayNumber, promptsForDay, dateForDay, archiveDays, PER_DAY } from "./daily.js";
import { shareText, LEGEND } from "./share.js";
import { summarize } from "./stats.js";
import { createStage, reelNames, REEL_MS, spriteSVG, SKIN } from "./jumbotron.js";

const SHOT_CLOCK = 24;
const KEY = "deepbench:v1";
const SITE_URL = "https://anoopibrampur.github.io/deep-bench/cuts/";

const app = document.getElementById("app");
const CATS = {
  team: "Franchise", "team-era": "Franchise · era", "two-teams": "Journeyman", era: "Era",
  college: "College", "draft-team": "Draft", draft: "Draft", season: "Season mark",
  "team-season": "Franchise · season", career: "Career", name: "Name game", awards: "Hardware", titles: "Rings",
  teammate: "Teammates", winners: "Team record",
};

let players, prompts, schedule, preseason, index, todays;
let names = []; // unique display names, for the suggestion list
let today = 1; // real puzzle number for the local date, refreshed on every route
// The puzzle on screen: {kind:"day"|"pre", n, label, dateText, storageKey, live}
let current = null;
let statsAsOf = "";

// The build writes a balanced 2-year schedule; past its end, fall back to a seeded walk.
function todaysPrompts(d) {
  if (schedule && d >= 1 && d <= schedule.length) return schedule[d - 1];
  return promptsForDay(d, prompts.length, Math.min(PER_DAY, prompts.length));
}
let timer = null;
let stage = null; // the jumbotron on screen, if any
let landing = null; // pending timeout that lands the rail's verdict with the board

// ---------------------------------------------------------------- storage
function load(k, fallback) {
  try { return JSON.parse(localStorage.getItem(`${KEY}:${k}`)) ?? fallback; } catch { return fallback; }
}
function save(k, v) {
  try { localStorage.setItem(`${KEY}:${k}`, JSON.stringify(v)); } catch { /* private mode */ }
}
const getState = () => load(current.storageKey, { answers: [], startedAt: null });
const setState = (s) => save(current.storageKey, s);

// ---------------------------------------------------------------- helpers
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fameOf = (id) => players[id][1];
const years = (id) => (players[id][2] === players[id][3] ? `${players[id][2]}` : `${players[id][2]}–${players[id][3]}`);
const JERSEY = { deep: "#70d7e5", bench: "#34d399", rotation: "#ffd166", star: "#fb923c", miss: "#475569" };
// Four franchises came over from the ABA in 1976; those seasons aren't NBA records.
const abaNote = (pr) => (["team", "team-era", "two-teams", "team-season"].includes(pr.c) && /Nuggets|Pacers|Nets|Spurs/.test(pr.t)
  ? `<p class="muted aba-note">NBA seasons only. ABA years don't count.</p>` : "");
// prompts renamed since someone may have saved a game: same question, wider answers
const sameQ = (t) => t.replace(/^Was drafted out of /, "Went to college at ");
const total = (answers) => answers.reduce((s, a) => s + a.points, 0);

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

function stopTimer() {
  if (timer) clearInterval(timer);
  timer = null;
}

function stopStage() {
  if (stage) stage.stop();
  stage = null;
}

// Every route/render starts from here so timers and stages never stack.
function teardown() {
  stopTimer();
  stopStage();
  clearTimeout(landing);
  landing = null;
}

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const coarse = () => matchMedia("(pointer: coarse)").matches;
const laptop = () => matchMedia("(min-width: 960px)").matches;
const NAME_OFF = "Suggestions are off for name prompts.";

// ---------------------------------------------------------------- views
function render() {
  teardown();
  setNav(current.live ? "play" : "archive");
  let s = getState();
  const stale = s.answers.some((a, k) => a.q && todays[k] && sameQ(a.q) !== sameQ(todays[k].t));
  if (stale && s.answers.length < todays.length) {
    s = { answers: [], startedAt: null }; // puzzle data changed mid-game: start fresh
    setState(s);
  }
  if (s.answers.length >= todays.length) return renderBox(s);
  if (s.answers.length === 0 && !s.startedAt) return renderIntro();
  return renderQuestion(s);
}

function renderIntro() {
  const played = Object.keys(load("history", {})).length;
  app.innerHTML = `
    <section class="card court court-intro">
     <div class="court-l">
      <p class="eyebrow">${eyebrow()}</p>
      ${archiveNote()}
      <div class="arena lap" aria-hidden="true"><canvas width="240" height="72"></canvas></div>
     </div>
     <div class="court-r">
      <h1>Go to the <span class="grad-text">deep bench.</span></h1>
      <p>Seven prompts. Name one NBA player who fits each. Anyone can name the superstar — the points are at the end of the bench.</p>
      <ol class="rules">
        <li><span class="n">24</span><div><b>Shot clock.</b><p class="muted">24 seconds per prompt. Type a name and hit enter.</p></div></li>
        <li><span class="n">100</span><div><b>Rarity pays.</b><p class="muted">The most famous player who fits scores 1. The most obscure scores 100.</p></div></li>
        <li><span class="n">0</span><div><b>Wrong is zero.</b><p class="muted">Typos are fine. A player who doesn't fit, or no answer, scores nothing.</p></div></li>
      </ol>
      <div class="example" aria-label="Example">
        <span class="muted" style="grid-column:1/-1">Example: <i>Played for the Boston Celtics</i></span>
        <span>Larry Bird</span><span class="pts">1</span>
        <span>Brian Scalabrine</span><span class="pts">~46</span>
        <span>Don Eliason <span class="muted">(one season, 1946–47)</span></span><span class="pts">~100</span>
      </div>
      <div class="row">
        <button class="btn" id="start">Tip off</button>
        ${current.live
          ? `${played ? `<button class="ghost" data-go="stats">Your stats</button>` : ""}<button class="ghost" data-go="archive">Archive</button>`
          : `<button class="ghost" data-go="archive">Back to archive</button>`}
      </div>
     </div>
    </section>`;
  document.getElementById("start").onclick = () => {
    setState({ answers: [], startedAt: Date.now() });
    render();
  };
  bindGo();
  if (!laptop()) return;
  stage = createStage(app.querySelector(".arena canvas"), { reduceMotion: reducedMotion() });
  stage.setTicker("DEEP CUTS · SEVEN PROMPTS · 24 SECONDS EACH");
  stage.setClockText(current.live ? "TODAY'S PUZZLE" : current.kind === "pre" ? "PRESEASON PUZZLE" : "ARCHIVE PUZZLE");
}

// One "Your shots" row. Static rows are already visible (`in`); animated ones get `in` after landing.
function shotRow(a, k, isHot, isStatic) {
  const b = band(a.points);
  const hasId = a.id !== null && a.id !== undefined;
  const name = hasId ? esc(a.name || players[a.id][0])
    : a.how === "pass" ? "Passed" : a.how === "timeout" ? "Shot clock" : esc(a.typed || "");
  const chip = hasId ? `<span class="chip">${years(a.id)}</span>` : "";
  const q = a.q || (todays[k] && todays[k].t) || "";
  const pts = a.points > 0 ? `+${a.points}` : "0";
  return `<div class="shot ${b}${isStatic ? " in" : ""}${isHot ? " hot" : ""}">
      ${spriteSVG(JERSEY[b], SKIN[k % 4])}
      <div class="who"><div class="nm"><span class="nt">${name}</span>${chip}</div><div class="st">Q${k + 1} · ${esc(q)}</div></div>
      <span class="pts">${pts}</span>
    </div>`;
}

function renderQuestion(s) {
  const i = s.answers.length;
  const pr = todays[i];
  if (!s.startedAt) {
    s.startedAt = Date.now();
    setState(s);
  }
  const left = () => Math.max(0, Math.ceil(SHOT_CLOCK - (Date.now() - s.startedAt) / 1000));
  const runTotal = total(s.answers);
  const pips = todays.map((_, k) => `<span class="pip ${k < i ? "done" : k === i ? "on" : ""}"></span>`).join("");
  const noSugg = pr.c === "name"; // typing a letter would list the answers
  const slots = todays.slice(i).map((_, k) => `<div class="shot-slot" aria-hidden="true">Q${i + k + 1}</div>`).join(""); // laptops only
  app.innerHTML = `
    <section class="card dc-card court">
     <div class="court-l">
      <div class="q-head">
        <div>
          <div class="pips" aria-label="Prompt ${i + 1} of ${todays.length}">${pips}</div>
          <p class="eyebrow" style="margin:10px 0 0">Prompt ${i + 1} of ${todays.length}</p>
        </div>
      </div>
      <div class="arena" aria-hidden="true"><canvas width="240" height="72"></canvas></div>
     </div>
     <div class="court-r">
      <span class="chip">${esc(CATS[pr.c] || pr.c)}</span>
      <p class="prompt-lead">Name a player who…</p>
      <p class="prompt-text">${esc(pr.t)}</p>
      ${abaNote(pr)}
      <div class="rail" id="rail" aria-live="polite">
        <div class="slot">
          <span class="vchip">Q${i + 1} / ${todays.length}</span>
          <div class="main"><div class="t wrap">Name one. The rarer the player, the more points.</div>
            <div class="s">Total so far: ${runTotal}</div></div>
          <div class="p${left() <= 5 ? " low" : ""}" aria-hidden="true"><span id="clocknum">${left()}</span><small>shot clock</small></div>
        </div>
        <div class="meter"><i></i></div>
      </div>
      <span class="sr-only" id="shotclock" role="timer" aria-label="${left()} seconds left"></span>
      <form class="answer" id="form" autocomplete="off">
        <div class="combo">
          <input id="guess" name="guess" type="text" placeholder="Type a player's name" aria-label="Player name"
            role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="sugg" autocomplete="off"
            autocapitalize="words" autocorrect="off" spellcheck="false" enterkeyhint="go">
          <ul id="sugg" class="sugg" role="listbox" aria-label="Matching players" hidden></ul>
        </div>
        <button class="btn" id="shoot" type="submit">Shoot</button>
      </form>
      <div class="hint" id="hint"></div>
      <button class="pass" id="pass" type="button">Pass</button>
     </div>
     <div class="court-l2">
      <section class="shots-wrap" id="shots-wrap"${s.answers.length ? "" : " hidden"}>
        <p class="eyebrow">Your shots</p>
        <div class="shots" id="shots">${s.answers.map((a, k) => shotRow(a, k, k === s.answers.length - 1, true)).join("")}${slots}</div>
      </section>
     </div>
    </section>`;
  stage = createStage(app.querySelector(".arena canvas"), { reduceMotion: reducedMotion() });
  stage.setTicker(`${CATS[pr.c] || pr.c} · ${pr.t}`.toUpperCase());
  stage.setClock(left());
  const input = document.getElementById("guess");
  const hint = document.getElementById("hint");
  const list = document.getElementById("sugg");
  const card = app.querySelector(".dc-card");
  const baseHint = noSugg ? NAME_OFF : "";
  hint.textContent = baseHint;

  let finished = false;
  let sug = [];
  let act = -1;
  // As many rows as fit between the box and the bottom of what's on screen (above a phone's keyboard), 3 to 6.
  const limit = () => {
    const vv = window.visualViewport;
    const bottom = vv ? vv.offsetTop + vv.height : innerHeight;
    const room = bottom - input.getBoundingClientRect().bottom - 28;
    return Math.max(3, Math.min(6, Math.floor(room / (coarse() ? 44 : 40))));
  };
  const suggestions = () => (noSugg || finished ? [] : suggestNames(input.value, names, limit()));
  const close = () => {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    act = -1;
  };
  const setActive = (k) => {
    act = k;
    [...list.children].forEach((li, j) => li.setAttribute("aria-selected", String(j === k)));
    if (k >= 0) input.setAttribute("aria-activedescendant", `opt-${k}`);
    else input.removeAttribute("aria-activedescendant");
  };
  const open = () => {
    sug = suggestions();
    list.innerHTML = sug.map((n, k) => `<li role="option" id="opt-${k}" aria-selected="false"><span class="nm">${esc(n)}</span></li>`).join("");
    act = -1;
    input.removeAttribute("aria-activedescendant");
    list.hidden = sug.length === 0;
    input.setAttribute("aria-expanded", String(sug.length > 0));
    if (sug.length) list.scrollIntoView({ block: "nearest", behavior: "auto" }); // a short window
  };
  const finish = (answer) => {
    if (finished) return;
    finished = true;
    stopTimer();
    close();
    sug = [];
    if (card.classList.contains("typing")) { // back up to the scoreboard for the reveal
      card.classList.remove("typing");
      window.scrollTo({ top: 0, behavior: "auto" });
    }
    const st = getState();
    answer.q = pr.t;
    if (answer.id !== null && answer.id !== undefined) answer.name = players[answer.id][0]; // survives a reorder of players.json
    st.answers.push(answer);
    st.startedAt = null;
    setState(st);
    if (st.answers.length >= todays.length && current.live) recordHistory(st);
    showResult(answer, st.answers.length >= todays.length, pr, total(st.answers));
  };

  const shoot = (text, r) => {
    const sc = scoreAnswer(r.ids, pr, fameOf);
    finish({ typed: text, id: sc.id, points: sc.points, rank: sc.rank, of: sc.of, how: sc.fit ? "fit" : "wrong" });
  };
  // A picked name goes the same way as typing it, so namesakes behave the same.
  const pick = (name) => {
    if (finished) return;
    input.value = name;
    close();
    const r = resolve(index, name);
    if (r.ids.length) shoot(name, r);
  };

  const attempt = (final) => {
    if (finished) return;
    if (act >= 0 && sug[act]) return pick(sug[act]);
    const text = input.value.trim();
    if (!text) {
      if (final) finish({ typed: "", id: null, points: 0, how: "timeout" });
      return;
    }
    const r = resolve(index, text);
    if (r.ids.length) return shoot(text, r);
    const near = suggestions(); // typed text matched nothing: a single suggestion is what they meant
    if (near.length === 1) return pick(near[0]);
    if (final) return finish({ typed: text, id: null, points: 0, how: "unknown" });
    if (near.length) {
      hint.textContent = r.how === "ambiguous"
        ? "More than one player goes by that. Add a first name or pick from the list."
        : "Keep typing, or pick a player from the list.";
      return open();
    }
    hint.textContent = r.how === "ambiguous"
      ? "More than one player goes by that. Add a first name."
      : "Can't find an NBA player by that name. Check the spelling.";
    input.select();
  };

  document.getElementById("form").onsubmit = (e) => { e.preventDefault(); attempt(false); };
  input.oninput = () => { hint.textContent = baseHint; open(); };
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (finished) return;
      if (list.hidden) open();
      if (!sug.length) return;
      const len = sug.length;
      setActive(e.key === "ArrowDown" ? (act + 1) % len : act <= 0 ? len - 1 : act - 1);
    } else if (e.key === "Escape") {
      close();
    }
  });
  input.addEventListener("focus", () => {
    if (finished) return;
    if (input.value.trim()) open();
    if (!coarse()) return;
    // a phone's keyboard covers the bottom half: bring the prompt to the top so the list stays visible
    card.classList.add("typing");
    setTimeout(() => {
      const lead = card.querySelector(".prompt-lead");
      if (!finished && lead && document.activeElement === input) lead.scrollIntoView({ block: "start", behavior: "auto" });
    }, 300);
  });
  input.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== input) close(); }, 150));
  // Pressing an option keeps focus (and the list); the click is the shot. Shooting on the press itself
  // would fire while a finger scrolls, and its click would land on whatever replaced the list.
  for (const type of ["pointerdown", "mousedown"]) {
    list.addEventListener(type, (e) => e.preventDefault());
    document.getElementById("shoot").addEventListener(type, (e) => e.preventDefault()); // keep the highlighted option
  }
  list.addEventListener("click", (e) => {
    const li = e.target.closest("li[role=option]");
    const name = li && sug[Number(li.id.slice(4))];
    if (name) pick(name);
  });
  document.getElementById("pass").onclick = () => finish({ typed: "", id: null, points: 0, how: "pass" });
  input.focus();

  let shown = left();
  const tick = () => {
    const l = left();
    if (l !== shown) { // update the DOM once per whole second only
      shown = l;
      const num = document.getElementById("clocknum");
      if (num) {
        num.textContent = l;
        num.parentElement.classList.toggle("low", l <= 5);
      }
      const clock = document.getElementById("shotclock");
      if (clock) clock.setAttribute("aria-label", `${l} seconds left`);
      if (stage) stage.setClock(l);
    }
    if (l <= 0) attempt(true);
  };
  if (left() <= 0) return attempt(true);
  timer = setInterval(tick, 250);
}

function describe(a) {
  if (a.how === "fit") {
    return { cls: "fit", who: `${esc(a.name || players[a.id][0])}<span class="yrs">${years(a.id)}</span>`,
      why: a.points >= 90 ? `Deep cut. ${a.rank} of ${a.of} players who fit, ranked by fame.` : `${ordinal(a.rank)} most famous of ${a.of} players who fit.` };
  }
  if (a.how === "wrong") return { cls: "miss", who: esc(a.name || players[a.id][0]), why: "Real player, but he doesn't fit this prompt." };
  if (a.how === "unknown") return { cls: "miss", who: esc(a.typed), why: "Shot clock ran out before that matched a player." };
  if (a.how === "pass") return { cls: "miss", who: "Passed", why: "No points this time." };
  return { cls: "miss", who: "Shot clock violation", why: "Time ran out." };
}

function ordinal(n) {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function verdictChip(a) {
  if (a.how === "fit") return a.points >= 90 ? `<span class="vchip deep">Deep cut</span>` : `<span class="vchip good">Counted</span>`;
  if (a.how === "pass") return `<span class="vchip">No shot</span>`;
  if (a.how === "timeout") return `<span class="vchip miss">Shot clock</span>`;
  return `<span class="vchip miss">No good</span>`;
}

function revealFinal(a) {
  if (a.how === "pass") return "PASS";
  if (a.how === "timeout") return "SHOT CLOCK";
  if (a.how === "unknown") return a.typed.toUpperCase();
  return (a.name || players[a.id][0]).toUpperCase();
}

// Crossfade the rail's slot: the new one enters from below, the old one leaves upward.
function railSet(rail, html, miss, frac) {
  const old = rail.querySelector(".slot:not(.out)");
  const n = document.createElement("div");
  n.className = "slot pre";
  n.innerHTML = html;
  rail.appendChild(n);
  rail.classList.toggle("miss", miss);
  requestAnimationFrame(() => requestAnimationFrame(() => n.classList.remove("pre")));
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

function showResult(a, last, pr, newTotal) {
  const d = describe(a);
  const shotIdx = getState().answers.length - 1;
  const miss = a.how !== "fit";
  // No suspense for a pass or a timeout: there was no shot to wait on.
  const instant = a.how === "pass" || a.how === "timeout" || reducedMotion();
  const form = document.getElementById("form");
  const rail = document.getElementById("rail");
  document.getElementById("pass").remove();
  document.getElementById("hint").textContent = "";
  const clock = document.getElementById("shotclock");
  if (clock) clock.remove();

  if (stage) {
    stage.reveal({
      reel: reelNames(pr.answers, fameOf, (id) => players[id][0]),
      final: revealFinal(a),
      points: a.points,
      miss,
      instant,
    });
  }

  // Swap the input row for the next button, in place, so the layout doesn't move.
  const row = document.createElement("div");
  row.className = "answer next-row";
  row.style.minHeight = `${form.offsetHeight}px`;
  row.innerHTML = `<button class="btn" id="next" type="button">${last ? "See the box score" : "Next prompt"}</button>`;
  form.replaceWith(row);
  const next = document.getElementById("next");
  next.onclick = () => render();

  const land = () => {
    landing = null;
    if (!rail.isConnected) return;
    // The animated points are decoration; screen readers get one static sentence.
    const sr = `${miss ? "0" : a.points} points. Total ${newTotal}.`;
    const slot = railSet(
      rail,
      `${verdictChip(a)}<div class="main"><div class="t">${d.who}</div><div class="s">${d.why}</div></div>
       <div class="p" aria-hidden="true">${miss ? "0" : `+<span class="cu">0</span>`}<small>total ${newTotal}</small></div>
       <span class="sr-only">${sr}</span>`,
      miss,
      miss ? 1 : a.points / 100,
    );
    const cu = slot.querySelector(".cu");
    if (cu) countUp(cu, a.points, 600);
    const shots = document.getElementById("shots");
    if (shots) {
      shots.querySelectorAll(".shot.hot").forEach((r) => r.classList.remove("hot"));
      const slot = shots.querySelector(".shot-slot"); // there is always one: the prompt just answered
      slot.insertAdjacentHTML("beforebegin", shotRow(a, shotIdx, true, false));
      const nr = slot.previousElementSibling;
      slot.remove();
      document.getElementById("shots-wrap").hidden = false;
      requestAnimationFrame(() => requestAnimationFrame(() => nr.classList.add("in")));
    }
    // Focus arrives with the verdict, so a quick double Enter can't skip past it. Clicking works any time.
    next.focus();
  };

  if (instant) return land();
  // Acknowledge the shot at once, then land the verdict in the rail together with the board.
  railSet(
    rail,
    `<span class="vchip">Shot up</span><div class="main"><div class="t">${d.who}</div>
     <div class="s">Checking the tape…</div></div>`,
    false,
    null,
  ).setAttribute("aria-hidden", "true");
  landing = setTimeout(land, REEL_MS);
}

function recordHistory(s) {
  const h = load("history", {});
  h[current.n] = total(s.answers);
  save("history", h);
}

function boxRow(pr, a) {
  const ans = a.id !== null && a.id !== undefined
    ? `<span class="a">${esc(a.name || players[a.id][0])}</span>${a.how === "wrong" ? ` <span class="muted">(doesn't fit)</span>` : ""}`
    : `<span class="a none">${a.how === "pass" ? "pass" : a.typed ? esc(a.typed) : "no answer"}</span>`;
  return `<tr class="${band(a.points)}"><td><div class="q">${esc(a.q || pr.t)}</div>${ans}</td><td class="pts">${a.points}</td></tr>`;
}

function statsHTML() {
  const st = summarize(load("history", {}), localDayNumber());
  return `<div class="stats">
      <div class="stat"><b>${st.played}</b><span>Played</span></div>
      <div class="stat"><b>${st.streak}</b><span>Streak</span></div>
      <div class="stat"><b>${st.best}</b><span>Best</span></div>
      <div class="stat"><b>${st.avg}</b><span>Average</span></div>
    </div>`;
}

function untilMidnight() {
  const n = new Date();
  const m = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1);
  const mins = Math.round((m - n) / 60000);
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

function renderBox(s) {
  const t = total(s.answers);
  const max = todays.length * 100;
  app.innerHTML = `
    <section class="card court court-box">
     <div class="court-l">
      <p class="eyebrow">${esc(current.label)} · final</p>
      ${archiveNote()}
      <div class="arena lap" aria-hidden="true"><canvas width="240" height="72"></canvas></div>
      <div class="total"><b class="grad-text">${t}</b><span class="muted">/ ${max}</span></div>
      <p>${verdict(t / max)}</p>
     </div>
     <div class="court-r">
      <table class="box">
        <thead><tr><th>Prompt · your answer</th><th class="pts">Pts</th></tr></thead>
        <tbody>${todays.map((pr, k) => boxRow(pr, s.answers[k])).join("")}</tbody>
      </table>
     </div>
     <div class="court-l2">
      <div class="row">
        <button class="btn" id="share">Share result</button>
        ${current.live
          ? `<button class="ghost" data-go="archive">Archive</button><span class="muted" style="font-size:14px">Next puzzle in ${untilMidnight()}</span>`
          : `<button class="ghost" data-go="archive">Back to archive</button>`}
      </div>
     </div>
    </section>
    ${current.live ? `<section class="card">
      <h2>Your stats</h2>
      ${statsHTML()}
    </section>` : ""}`;
  bindGo();
  if (laptop()) {
    stage = createStage(app.querySelector(".arena canvas"), { reduceMotion: reducedMotion() });
    stage.reveal({ final: `${t} PTS`, sub: "FINAL", points: Math.round((t / max) * 100), instant: true });
  }
  document.getElementById("share").onclick = async () => {
    const text = shareText(current.n, s.answers, SITE_URL, shareLabel());
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); toast("Copied to clipboard"); }
    } catch { /* cancelled */ }
  };
}

function verdict(f) {
  if (f >= 0.8) return "Front-office brain. You know where the bodies are buried.";
  if (f >= 0.6) return "Deep-cut specialist. The end of the bench salutes you.";
  if (f >= 0.4) return "Solid rotation player. Some deep cuts, some stars.";
  if (f >= 0.2) return "Starter energy. Try going one name deeper tomorrow.";
  return "All-Star picks only. The bench is waiting for you tomorrow.";
}

function renderHow() {
  teardown();
  setNav("how");
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">How scoring works</p>
      <h2>Fame is measured, not guessed.</h2>
      <p>Every player in NBA history gets a fame score built from career games, points, minutes
        (where the league tracked them) and hardware: All-Star picks, All-NBA teams, MVPs, Finals MVPs and the Hall of Fame.</p>
      <p>For each prompt, your answer is ranked only against the other players who also fit.
        The most famous one scores <b>1</b>, the least famous scores <b>100</b>, and everyone else falls in between.
        So every prompt rewards going one name deeper, no matter how big or small the list is.</p>
      <p>Names are forgiving: accents, Jr./III and small typos are fine, and a last name alone works if only one NBA player ever had it.
        Suggestions appear as you type, in alphabetical order so they never hint at who's rare, and they're off for prompts about names.</p>
      <div class="legend">${LEGEND.map(([sq, l]) => `<span>${sq} ${l}</span>`).join("")}</div>
    </section>
    <section class="card">
      <h2>The fine print</h2>
      <p class="muted">Regular-season stats from stats.nba.com, 1946–47 onward${statsAsOf ? `, current as of ${statsAsOf}` : ""}. Franchise prompts count every city and name a team has had.
        Season marks need 40+ games. Everyone gets the same puzzle on the same local date.</p>
      <button class="btn" data-go="play">Back to today</button>
    </section>`;
  bindGo();
}

function renderStats() {
  teardown();
  setNav("stats");
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">Your stats · this device</p>
      ${statsHTML()}
      <div class="legend">${LEGEND.map(([sq, l]) => `<span>${sq} ${l}</span>`).join("")}</div>
      <div class="row" style="margin-top:20px"><button class="btn" data-go="play">Back to today</button></div>
    </section>`;
  bindGo();
}

function go(view) {
  if (view === "how") return renderHow();
  if (view === "stats") return renderStats();
  if (view === "archive") return navigate("#archive");
  return navigate("");
}

function bindGo() {
  app.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => go(b.dataset.go)));
}

// ---------------------------------------------------------------- archive
function shareLabel() {
  if (current.live) return undefined;
  return current.kind === "pre" ? `Deep Bench Preseason ${current.n}` : `Deep Bench #${current.n} (archive)`;
}

function eyebrow() {
  return current.dateText ? `${esc(current.label)} · ${esc(current.dateText)}` : esc(current.label);
}

function archiveNote() {
  return current.live ? "" : `<p class="archive-note"><span class="pill">Archive</span> Doesn't count toward your streak or stats.</p>`;
}

const dayLong = (n) => dateForDay(n).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
const daysShort = (n) => dateForDay(n).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

function makePuzzle(kind, n) {
  if (kind === "pre") {
    return { kind, n, label: `Preseason ${n}`, dateText: "", storageKey: `pre:${n}`, live: false };
  }
  return { kind, n, label: `Puzzle #${n}`, dateText: dayLong(n), storageKey: `day:${n}`, live: n === today };
}

function promptsOf(p) {
  const ids = p.kind === "pre" ? preseason[p.n - 1] : todaysPrompts(p.n);
  return ids.map((k) => prompts[k]);
}

function setCurrent(p) {
  current = p;
  todays = promptsOf(p);
  document.getElementById("puzzle-tag").textContent = p.kind === "pre" ? `Preseason ${p.n}` : `#${p.n}`;
}

function archiveRow(p) {
  const st = load(p.storageKey, null);
  const size = promptsOf(p).length;
  const done = st && st.answers.length >= size;
  const started = st && !done && (st.answers.length > 0 || st.startedAt);
  const res = done
    ? `<span class="res done">${total(st.answers)}<span class="muted"> / ${size * 100}</span></span>`
    : `<span class="res play">${started ? "Resume" : "Play"} <span aria-hidden="true">→</span></span>`;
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
    : `<p class="muted">Your first past puzzle arrives tomorrow.</p>`;
  const pre = preseason
    ? `<section class="card">
        <h2>Preseason</h2>
        <p class="muted">${preseason.length} extra puzzles to play any time. They never count toward your streak or stats.</p>
        <div class="alist">${preseason.map((_, k) => archiveRow(makePuzzle("pre", k + 1))).join("")}</div>
      </section>`
    : "";
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">Archive</p>
      <h2>Past puzzles</h2>
      ${pastHTML}
    </section>
    ${pre}`;
}

// ---------------------------------------------------------------- routing
// "" = today, "#archive", "#d/N" = past real day, "#p/N" = preseason.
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
  let m = /^#d\/(\d+)$/.exec(h);
  if (m && +m[1] >= 1 && +m[1] < today) {
    setCurrent(makePuzzle("day", +m[1]));
    return render();
  }
  m = /^#p\/(\d+)$/.exec(h);
  if (m && preseason && +m[1] >= 1 && +m[1] <= preseason.length) {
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
    const [p, q, sch, pre] = await Promise.all([
      fetch(new URL("../data/players.json", import.meta.url)).then((r) => r.json()),
      fetch(new URL("../data/prompts.json", import.meta.url)).then((r) => r.json()),
      fetch(new URL("../data/schedule.json", import.meta.url)).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      // optional: a failed preseason fetch only hides the Preseason section
      fetch(new URL("../data/preseason.json", import.meta.url)).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    fetch(new URL("../data/meta.json", import.meta.url)).then((r) => (r.ok ? r.json() : {})).then((m) => { statsAsOf = m.statsAsOf || ""; }).catch(() => {});
    players = p;
    schedule = sch;
    preseason = Array.isArray(pre) && pre.length && pre.every((d) => Array.isArray(d) && d.length) ? pre : null;
    prompts = q.map((x) => ({ ...x, answers: x.a }));
  } catch {
    app.innerHTML = `<section class="card"><h2>Couldn't load the roster</h2><p>Check your connection and refresh.</p></section>`;
    return;
  }
  index = buildIndex(players.map((pl, id) => ({ id, name: pl[0] })));
  names = [...new Set(players.map((pl) => pl[0]))];
  document.querySelectorAll(".nav button").forEach((b) => (b.onclick = () => go(b.dataset.view)));
  window.addEventListener("hashchange", route);
  route();
}

boot();
