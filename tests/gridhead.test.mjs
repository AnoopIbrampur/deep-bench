import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { headHTML, labelHTML, labelParts, logoURL, setLabel, surnameHTML, wrap } from "../site/js/gridhead.js";
import { gridFor } from "../site/js/crossovercore.js";

const file = new URL("../site/data/crossover-schedule.json", import.meta.url);
const hasData = existsSync(file);
const stat = (short) => ["some stat", short];
const flat = (item) => { const p = labelParts(item); return p.top ? [p.caption, p.big] : [p.big, p.caption]; };

test("a team shows its logo; a college with a team's name does not", () => {
  const html = headHTML(["Played for the Boston Celtics", "Celtics"]);
  assert.match(html, /^<img class="xo-logo" src="https:\/\/cdn\.nba\.com\/logos\/nba\/1610612738\/primary\/D\/logo\.svg" alt="Celtics"/);
  assert.equal(logoURL(["Went to college at Washington", "Washington"]), null);
  assert.match(headHTML(["Went to college at Washington", "Washington"]), /College.*Washington/);
});

test("labels split into a big part and a caption, in reading order", () => {
  assert.deepEqual(flat(stat("25+ PPG season")), ["25+", "PPG season"]);
  assert.deepEqual(flat(stat("10,000+ rebounds")), ["10,000+", "rebounds"]);
  assert.deepEqual(flat(stat("1st-rounder, 1990s")), ["1st-rounder", "1990s"]);
  assert.deepEqual(flat(stat("1990s")), ["Played in", "1990s"]);
  assert.deepEqual(flat(stat("Played at 38+")), ["Played at", "38+"]);
  assert.deepEqual(flat(stat("No. 1 pick")), ["No. 1", "pick"]);
  assert.deepEqual(flat(["Went to college at Duke", "Duke"]), ["College", "Duke"]);
  assert.deepEqual(flat(stat("5 REB + 5 AST season")), ["5 REB + 5 AST", "season"]); // two numbers: they stay together
  assert.deepEqual(flat(stat("Title, no All-Star")), ["Title", "no All-Star"]);
  assert.deepEqual(flat(stat("Rookie of the Year")), ["Rookie", "of the Year"]);
});

test("a label is escaped, and a decade keeps its small s", () => {
  assert.match(labelHTML(stat("<b>x</b>")), /&lt;b&gt;/);
  assert.match(labelHTML(stat("1990s")), /<i>1990<u>s<\/u><\/i>/);
});

test("lines break at spaces and after hyphens, never inside a word", () => {
  assert.deepEqual(wrap("North Carolina", 2), ["North", "Carolina"]);
  assert.deepEqual(wrap("double-double", 2), ["double-", "double"]);
  assert.deepEqual(wrap("Top-10", 3), ["Top-10"]);
  assert.deepEqual(wrap("Georgetown", 3), ["Georgetown"]);
  assert.match(surnameHTML("Gilgeous-Alexander"), /class="xo-last two" style="--n:[\d.]+">Gilgeous-<br>Alexander</);
  assert.match(surnameHTML("Antetokounmpo"), /class="xo-last" style="--n:[\d.]+">Antetokounmpo</);
  assert.match(surnameHTML("O'Neal"), />O&#39;Neal</);
  const n = (name) => Number(/--n:([\d.]+)/.exec(surnameHTML(name))[1]);
  assert.ok(n("Wembanyama") > n("Olajuwonia"), "m and w need more room"); // same length, wider letters
});

// Every criterion any grid can show, as the page labels it.
const criteria = () => {
  const { criteria: all } = JSON.parse(readFileSync(file, "utf8"));
  return all.map((_, i) => gridFor("day", 1, { criteria: all, days: [Array(6).fill(i)] }).rows[0]);
};

test("in every grid, exactly the 30 teams get logos", { skip: !hasData && "no data" }, () => {
  const urls = criteria().flatMap((c) => {
    assert.equal(Boolean(logoURL(c)), c[0].startsWith("Played for the "), c[0]);
    return logoURL(c) || [];
  });
  assert.equal(urls.length, 30);
  assert.equal(new Set(urls).size, 30);
});

test("in every grid, every other label fits its box at a readable size, with all of its words", { skip: !hasData && "no data" }, () => {
  for (const c of criteria().filter((x) => !logoURL(x))) {
    const l = setLabel(c);
    const parts = labelParts(c);
    // sizes are hundredths of the box; its inside is about 60px high on a phone
    assert.ok(l.size >= 17 && (!parts.caption || l.captionSize >= 14), `"${c[1]}" is too small: ${l.size.toFixed(1)}, ${l.captionSize.toFixed(1)}`);
    assert.ok(l.big.length * l.size + l.caption.length * l.captionSize <= 100, `"${c[1]}" is too tall`);
    const letters = (a) => [].concat(a).join("").replace(/\s/g, "");
    assert.equal(letters(l.big), letters(parts.big));
    assert.equal(letters(l.caption), letters(parts.caption));
  }
});
