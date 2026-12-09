import { band } from "./score.js";

const SQUARES = { deep: "🟦", bench: "🟩", rotation: "🟨", star: "🟧", miss: "⬛" };

export function shareText(day, answers, url) {
  const total = answers.reduce((s, a) => s + a.points, 0);
  const row = answers.map((a) => SQUARES[band(a.points)]).join("");
  const deepest = Math.max(0, ...answers.map((a) => a.points));
  return [`Deep Bench #${day} · ${total}/${answers.length * 100}`, row, `Deepest cut: ${deepest}`, url]
    .filter(Boolean)
    .join("\n");
}

export const LEGEND = [
  ["🟦", "90–100 deep bench"],
  ["🟩", "60–89 bench"],
  ["🟨", "25–59 rotation"],
  ["🟧", "1–24 star"],
  ["⬛", "miss"],
];
