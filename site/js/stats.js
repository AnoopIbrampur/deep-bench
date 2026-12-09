// history: {dayNumber: totalScore}
export function summarize(history, today) {
  const days = Object.keys(history).map(Number).sort((a, b) => a - b);
  const played = days.length;
  const totals = days.map((d) => history[d]);
  const avg = played ? Math.round(totals.reduce((s, t) => s + t, 0) / played) : 0;
  const best = played ? Math.max(...totals) : 0;

  let longest = 0;
  let run = 0;
  let prev = null;
  for (const d of days) {
    run = prev !== null && d === prev + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  // current streak counts back from today (or yesterday if today isn't played yet)
  const set = new Set(days);
  let cur = 0;
  let d = set.has(today) ? today : today - 1;
  while (set.has(d)) {
    cur++;
    d--;
  }
  return { played, avg, best, streak: cur, longest };
}
