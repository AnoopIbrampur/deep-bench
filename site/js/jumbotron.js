// Pixel arena for the question screen: a jumbotron with an LED ticker, a crowd and a hardwood strip.
// Pure helpers (reelNames, waveAmp) are DOM-free so they run under Node; the canvas and document
// are only touched inside createStage.

export const W = 240;
export const H = 72; // the shortest stage: phones and the hub
const MAX_H = 400;
const S = 4;
export const REEL_MS = 900;
const POINTS_MS = 600;
const ROW = 9; // logical px between rows of seats
const LOWER = 5; // rows behind the front one before the ribbon board
const FONT = '"LED", "Geist Mono", ui-monospace, Menlo, monospace';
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

// How tall the stage should be drawn, in logical px, for a canvas shown at w by h on the page.
export function stageHeight(w, h) {
  const want = w > 0 ? Math.round((h / w) * W) : 0;
  return want < 80 ? H : Math.min(MAX_H, want);
}

// Where things go on a stage h logical px tall. A laptop's is taller: a bigger board and more rows of seats.
export function stageLayout(h) {
  const k = h < 90 ? 1 : h < 120 ? 1.25 : h < 160 ? 1.5 : 1.75;
  const top = Math.round(4 * k), bw = 120 * k, bh = 32 * k;
  const floor = h - Math.round(8 * k);
  const back = Math.max(0, Math.floor((floor - 10 - (top + bh + 10)) / ROW)); // rows behind the front one
  return { k, top, bw, bh, floor, back };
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
  const CX = W / 2;
  let h = 0, L = null; // the stage's height and layout; resize() sets both
  let SCREEN_L = 0, SCREEN_R = 0, TEXT_W = 0;
  let ticker = "";
  let clock = null;
  let clockText = null;
  let rev = null; // { reel, final, points, miss, t0, landed }
  let wave = null;
  let confetti = [];
  let ready = false, stopped = false, raf = 0, last = 0;

  // Match the drawing to the space the page gives it. Setting the size clears the canvas, so draw again at once.
  function resize() {
    if (stopped) return;
    const box = canvas.getBoundingClientRect();
    const want = stageHeight(box.width, box.height);
    if (want === h) return;
    h = want;
    L = stageLayout(h);
    TEXT_W = L.bw - 12;
    SCREEN_L = CX - L.bw / 2 + 4;
    SCREEN_R = CX + L.bw / 2 - 4;
    canvas.width = W * S;
    canvas.height = h * S;
    c.setTransform(S, 0, 0, S, 0, 0);
    c.imageSmoothingEnabled = false;
    if (ready) draw(performance.now());
  }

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

  // The LED strip between the lower and upper seats, only on a stage tall enough to have both.
  function drawRibbon(t) {
    const y = L.floor - 10 - ROW * LOWER - 9;
    px(c, 0, y, W, 7, "#08111d");
    const shift = reduceMotion ? 0 : Math.floor(t / 90);
    for (let x = 1; x < W; x += 3) {
      const on = (x / 3 + shift) % 16 < 8;
      c.fillStyle = on ? (x < W / 2 ? "#3b6cf6" : "#06b6d4") : "#13283f";
      c.fillRect(x, y + 3, 1, 1);
    }
  }

  // Back row first, dimmer the further up it sits. Row 0 is the one on the floor.
  function drawCrowd(t, slump) {
    const upper = L.back >= LOWER + 4; // a ribbon board is only worth it with a few rows above it
    const rowY = (r) => L.floor - 10 - ROW * r - (upper && r > LOWER ? ROW : 0);
    const last = upper ? L.back - 1 : L.back;
    if (last) {
      px(c, 0, rowY(last) - 3, W, L.floor - rowY(last) + 3, "#0a1726");
      px(c, 0, rowY(last) - 3, W, 1, "#1b3350");
    }
    for (let r = last; r >= 0; r--) {
      if (upper && r === LOWER) { c.globalAlpha = 1; drawRibbon(t); }
      const y = rowY(r);
      c.globalAlpha = r ? Math.max(0.2, 0.8 - 0.07 * r) : 1;
      const odd = r % 2;
      for (let i = 0; i < (odd ? 29 : 30); i++) {
        const x = 8 + i * 7.7 + (odd ? 3.85 : 0);
        let dy = slump ? 1 : 0;
        if (wave) {
          const ph = ((t - wave.t0) / 1000) * wave.speed - i * 0.18 - r * 0.1;
          if (ph > 0 && ph < Math.PI) dy = -Math.round(Math.sin(ph) * wave.amp);
        }
        const sk = SKIN[(i + r * 3) % 4], shirt = SHIRTS[(i * (r ? 3 : 1) + r) % 4];
        px(c, x, y + dy, 4, 3, sk);
        px(c, x - 1, y + 3 + dy, 6, 7, shirt);
        if (dy < -3) { px(c, x - 2, y - 3 + dy, 1, 4, sk); px(c, x + 5, y - 3 + dy, 1, 4, sk); }
      }
    }
    c.globalAlpha = 1;
  }

  function draw(t) {
    const dt = Math.min(3, last ? (t - last) / 16.67 : 1);
    last = t;
    // backdrop + dotted grid
    px(c, 0, 0, W, h, "#0d1d30");
    for (let y = 6; y < L.floor; y += 8) for (let x = 6; x < W; x += 8) px(c, x, y, 1, 1, "#2a4361");
    // confetti sits behind the board and the crowd, so it never covers the score
    confetti = confetti.filter((p) => p.y < L.floor);
    for (const p of confetti) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 0.03 * dt;
      px(c, p.x, p.y, 2, 2, p.col);
    }
    // jumbotron
    const { k: z, top, bw, bh } = L;
    const bl = CX - bw / 2, y1 = top + 12 * z, y2 = top + 23 * z;
    if (z === 1) px(c, CX - 1, 0, 2, top, "#4a6580");
    else for (const x of [CX - bw / 4, CX + bw / 4]) px(c, x - 1, 0, 2, top, "#4a6580");
    px(c, bl, top, bw, bh, "#22384f");
    px(c, bl + 2, top + 2, bw - 4, bh - 4, "#050b13");
    c.fillStyle = "#0c1726";
    for (let y = top + 3; y < top + bh - 2; y += 2) for (let x = bl + 3; x < bl + bw - 2; x += 2) c.fillRect(x, y, 1, 1);
    c.textBaseline = "middle";
    c.save();
    c.beginPath();
    c.rect(SCREEN_L - 2, top + 2, TEXT_W + 4, bh - 4);
    c.clip();
    let slump = false;
    if (!rev) {
      const text = ticker.toUpperCase();
      c.fillStyle = AMBER;
      if (reduceMotion) {
        const f = fit(c, text, TEXT_W, 7 * z, 5 * z);
        c.fillText(f.text, SCREEN_L, y1);
      } else {
        c.font = `${7 * z}px ${FONT}`;
        const tw = c.measureText(text).width + 30 * z;
        const start = SCREEN_R - ((t / 30) * z % tw);
        for (let x = start - tw; x < SCREEN_R; x += tw) c.fillText(text, x, y1);
      }
      if (clockText !== null) {
        const s = clockText.toUpperCase();
        c.font = `${7 * z}px ${FONT}`;
        c.fillStyle = MINT;
        c.fillText(s, CX - c.measureText(s).width / 2, y2);
      } else if (clock !== null) {
        const s = `SHOT CLOCK ${String(clock).padStart(2, "0")}`;
        c.font = `${7 * z}px ${FONT}`;
        c.fillStyle = clock <= 5 ? ORANGE : MINT;
        c.fillText(s, CX - c.measureText(s).width / 2, y2);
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
              for (let j = 0; j < 48 * z; j++) {
                const side = j % 2 ? 1 : -1;
                confetti.push({ x: CX + side * (40 + Math.random() * 16) * z, y: top + (16 + Math.random() * 14) * z,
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
      const f = fit(c, txt, TEXT_W, 7 * z, 5 * z);
      c.fillStyle = col;
      c.fillText(f.text, CX - c.measureText(f.text).width / 2, y1);
      if (k >= REEL_MS) {
        let s;
        if (rev.sub) {
          const f2 = fit(c, rev.sub, TEXT_W, 9 * z, 5 * z);
          s = f2.text;
        } else {
          s = rev.miss
            ? "NO GOOD"
            : "+" + Math.round(rev.points * (1 - Math.pow(1 - Math.min(1, (k - REEL_MS) / POINTS_MS), 3)));
          c.font = `${9 * z}px ${FONT}`;
        }
        c.fillStyle = rev.miss ? ORANGE : MINT;
        c.fillText(s, CX - c.measureText(s).width / 2, y2);
      }
    }
    c.restore();
    drawCrowd(t, slump);
    // hardwood
    const fy = L.floor;
    px(c, 0, fy, W, h - fy, "#7a5a36");
    for (let x = 0; x < W; x += 12) px(c, x, fy, 1, h - fy, "#5f4528");
    for (let y = fy + 4, n = 0; y < h - 1; y += 5, n++) for (let x = 4 + (n % 2) * 12; x < W; x += 24) px(c, x, y, 6, 1, "#94704a");
    px(c, 0, fy, W, 1, "#a98557");
  }

  const onVis = () => { if (!document.hidden) { last = 0; kick(); } };
  document.addEventListener("visibilitychange", onVis);
  resize();
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(canvas);

  // Draw only once the scoreboard font is available, so the first frame isn't in a fallback font.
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
      if (ro) ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    },
  };
}
