// Pixel arena for the question screen: a jumbotron with an LED ticker, a crowd and a hardwood strip.
// Pure helpers (reelNames, waveAmp) are DOM-free so they run under Node; the canvas and document
// are only touched inside createStage.

export const W = 240;
export const H = 72;
const S = 4;
export const REEL_MS = 900;
const POINTS_MS = 600;
const FONT = '"Geist Mono", ui-monospace, Menlo, monospace';
export const SKIN = ["#f1c27d", "#8d5524", "#c68642", "#e0ac69"];
const SHIRTS = ["#3b6cf6", "#06b6d4", "#e6edf5", "#5b84ff"]; // site tokens: blues, cyan, white
const CONFETTI = ["#5eead4", "#3b6cf6", "#fbbf24", "#ffffff"];
const AMBER = "#fbbf24";
const MINT = "#5eead4";
const ORANGE = "#fb923c";

// The n most famous fitting players' names, uppercase, most famous first.
export function reelNames(answerIds, fameOf, nameOf, n = 10) {
  return [...answerIds]
    .sort((a, b) => fameOf(b) - fameOf(a))
    .slice(0, Math.max(0, n))
    .map((id) => String(nameOf(id)).toUpperCase());
}

// Crowd wave height in logical px: 2 for a 0, up to 7 for a 100.
export function waveAmp(points) {
  const p = Math.min(100, Math.max(0, Number(points) || 0));
  return 2 + Math.round((p / 100) * 5);
}

const COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

// A standing player as an inline SVG string (frame 0 of the floor-concepts sprite, offset by 2,1).
// Colors are validated so nothing unescaped can reach markup.
export function spriteSVG(jersey, skin) {
  const j = COLOR_RE.test(jersey) ? jersey : "#475569";
  const s = COLOR_RE.test(skin) ? skin : "#e0ac69";
  const r = (x, y, w, h, f) => `<rect x="${x + 2}" y="${y + 1}" width="${w}" height="${h}" fill="${f}"/>`;
  const body = [
    r(2, 0, 4, 1, "#2b1a10"), r(2, 1, 4, 3, s), r(3, 2, 1, 1, "#111"), r(5, 2, 1, 1, "#111"),
    r(1, 4, 6, 4, j), r(3, 4, 2, 1, "#ffffff55"), r(0, 5, 1, 3, s), r(7, 5, 1, 3, s),
    r(1, 8, 6, 2, "#e6edf5"),
    r(1, 10, 2, 1, s), r(5, 10, 2, 2, s), r(1, 11, 2, 1, "#fff"), r(5, 12, 2, 1, "#fff"),
  ].join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 14" width="30" height="35" shape-rendering="crispEdges" aria-hidden="true" focusable="false">${body}</svg>`;
}

function px(c, x, y, w, h, col) {
  c.fillStyle = col;
  c.fillRect(x | 0, y | 0, w | 0, h | 0);
}

// Shrink from `size` down to `min`, then truncate with an ellipsis. Leaves c.font set.
function fit(c, text, maxW, size = 7, min = 5) {
  for (let s = size; s >= min; s -= 0.5) {
    c.font = `${s}px ${FONT}`;
    if (c.measureText(text).width <= maxW) return { text, size: s };
  }
  c.font = `${min}px ${FONT}`;
  let t = text;
  while (t.length > 1 && c.measureText(t + "…").width > maxW) t = t.slice(0, -1);
  return { text: t + "…", size: min };
}

export function createStage(canvas, { reduceMotion = false } = {}) {
  const c = canvas.getContext("2d");
  canvas.width = W * S;
  canvas.height = H * S;
  c.setTransform(S, 0, 0, S, 0, 0);
  c.imageSmoothingEnabled = false;

  const CX = W / 2;
  const SCREEN_L = CX - 56, SCREEN_R = CX + 56, TEXT_W = 108;
  let ticker = "";
  let clock = null;
  let clockText = null;
  let rev = null; // { reel, final, points, miss, t0, landed }
  let wave = null;
  let confetti = [];
  let ready = false, stopped = false, raf = 0, last = 0;

  function kick() {
    if (!ready || stopped || document.hidden || raf) return;
    raf = requestAnimationFrame(frame);
  }
  function frame(t) {
    raf = 0;
    if (stopped || document.hidden) return;
    draw(t);
    if (!reduceMotion) kick(); // reduced motion only redraws when something changes
  }

  function drawCrowd(t, slump) {
    for (let i = 0; i < 30; i++) {
      const x = 8 + i * 7.7;
      let dy = slump ? 1 : 0;
      if (wave) {
        const ph = ((t - wave.t0) / 1000) * wave.speed - i * 0.18;
        if (ph > 0 && ph < Math.PI) dy = -Math.round(Math.sin(ph) * wave.amp);
      }
      const sk = SKIN[i % 4], shirt = SHIRTS[i % 4];
      px(c, x, 54 + dy, 4, 3, sk);
      px(c, x - 1, 57 + dy, 6, 7, shirt);
      if (dy < -3) { px(c, x - 2, 51 + dy, 1, 4, sk); px(c, x + 5, 51 + dy, 1, 4, sk); }
    }
  }

  function draw(t) {
    const dt = Math.min(3, last ? (t - last) / 16.67 : 1);
    last = t;
    // backdrop + dotted grid
    px(c, 0, 0, W, H, "#0d1d30");
    for (let y = 6; y < H - 8; y += 8) for (let x = 6; x < W; x += 8) px(c, x, y, 1, 1, "#2a4361");
    // confetti sits behind the board and the crowd, so it never covers the score
    confetti = confetti.filter((p) => p.y < H - 8);
    for (const p of confetti) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 0.03 * dt;
      px(c, p.x, p.y, 2, 2, p.col);
    }
    // jumbotron
    px(c, CX - 1, 0, 2, 4, "#4a6580");
    px(c, CX - 60, 4, 120, 32, "#22384f");
    px(c, CX - 58, 6, 116, 28, "#050b13");
    for (let y = 7; y < 34; y += 2) for (let x = CX - 57; x < CX + 58; x += 2) px(c, x, y, 1, 1, "#0c1726");
    c.textBaseline = "middle";
    c.save();
    c.beginPath();
    c.rect(SCREEN_L - 2, 6, TEXT_W + 4, 28);
    c.clip();
    let slump = false;
    if (!rev) {
      const text = ticker.toUpperCase();
      c.fillStyle = AMBER;
      if (reduceMotion) {
        const f = fit(c, text, TEXT_W);
        c.fillText(f.text, SCREEN_L, 16);
      } else {
        c.font = `7px ${FONT}`;
        const tw = c.measureText(text).width + 30;
        const start = SCREEN_R - ((t / 30) % tw);
        for (let x = start - tw; x < SCREEN_R; x += tw) c.fillText(text, x, 16);
      }
      if (clockText !== null) {
        const s = clockText.toUpperCase();
        c.font = `7px ${FONT}`;
        c.fillStyle = MINT;
        c.fillText(s, CX - c.measureText(s).width / 2, 27);
      } else if (clock !== null) {
        const s = `SHOT CLOCK ${String(clock).padStart(2, "0")}`;
        c.font = `7px ${FONT}`;
        c.fillStyle = clock <= 5 ? ORANGE : MINT;
        c.fillText(s, CX - c.measureText(s).width / 2, 27);
      }
    } else {
      // rAF's frame time can be a few ms earlier than the performance.now() taken in reveal(),
      // so clamp: a negative k would index the reel at -1 and draw "undefined" for a frame.
      const k = reduceMotion ? Infinity : Math.max(0, t - rev.t0);
      if (!rev.landed && k >= REEL_MS) {
        rev.landed = true;
        if (!reduceMotion) {
          if (!rev.miss) {
            wave = { t0: t, amp: waveAmp(rev.points), speed: 4 + rev.points / 25 };
            if (rev.points >= 75) {
              for (let j = 0; j < 48; j++) {
                const side = j % 2 ? 1 : -1;
                confetti.push({ x: CX + side * (40 + Math.random() * 16), y: 20 + Math.random() * 14,
                  vx: side * (0.4 + Math.random() * 1.6), vy: -0.6 - Math.random() * 0.9, col: CONFETTI[j % 4] });
              }
            }
          }
        }
      }
      slump = rev.landed && rev.miss;
      let txt, col;
      if (k < REEL_MS) {
        txt = rev.reel[Math.floor(k / (60 + k / 18)) % rev.reel.length];
        col = "#64748b";
      } else {
        txt = rev.final;
        col = AMBER;
      }
      const f = fit(c, txt, TEXT_W);
      c.fillStyle = col;
      c.fillText(f.text, CX - c.measureText(f.text).width / 2, 16);
      if (k >= REEL_MS) {
        let s;
        if (rev.sub) {
          const f2 = fit(c, rev.sub, TEXT_W, 9);
          s = f2.text;
        } else {
          s = rev.miss
            ? "NO GOOD"
            : "+" + Math.round(rev.points * (1 - Math.pow(1 - Math.min(1, (k - REEL_MS) / POINTS_MS), 3)));
          c.font = `9px ${FONT}`;
        }
        c.fillStyle = rev.miss ? ORANGE : MINT;
        c.fillText(s, CX - c.measureText(s).width / 2, 27);
      }
    }
    c.restore();
    drawCrowd(t, slump);
    // hardwood
    const fy = H - 8;
    px(c, 0, fy, W, 8, "#7a5a36");
    for (let x = 0; x < W; x += 12) px(c, x, fy, 1, 8, "#5f4528");
    for (let x = 4; x < W; x += 24) px(c, x, fy + 4, 6, 1, "#94704a");
    px(c, 0, fy, W, 1, "#a98557");
  }

  const onVis = () => { if (!document.hidden) { last = 0; kick(); } };
  document.addEventListener("visibilitychange", onVis);

  // Draw only once Geist Mono is available, so the first frame isn't in a fallback font.
  const fonts = document.fonts;
  const fontsReady = fonts
    ? Promise.all([fonts.load(`7px ${FONT}`), fonts.ready]).catch(() => {})
    : Promise.resolve();
  fontsReady.then(() => {
    if (stopped) return;
    ready = true;
    kick();
  });

  return {
    setTicker(text) { ticker = String(text); kick(); },
    setClock(n) { clock = n; kick(); },
    setClockText(text) { clockText = text == null ? null : String(text); kick(); },
    idle() { rev = null; kick(); },
    reveal({ reel = [], final = "", points = 0, miss = false, instant = false, sub } = {}) {
      if (stopped) return;
      rev = { reel: reel.length ? reel : [String(final)], final: String(final).toUpperCase(), points, miss,
        sub: typeof sub === "string" && sub ? sub.toUpperCase() : "",
        t0: performance.now() - (instant ? REEL_MS + 50 : 0), landed: false };
      wave = null;
      confetti = [];
      kick();
    },
    stop() {
      stopped = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      document.removeEventListener("visibilitychange", onVis);
    },
  };
}
