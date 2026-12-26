import { standings, type GameResult, type PlayerScore } from "@railway-winds/game-engine/scoring";
import { esc } from "./cards";

/** Render the published standings and each seat's signed score breakdown. */
export function scoreSheet(scores: readonly PlayerScore[], result: GameResult) {
  const points = (n: number) => Number(n.toFixed(2));
  const headline = result.status === "draw" ? "Draw between " + result.playerIds.map(esc).join(" &amp; ") :
    esc(result.playerIds[0]) + " wins";
  return `<p class="score-headline">${headline}</p>` + standings(scores).map(({ score, completed, rank }) =>
    `<details class="score"><summary><span class="score-rank">#${rank}</span><strong>${esc(score.playerId)}</strong>
      <span>${completed} / ${score.objectives.length} tickets</span><b>${points(score.total)} pts</b></summary>
      <dl><dt>Connections</dt><dd>${score.routePoints}</dd><dt>Objectives</dt><dd>${score.objectivePoints}</dd>
      <dt>Longest route</dt><dd>${points(score.longestRoutePoints)}</dd><dt>Unused stations</dt><dd>${score.unusedStationPoints}</dd></dl>
      <ul>${score.objectives.map(t => `<li>${t.completed ? "✓" : "×"} ${esc(t.objective.endpoints.map(c => c.name).join(" – "))} <b>${t.points}</b></li>`).join("")}</ul></details>`
  ).join("");
}
