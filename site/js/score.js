// Rarity scoring. An answer is ranked only against the other players who also
// fit the prompt, so every prompt runs the full 1–100 range.
//
//   score = 1 + 99 * (share of valid answers more famous than you)
//
// The most famous valid answer scores 1, the least famous scores 100,
// a wrong or blank answer scores 0.

export function rarityScore(fame, validFames) {
  const n = validFames.length;
  if (n <= 1) return 100;
  let moreFamous = 0;
  for (const f of validFames) if (f > fame) moreFamous++;
  return Math.round(1 + (99 * moreFamous) / (n - 1));
}

// candidates: ids the typed name could mean. Duplicate names count if any of
// them fits; if several fit we take the most famous (lowest score) so a
// shared name can't be gamed.
export function scoreAnswer(candidates, prompt, fameOf) {
  const valid = new Set(prompt.answers);
  const fits = candidates.filter((id) => valid.has(id));
  if (fits.length === 0) {
    return { points: 0, id: candidates[0] ?? null, fit: false };
  }
  const fames = prompt.answers.map(fameOf);
  let best = null;
  for (const id of fits) {
    const pts = rarityScore(fameOf(id), fames);
    if (best === null || pts < best.points) best = { points: pts, id, fit: true };
  }
  const rank = fames.filter((f) => f > fameOf(best.id)).length + 1;
  return { ...best, rank, of: fames.length };
}

export function band(points) {
  if (points === 0) return "miss";
  if (points >= 90) return "deep";
  if (points >= 60) return "bench";
  if (points >= 25) return "rotation";
  return "star";
}
