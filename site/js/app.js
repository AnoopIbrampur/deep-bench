import { buildIndex, resolve } from "./match.js";
import { scoreAnswer, band } from "./score.js";
import { localDayNumber, promptsForDay, PER_DAY } from "./daily.js";
import { shareText, LEGEND } from "./share.js";
import { summarize } from "./stats.js";

const SHOT_CLOCK = 24;
const KEY = "deepbench:v1";
const SITE_URL = "https://anoopibrampur.github.io/deep-bench/";

const app = document.getElementById("app");
const CATS = {
  team: "Franchise", "team-era": "Franchise · era", "two-teams": "Journeyman", era: "Era",
  college: "College", "draft-team": "Draft", draft: "Draft", season: "Season mark",
  "team-season": "Franchise · season", career: "Career", name: "Name game", awards: "Hardware", titles: "Rings",
};

let players, prompts, schedule, index, day, todays;
let statsAsOf = "";

// The build writes a balanced 2-year schedule; past its end, fall back to a seeded walk.
function todaysPrompts(d) {
  if (schedule && d >= 1 && d <= schedule.length) return schedule[d - 1];
  return promptsForDay(d, prompts.length, Math.min(PER_DAY, prompts.length));
}
let timer = null;

// ---------------------------------------------------------------- storage
function load(k, fallback) {
  try { return JSON.parse(localStorage.getItem(`${KEY}:${k}`)) ?? fallback; } catch { return fallback; }
}
function save(k, v) {
  try { localStorage.setItem(`${KEY}:${k}`, JSON.stringify(v)); } catch { /* private mode */ }
}
const getState = () => load(`day:${day}`, { answers: [], startedAt: null });
const setState = (s) => save(`day:${day}`, s);

// ---------------------------------------------------------------- helpers
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fameOf = (id) => players[id][1];
const years = (id) => (players[id][2] === players[id][3] ? `${players[id][2]}` : `${players[id][2]}–${players[id][3]}`);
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

// ---------------------------------------------------------------- views
function render() {
  stopTimer();
  setNav("play");
  let s = getState();
  const stale = s.answers.some((a, k) => a.q && todays[k] && a.q !== todays[k].t);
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
    <section class="card">
      <p class="eyebrow">Puzzle #${day} · ${new Date().toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</p>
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
        ${played ? `<button class="ghost" data-go="stats">Your stats</button>` : ""}
      </div>
    </section>`;
  document.getElementById("start").onclick = () => {
    setState({ answers: [], startedAt: Date.now() });
    render();
  };
  bindGo();
}

function clockHTML(left) {
  const r = 28, c = 2 * Math.PI * r;
  return `<div class="clock${left <= 5 ? " low" : ""}" id="clock" role="timer" aria-label="${left} seconds left">
      <svg width="64" height="64" viewBox="0 0 64 64"><circle class="track" cx="32" cy="32" r="${r}" fill="none" stroke-width="5"/>
      <circle class="bar" cx="32" cy="32" r="${r}" fill="none" stroke-width="5" stroke-linecap="round"
        stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - left / SHOT_CLOCK)}"/></svg>
      <span>${left}</span></div>`;
}

function renderQuestion(s) {
  const i = s.answers.length;
  const pr = todays[i];
  if (!s.startedAt) {
    s.startedAt = Date.now();
    setState(s);
  }
  const left = () => Math.max(0, Math.ceil(SHOT_CLOCK - (Date.now() - s.startedAt) / 1000));
  const pips = todays.map((_, k) => `<span class="pip ${k < i ? "done" : k === i ? "on" : ""}"></span>`).join("");
  app.innerHTML = `
    <section class="card">
      <div class="q-head">
        <div>
          <div class="pips" aria-label="Prompt ${i + 1} of ${todays.length}">${pips}</div>
          <p class="eyebrow" style="margin:10px 0 0">Prompt ${i + 1} of ${todays.length}</p>
        </div>
        ${clockHTML(left())}
      </div>
      <span class="chip">${esc(CATS[pr.c] || pr.c)}</span>
      <p class="prompt-lead">Name a player who…</p>
      <p class="prompt-text">${esc(pr.t)}</p>
      <form class="answer" id="form" autocomplete="off">
        <input id="guess" name="guess" type="text" placeholder="Type a player's name" aria-label="Player name"
          autocapitalize="words" autocorrect="off" spellcheck="false" enterkeyhint="go">
        <button class="btn" type="submit">Shoot</button>
      </form>
      <div class="hint" id="hint"></div>
      <button class="pass" id="pass" type="button">Pass</button>
      <div id="result"></div>
    </section>`;
  const input = document.getElementById("guess");
  const hint = document.getElementById("hint");
  input.focus();

  let finished = false;
  const finish = (answer) => {
    if (finished) return;
    finished = true;
    stopTimer();
    const st = getState();
    answer.q = pr.t;
    if (answer.id !== null && answer.id !== undefined) answer.name = players[answer.id][0]; // survives a reorder of players.json
    st.answers.push(answer);
    st.startedAt = null;
    setState(st);
    if (st.answers.length >= todays.length) recordHistory(st);
    showResult(answer, st.answers.length >= todays.length);
  };

  const attempt = (final) => {
    const text = input.value.trim();
    if (!text) {
      if (final) finish({ typed: "", id: null, points: 0, how: "timeout" });
      return;
    }
    const r = resolve(index, text);
    if (r.ids.length === 0) {
      if (final) return finish({ typed: text, id: null, points: 0, how: "unknown" });
      hint.textContent = r.how === "ambiguous"
        ? "More than one player goes by that. Add a first name."
        : "Can't find an NBA player by that name. Check the spelling.";
      input.select();
      return;
    }
    const sc = scoreAnswer(r.ids, pr, fameOf);
    finish({ typed: text, id: sc.id, points: sc.points, rank: sc.rank, of: sc.of, how: sc.fit ? "fit" : "wrong" });
  };

  document.getElementById("form").onsubmit = (e) => { e.preventDefault(); attempt(false); };
  input.oninput = () => { hint.textContent = ""; };
  document.getElementById("pass").onclick = () => finish({ typed: "", id: null, points: 0, how: "pass" });

  const tick = () => {
    const l = left();
    const clock = document.getElementById("clock");
    if (clock) clock.outerHTML = clockHTML(l);
    if (l <= 0) attempt(true);
  };
  if (left() <= 0) return attempt(true);
  timer = setInterval(tick, 250);
}

function describe(a) {
  if (a.how === "fit") {
    return { cls: "fit", who: `${esc(a.name || players[a.id][0])} <span class="muted" style="font-weight:400">${years(a.id)}</span>`,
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

function showResult(a, last) {
  const d = describe(a);
  document.getElementById("form").querySelectorAll("input,button").forEach((el) => (el.disabled = true));
  document.getElementById("pass").remove();
  document.getElementById("hint").textContent = "";
  const clock = document.getElementById("clock");
  if (clock) clock.style.opacity = "0.35";
  document.getElementById("result").innerHTML = `
    <div class="result ${d.cls}">
      <span class="who">${d.who}</span>
      <span class="big">${a.points}</span>
      <span class="why">${d.why}</span>
    </div>
    <div class="row" style="margin-top:16px"><button class="btn" id="next">${last ? "See the box score" : "Next prompt"}</button></div>`;
  const next = document.getElementById("next");
  next.focus();
  next.onclick = () => render();
}

function recordHistory(s) {
  const h = load("history", {});
  h[day] = total(s.answers);
  save("history", h);
}

function boxRow(pr, a) {
  const ans = a.id !== null && a.id !== undefined
    ? `<span class="a">${esc(a.name || players[a.id][0])}</span>${a.how === "wrong" ? ` <span class="muted">(doesn't fit)</span>` : ""}`
    : `<span class="a none">${a.how === "pass" ? "pass" : a.typed ? esc(a.typed) : "no answer"}</span>`;
  return `<tr class="${band(a.points)}"><td><div class="q">${esc(a.q || pr.t)}</div>${ans}</td><td class="pts">${a.points}</td></tr>`;
}

function statsHTML() {
  const st = summarize(load("history", {}), day);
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
    <section class="card">
      <p class="eyebrow">Puzzle #${day} · final</p>
      <div class="total"><b class="grad-text">${t}</b><span class="muted">/ ${max}</span></div>
      <p>${verdict(t / max)}</p>
      <table class="box">
        <thead><tr><th>Prompt · your answer</th><th class="pts">Pts</th></tr></thead>
        <tbody>${todays.map((pr, k) => boxRow(pr, s.answers[k])).join("")}</tbody>
      </table>
      <div class="row">
        <button class="btn" id="share">Share result</button>
        <span class="muted" style="font-size:14px">Next puzzle in ${untilMidnight()}</span>
      </div>
    </section>
    <section class="card">
      <h2>Your stats</h2>
      ${statsHTML()}
    </section>`;
  document.getElementById("share").onclick = async () => {
    const text = shareText(day, s.answers, SITE_URL);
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
  stopTimer();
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
        There's no autocomplete. That would give the answers away.</p>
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
  stopTimer();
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
  return render();
}

function bindGo() {
  app.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => go(b.dataset.go)));
}

// ---------------------------------------------------------------- boot
async function boot() {
  try {
    const [p, q, sch] = await Promise.all([
      fetch("data/players.json").then((r) => r.json()),
      fetch("data/prompts.json").then((r) => r.json()),
      fetch("data/schedule.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    fetch("data/meta.json").then((r) => (r.ok ? r.json() : {})).then((m) => { statsAsOf = m.statsAsOf || ""; }).catch(() => {});
    players = p;
    schedule = sch;
    prompts = q.map((x) => ({ ...x, answers: x.a }));
  } catch {
    app.innerHTML = `<section class="card"><h2>Couldn't load the roster</h2><p>Check your connection and refresh.</p></section>`;
    return;
  }
  index = buildIndex(players.map((pl, id) => ({ id, name: pl[0] })));
  day = localDayNumber();
  todays = todaysPrompts(day).map((k) => prompts[k]);
  document.getElementById("puzzle-tag").textContent = `#${day}`;
  document.querySelectorAll(".nav button").forEach((b) => (b.onclick = () => go(b.dataset.view)));
  render();
}

boot();
