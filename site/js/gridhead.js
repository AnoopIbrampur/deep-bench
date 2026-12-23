// What a Crossover header box shows: the team's logo, or the criterion in scoreboard lettering.
// Strings only, so Node can test it. styles.css turns the counts set here into exact sizes.

// Label -> [NBA team id, width and height of the artwork as a share of the logo file's square].
// The files carry empty margins; the shares let every logo fill its box.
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

// Splits a label into the part to shout and the part to say: "25+ PPG season" is a big 25+ over PPG season,
// "1st-rounder, 1990s" a small 1st-rounder over a big 1990s (`top`: the small part comes first).
export function labelParts([text, short]) {
  const smallFirst = (small, big) => ({ big, small, top: true });
  const bigFirst = (big, small) => ({ big, small, top: false });
  let m;
  if (text.startsWith("Went to college at ")) return smallFirst("College", short);
  if (/^\d{4}s( & \d{4}s)?$/.test(short)) return smallFirst("Played in", short);
  if ((m = /^(1st-rounder|Debut|Pts-\w+|Played (?:at|all|as a)|Started|Drafted from),? ([^,]+)$/.exec(short))) return smallFirst(m[1], m[2]);
  // a leading number, unless the rest has numbers of its own ("5 REB + 5 AST season")
  if ((m = /^([\d.,/]+[+%]?|No\. 1|Top-\d+) ((?:3PT|\D)+)$/.exec(short))) return bigFirst(m[1], m[2]);
  if ((m = /^(2nd)-(round pick)$/.exec(short) || /^([^,]+), (.+)$/.exec(short))) return bigFirst(m[1], m[2]);
  return bigFirst(short, "");
}

// ---------------------------------------------------------------- line breaks
// The scoreboard font gives every character the same width, so a line's size is just its length.
// Breaks are chosen for a phone, where the boxes are tightest; bigger screens scale the result up.
const CH = 0.57; // width of a character, in ems
const SMALL = 0.72; // small lettering next to big
const GAP = 0.14; // space between the two, in ems
const BOX = { col: [64, 35], row: [62, 56] }; // usable width and height on a phone, px
const MAX = 24;

// Words, plus pieces of hyphenated ones that are long ("double-double") or stand alone ("All-Star").
// Each keeps its trailing space or hyphen.
const pieces = (s) => s.split(" ").flatMap((w) => {
  const p = w.length > 8 || w === s ? w.match(/[^-]+-?/g) : [w];
  return [...p.slice(0, -1), `${p[p.length - 1]} `];
});

function splits(p, lines) {
  const out = [[p.join("").trim()]];
  if (lines > 1) for (let i = 1; i < p.length; i++) {
    for (const rest of splits(p.slice(i), lines - 1)) out.push([p.slice(0, i).join("").trim(), ...rest]);
  }
  return out;
}

const longest = (lines) => Math.max(...lines.map((l) => l.length));

// The most readable way to set a label in a "row" or "col" header: {big: [lines], small: [lines], top, size, smallSize}.
export function setLabel(item, kind) {
  const { big, small, top } = labelParts(item);
  const [w, h] = BOX[kind];
  let best = null;
  for (const b of splits(pieces(big), 3)) {
    for (const s of small ? splits(pieces(small), 2) : [[]]) {
      const size = Math.min(MAX, h / (b.length + SMALL * s.length + GAP), w / (CH * longest(b)));
      const smallSize = s.length ? Math.min(size * SMALL, w / (CH * longest(s))) : 0;
      const score = (s.length ? Math.min(size, 1.5 * smallSize) : size) - 0.2 * (b.length + s.length);
      if (!best || score > best.score) best = { big: b, small: s, top, size, smallSize, score };
    }
  }
  return best;
}

export function labelHTML(item, kind) {
  const l = setLabel(item, kind);
  // everything is set in capitals except the s of a decade: 1990S reads like 19905 in this font
  const lines = (a) => a.map((t) => `<i>${esc(t).replace(/(\d0)s\b/g, "$1<u>s</u>")}</i>`).join(" ");
  const small = l.small.length ? `<small>${lines(l.small)}</small>` : "";
  const vars = `--bl:${l.big.length};--bn:${longest(l.big)}`
    + (small ? `;--sl:${l.small.length};--sn:${longest(l.small)};--st:${l.small.join(" ").length}` : "");
  return `<span class="xo-lab" style="${vars}">${l.top ? `${small} ` : ""}<b>${lines(l.big)}</b>${l.top ? "" : ` ${small}`}</span>`;
}

export function headHTML(item, kind) {
  const t = teamOf(item);
  if (!t) return labelHTML(item, kind);
  return `<img class="xo-logo" src="${logoURL(item)}" alt="${esc(item[1])}" width="150" height="150" draggable="false" style="--w:${t[1]};--h:${t[2]}">`;
}
