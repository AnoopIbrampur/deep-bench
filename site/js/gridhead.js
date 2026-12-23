// What a Crossover header box shows: the team's logo, or the criterion in scoreboard lettering.
// Strings only, so Node can test it. All sixteen boxes in the grid are the same size, and everything here is
// relative to that box, so a header looks the same in a row or a column, on a phone or a laptop.

// Label -> [NBA team id, width and height of the artwork as a share of the logo file's square].
// The files carry empty margins; the shares let every logo cover the same area, wide or tall.
const TEAMS = {
  Hawks: [1610612737, 0.78, 0.78],
  Celtics: [1610612738, 0.74, 0.85],
  Cavaliers: [1610612739, 0.79, 0.68],
  Pelicans: [1610612740, 0.98, 0.4],
  Bulls: [1610612741, 0.78, 0.69],
  Mavericks: [1610612742, 0.76, 0.75],
  Nuggets: [1610612743, 0.76, 0.76],
  Warriors: [1610612744, 0.75, 0.75],
  Rockets: [1610612745, 0.66, 0.87],
  Clippers: [1610612746, 0.76, 0.75],
  Lakers: [1610612747, 0.98, 0.6],
  Heat: [1610612748, 0.79, 0.88],
  Bucks: [1610612749, 0.66, 0.87],
  Timberwolves: [1610612750, 0.89, 0.88],
  Nets: [1610612751, 0.78, 0.78],
  Knicks: [1610612752, 0.98, 0.82],
  Magic: [1610612753, 0.88, 0.63],
  Pacers: [1610612754, 0.81, 0.77],
  "76ers": [1610612755, 0.63, 0.77],
  Suns: [1610612756, 0.84, 0.75],
  "Trail Blazers": [1610612757, 0.67, 0.76],
  Kings: [1610612758, 0.68, 0.76],
  Spurs: [1610612759, 0.76, 0.96],
  Thunder: [1610612760, 0.95, 0.6],
  Raptors: [1610612761, 0.75, 0.75],
  Jazz: [1610612762, 0.89, 0.61],
  Grizzlies: [1610612763, 0.76, 0.73],
  Wizards: [1610612764, 0.76, 0.77],
  Pistons: [1610612765, 0.75, 0.77],
  Hornets: [1610612766, 0.87, 0.82],
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// A criterion is [full text, short label]. Only "Played for the X" gets a logo: Washington is also a college.
const teamOf = ([text, short]) => (text.startsWith("Played for the ") ? TEAMS[short] : undefined);

// The version drawn for dark backgrounds, from the NBA's own image server. Null when it isn't a team.
export function logoURL(item) {
  const t = teamOf(item);
  return t ? `https://cdn.nba.com/logos/nba/${t[0]}/primary/D/logo.svg` : null;
}

// Splits a label into a big part and a caption: "25+ PPG season" is a big 25+ over PPG season, "1st-rounder, 1990s"
// a small 1st-rounder over a big 1990s (`top`: the caption comes first).
export function labelParts([text, short]) {
  const over = (caption, big) => ({ big, caption, top: true });
  const under = (big, caption) => ({ big, caption, top: false });
  let m;
  if (text.startsWith("Went to college at ")) return over("College", short);
  if (/^\d{4}s( & \d{4}s)?$/.test(short)) return over("Played in", short);
  if (short === "Undrafted") return over("Went", short);
  if ((m = /^(1st-rounder|Debut|Pts-\w+|Played (?:at|all|as a)|Started|Drafted from|Most|Olympic|NBA|Finals),? ([^,]+)$/.exec(short))) return over(m[1], m[2]);
  // a leading number, unless the rest has numbers of its own ("5 REB + 5 AST season")
  if ((m = /^([\d.,/]+[+%]?|No\. 1|Top-\d+) ((?:3PT|\D)+)$/.exec(short))) return under(m[1], m[2]);
  m = /^(2nd)-(round pick)$/.exec(short) || /^([^,]+), (.+)$/.exec(short)
    || /^(.+?) (of .+|for \d teams|season|award|career|decades|ring)$/.exec(short);
  return m ? under(m[1], m[2]) : under(short, "");
}

// ---------------------------------------------------------------- line breaks
// Sizes are in hundredths of a box's side. The scoreboard font gives every character the same width, so a line's
// size is just its length. styles.css (.xo-lab) turns the counts set here into the same sizes on screen.
const CH = 0.57; // width of a character, in ems
const BIG = 34;
const CAPTION = 19;
const GAP = 5;

const longest = (lines) => Math.max(...lines.map((l) => l.length));

// Words, plus pieces of hyphenated ones that are long ("double-double") and of "All-Star" and its kind on their own.
// Each keeps its trailing space or hyphen.
const pieces = (s) => s.split(" ").flatMap((w) => {
  const p = w.length > 8 || (w === s && w.startsWith("All-")) ? w.match(/[^-]+-?/g) || [w] : [w];
  return [...p.slice(0, -1), `${p[p.length - 1]} `];
});

// `text` in up to n lines, broken only at spaces and after hyphens so the longest line is as short as it can be.
export function wrap(text, n) {
  const p = pieces(text);
  let best = [text];
  const go = (from, lines) => {
    if (from === p.length) { if (longest(lines) < longest(best)) best = lines; return; }
    if (lines.length === n) return;
    for (let to = from + 1; to <= p.length; to++) go(to, [...lines, p.slice(from, to).join("").trim()]);
  };
  go(0, []);
  return best;
}

// How to set a label: {big: [lines], caption: [lines], top, size, captionSize}.
export function setLabel(item) {
  const { big, caption, top } = labelParts(item);
  const c = caption ? wrap(caption, caption.length > 12 ? 2 : 1) : [];
  const captionSize = c.length ? Math.min(CAPTION, 100 / (CH * longest(c))) : 0;
  const room = 100 - (c.length ? c.length * captionSize + GAP : 0);
  let best = null;
  for (const n of [1, 2, 3]) {
    const lines = wrap(big, n);
    const size = Math.min(BIG, room / lines.length, 100 / (CH * longest(lines)));
    if (!best || size > best.size + 1) best = { big: lines, caption: c, top, size, captionSize };
  }
  return best;
}

export function labelHTML(item) {
  const l = setLabel(item);
  // everything is set in capitals except the s of a decade: 1990S reads like 19905 in this font
  const lines = (a) => a.map((t) => `<i>${esc(t).replace(/(\d0)s\b/g, "$1<u>s</u>")}</i>`).join(" ");
  const small = l.caption.length ? `<small>${lines(l.caption)}</small>` : "";
  const vars = `--bl:${l.big.length};--bn:${longest(l.big)}` + (small ? `;--cl:${l.caption.length};--cn:${longest(l.caption)}` : "");
  return `<span class="xo-lab" style="${vars}">${l.top ? `${small} ` : ""}<b>${lines(l.big)}</b>${l.top ? "" : ` ${small}`}</span>`;
}

const LOGO = 0.72; // side of the square whose area every logo's artwork covers, as a share of the box

export function headHTML(item) {
  const t = teamOf(item);
  if (!t) return labelHTML(item);
  const [, w, h] = t;
  const side = Math.min(1, LOGO / Math.sqrt(w * h), 0.92 / w);
  return `<img class="xo-logo" src="${logoURL(item)}" alt="${esc(item[1])}" width="150" height="150" draggable="false" style="--side:${Math.round(side * 100)}">`;
}

// Width of a name in the body font, counted in average letters (0.6em): m and w are wide, i and l are narrow.
const widthOf = (s) => [...s].reduce((n, c) => n + (/[mwMW]/.test(c) ? 1.5 : /[fijlrtI'.\- ]/.test(c) ? 0.65 : /[A-Z]/.test(c) ? 1.15 : 1), 0);

// A player's surname in a filled square: one line, or two when it's long and has a natural break ("Abdul-/Jabbar").
export function surnameHTML(last) {
  const lines = wrap(last, last.length > 9 ? 2 : 1);
  return `<span class="xo-last${lines.length > 1 ? " two" : ""}" style="--n:${Math.max(...lines.map(widthOf)).toFixed(1)}">${lines.map(esc).join("<br>")}</span>`;
}
