import test from "node:test";
import assert from "node:assert/strict";
import { gameArt } from "../site/js/icons.js";
import { GAMES } from "../site/js/hub.js";

const rects = (svg) => [...svg.matchAll(/<rect x="(-?[\d.]+)" y="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="([^"]*)"\/>/g)];

test("every game in the lobby has its own drawing", () => {
  const all = GAMES.map((g) => gameArt(g.id));
  for (const [i, svg] of all.entries()) assert.match(svg, /^<svg /, `${GAMES[i].id} has no drawing`);
  assert.equal(new Set(all).size, GAMES.length);
});

test("every block sits on whole pixels inside the 28 by 28 frame, in a real color", () => {
  for (const g of GAMES) {
    const list = rects(gameArt(g.id));
    assert.ok(list.length > 5, g.id);
    for (const [, x, y, w, h, fill] of list) {
      const [a, b, c, d] = [x, y, w, h].map(Number);
      assert.ok([a, b, c, d].every(Number.isInteger) && a >= 0 && b >= 0 && c > 0 && d > 0 && a + c <= 28 && b + d <= 28, `${g.id}: ${x},${y} ${w}x${h}`);
      assert.match(fill, /^#[0-9a-f]{6}$/, g.id);
    }
  }
});

test("a game without a drawing gets nothing", () => {
  assert.equal(gameArt("nope"), "");
});
