import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { headHTML, labelHTML, labelParts, logoURL, setLabel } from "../site/js/gridhead.js";
import { gridFor } from "../site/js/crossovercore.js";

const file = new URL("../site/data/crossover-schedule.json", import.meta.url);
const hasData = existsSync(file);
const stat = (short) => ["some stat", short];
const flat = (item) => { const p = labelParts(item); return p.top ? [p.small, p.big] : [p.big, p.small]; };

test("a team shows its logo; a college with a team's name does not", () => {
  const html = headHTML(["Played for the Boston Celtics", "Celtics"], "row");
  assert.match(html, /^<img class="xo-logo" src="https:\/\/cdn\.nba\.com\/logos\/nba\/1610612738\/primary\/D\/logo\.svg" alt="Celtics"/);
  assert.equal(logoURL(["Went to college at Washington", "Washington"]), null);
  assert.match(headHTML(["Went to college at Washington", "Washington"], "col"), /College.*Washington/);
});

test("labels split into a big part and a small part, in reading order", () => {
  assert.deepEqual(flat(stat("25+ PPG season")), ["25+", "PPG season"]);
  assert.deepEqual(flat(stat("10,000+ rebounds")), ["10,000+", "rebounds"]);
  assert.deepEqual(flat(stat("1st-rounder, 1990s")), ["1st-rounder", "1990s"]);
  assert.deepEqual(flat(stat("1990s")), ["Played in", "1990s"]);
  assert.deepEqual(flat(stat("Played at 38+")), ["Played at", "38+"]);
  assert.deepEqual(flat(stat("No. 1 pick")), ["No. 1", "pick"]);
  assert.deepEqual(flat(["Went to college at Duke", "Duke"]), ["College", "Duke"]);
  assert.deepEqual(flat(stat("5 REB + 5 AST season")), ["5 REB + 5 AST season", ""]); // two numbers: neither is the headline
});

test("a label is escaped, and a decade keeps its small s", () => {
  assert.match(labelHTML(stat("<b>x</b>"), "row"), /&lt;b&gt;/);
  assert.match(labelHTML(stat("1990s"), "row"), /<i>1990<u>s<\/u><\/i>/);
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

test("in every grid, every other label fits a phone's box, readable and with no word broken", { skip: !hasData && "no data" }, () => {
  for (const c of criteria().filter((x) => !logoURL(x))) {
    for (const kind of ["col", "row"]) {
      const l = setLabel(c, kind);
      assert.ok(l.size >= 10, `${kind} "${c[1]}" is only ${l.size.toFixed(1)}px`);
      const parts = labelParts(c);
      for (const [lines, text] of [[l.big, parts.big], [l.small, parts.small]]) {
        // the lines are the text itself, broken only at spaces and after hyphens
        let rest = text;
        for (const line of lines) {
          assert.ok(rest.startsWith(line), `${kind} "${c[1]}": ${lines.join(" / ")}`);
          rest = rest.slice(line.length);
          assert.ok(!rest || rest[0] === " " || line.endsWith("-"), `${kind} "${c[1]}" breaks a word: ${lines.join(" / ")}`);
          rest = rest.trimStart();
        }
        assert.equal(rest, "");
      }
    }
  }
});
