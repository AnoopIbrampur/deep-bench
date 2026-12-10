// The lobby's pixel drawings: one per game, 28 by 28, showing what you do in it.
// A drawing is a list of blocks, [x, y, width, height, color], painted in order.

const COLOR = {
  amber: "#ffd166", bronze: "#b57c26", cyan: "#70d7e5", teal: "#357f8e", green: "#5fcb98", pine: "#2f7f5c",
  orange: "#fb923c", rust: "#9a4f16", red: "#f2705c", white: "#f3ebdd", gray: "#b9b2a5",
  steel: "#51698f", slate: "#2e4060", navy: "#182438", black: "#050a12",
  wood: "#7a5a36", plank: "#a98557", tan: "#e0ac69", brown: "#8d5524", hair: "#2b1a10",
};

// A small picture typed out with # for a filled pixel.
const bits = (rows, x, y, color) =>
  rows.flatMap((row, j) => [...row].flatMap((ch, i) => (ch === "#" ? [[x + i, y + j, 1, 1, color]] : [])));

const EIGHT = [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."];
const TWO = [".###.", "#...#", "....#", "..##.", ".#...", "#....", "#####"];
const ZERO = [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."];
const ONE = [".#.", "##.", ".#.", ".#.", "###"];
const SLASH = ["..#", "..#", ".#.", "#..", "#.."];

// A 24-second shot clock.
function shotClock() {
  return [
    [12, 0, 4, 3, "slate"], [1, 3, 26, 21, "slate"], [1, 3, 26, 1, "steel"], [3, 5, 22, 17, "black"],
    [5, 7, 8, 2, "amber"], [11, 9, 2, 3, "amber"], [5, 12, 8, 2, "amber"], [5, 14, 2, 3, "amber"], [5, 17, 8, 2, "amber"],
    [15, 7, 2, 5, "amber"], [15, 12, 8, 2, "amber"], [21, 7, 2, 12, "amber"],
    [5, 20, 18, 1, "red"], [11, 24, 6, 2, "slate"], [7, 26, 14, 2, "steel"],
  ];
}

// A clipboard: a question mark, and rows of hints that turn green.
function clipboard() {
  const rows = [["gray", "amber", "gray"], ["green", "amber", "gray"], ["green", "green", "green"]];
  return [
    [3, 2, 22, 26, "wood"], [3, 2, 22, 1, "plank"], [5, 5, 18, 21, "white"], [9, 0, 10, 4, "steel"], [9, 4, 10, 1, "slate"],
    ...bits(["###", "..#", ".##", "...", ".#."], 7, 7, "red"), [12, 8, 9, 1, "gray"], [12, 10, 6, 1, "gray"],
    ...rows.flatMap((row, j) => row.map((c, i) => [7 + i * 5, 14 + j * 4, 4, 3, c])),
  ];
}

// A three by three grid with the corners filled and the middle square picked.
function grid() {
  const corners = { "0,0": ["amber", "brown"], "2,0": ["white", "tan"], "0,2": ["cyan", "tan"], "2,2": ["red", "brown"] };
  const out = [];
  for (let r = 0; r < 3; r++) {
    for (let q = 0; q < 3; q++) {
      const x = 1 + q * 9, y = 1 + r * 9;
      const player = corners[`${q},${r}`];
      if (player) {
        const [jersey, skin] = player;
        out.push([x, y, 8, 8, "steel"], [x + 2, y, 4, 1, "hair"], [x + 2, y + 1, 4, 3, skin], [x + 2, y + 4, 4, 1, jersey], [x + 1, y + 5, 6, 3, jersey]);
      } else if (r === 1 && q === 1) {
        out.push([x - 1, y - 1, 10, 10, "cyan"], [x + 1, y + 1, 6, 6, "black"], [x + 3, y + 2, 2, 4, "cyan"], [x + 2, y + 3, 4, 2, "cyan"]);
      } else {
        out.push([x, y, 8, 8, "slate"], [x + 1, y + 1, 6, 6, "navy"]);
      }
    }
  }
  return out;
}

// Four clusters of four tiles, in the game's own four colors.
function clusters() {
  const sets = [["cyan", "teal", 1, 1], ["green", "pine", 16, 1], ["amber", "bronze", 1, 16], ["orange", "rust", 16, 16]];
  return sets.flatMap(([face, lip, x, y]) =>
    [[0, 0], [6, 0], [0, 6], [6, 6]].flatMap(([i, j]) => [[x + i, y + j, 5, 5, face], [x + i, y + j + 4, 5, 1, lip]]));
}

// 82-0 on the board over a wall of wins.
function perfectRecord() {
  const wins = [18, 21, 24].flatMap((y) => Array.from({ length: 9 }, (_, i) => [1 + i * 3, y, 2, 2, "green"]));
  return [
    [0, 2, 28, 14, "slate"], [0, 2, 28, 1, "steel"], [1, 4, 26, 11, "black"],
    ...bits(EIGHT, 4, 6, "amber"), ...bits(TWO, 10, 6, "amber"), [16, 9, 3, 1, "amber"], ...bits(ZERO, 20, 6, "amber"), ...wins,
  ];
}

// A dotted pass through a board of letters, with the ball at the end.
function passingLane() {
  const at = [3, 10, 17, 24];
  const lane = new Set(["0,3", "1,2", "1,1", "2,0"]);
  const dots = at.flatMap((cy, r) => at.flatMap((cx, q) => {
    const c = lane.has(`${q},${r}`) ? "cyan" : "slate";
    return q === 3 && r === 1 ? [] : [[cx - 1, cy - 2, 3, 5, c], [cx - 2, cy - 1, 5, 3, c]];
  }));
  const path = [[5, 21], [6, 20], [7, 19], [10, 13], [10, 14], [13, 7], [14, 6], [19, 5], [20, 6]].map(([x, y]) => [x, y, 1, 1, "cyan"]);
  const ball = [[22, 7, 5, 7, "orange"], [21, 8, 7, 5, "orange"], [24, 7, 1, 7, "rust"], [21, 10, 7, 1, "rust"]];
  return [...dots, ...path, ...ball];
}

// Five players in order of fame, the first one crowned.
function rankedFive() {
  const five = [["amber", "brown", 13], ["cyan", "tan", 10], ["white", "brown", 8], ["cyan", "tan", 6], ["white", "brown", 4]];
  return [
    ...five.flatMap(([jersey, skin, step], i) => {
      const x = 1 + Math.floor(i * 5.4), y = 28 - step;
      return [
        [x, y, 5, step, "slate"], [x, y, 5, 1, i ? "steel" : "amber"], [x + 1, y - 2, 1, 2, "white"], [x + 3, y - 2, 1, 2, "white"],
        [x, y - 6, 5, 4, jersey], [x + 1, y - 9, 3, 3, skin], [x + 1, y - 9, 3, 1, "hair"],
      ];
    }),
    [1, 3, 1, 2, "amber"], [3, 2, 1, 3, "amber"], [5, 3, 1, 2, "amber"], [1, 4, 5, 1, "amber"],
  ];
}

// A one of one trading card.
function tradingCard() {
  return [
    [5, 0, 18, 28, "amber"], [5, 0, 18, 1, "white"], [5, 27, 18, 1, "bronze"], [7, 2, 14, 17, "slate"],
    [12, 4, 4, 1, "hair"], [12, 5, 4, 3, "tan"], [13, 6, 1, 1, "black"], [15, 6, 1, 1, "black"], [11, 8, 6, 5, "cyan"], [13, 8, 2, 1, "white"],
    [10, 9, 1, 4, "tan"], [17, 9, 1, 4, "tan"], [11, 13, 6, 2, "white"], [11, 15, 2, 3, "tan"], [15, 15, 2, 3, "tan"], [11, 18, 2, 1, "white"], [15, 18, 2, 1, "white"],
    [7, 19, 14, 7, "black"], ...bits(ONE, 9, 20, "amber"), ...bits(SLASH, 13, 20, "amber"), ...bits(ONE, 17, 20, "amber"),
    [25, 3, 1, 3, "white"], [24, 4, 3, 1, "white"], [2, 21, 1, 3, "cyan"], [1, 22, 3, 1, "cyan"],
  ];
}

const ART = {
  cuts: shotClock(), scouting: clipboard(), crossover: grid(), squads: clusters(),
  perfect: perfectRecord(), lanes: passingLane(), starting: rankedFive(), one: tradingCard(),
};

// A game's drawing as an inline SVG, or "" for a game without one.
export function gameArt(id) {
  const blocks = ART[id];
  if (!blocks) return "";
  const rects = blocks.map(([x, y, w, h, c]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${COLOR[c]}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" shape-rendering="crispEdges" aria-hidden="true" focusable="false">${rects}</svg>`;
}
