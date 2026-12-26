import { count, formatNumber, placeName, playerName, t, tiedNames } from "./i18n";
import type { TableView } from "./session-types";
import { standings, type GameResult, type PlayerScore } from "@railway-winds/game-engine/scoring";
import { europeMap } from "@railway-winds/game-engine/maps";
import { esc, routeName } from "./cards";

/** Show the physical tracks that counted toward this player's final tickets. */
function stationTracks(score: PlayerScore) {
  if (!score.stationChoices.length) return "";
  const rows = score.stationChoices.map(({ cityName, routeId }) => {
    const route = europeMap.routes.find(track => track.id === routeId);
    const label = route ? routeName(route) + (route.id.endsWith("#2") ? " · " + t("track 2") : "") : routeId;
    return `<li><b>${esc(placeName(cityName))}</b> · ${esc(label)}</li>`;
  });
  return `<h4>${t("Tracks used by stations")}</h4><ul>${rows.join("")}</ul>`;
}

/** Render the published standings and each seat's signed score breakdown. */
export function scoreSheet(scores: readonly PlayerScore[], result: GameResult, table?: TableView) {
  const name = (id: string) => playerName(id, table);
  const headline = result.status === "draw" ? t("Draw between {players}", { players: tiedNames(result.playerIds.map(name)) }) :
    t("{player} wins", { player: name(result.playerIds[0]) });
  return `<p class="score-headline">${esc(headline)}</p>` + standings(scores).map(({ score, completed, rank }) =>
    `<details class="score"><summary><span class="score-rank">#${rank}</span><strong>${esc(name(score.playerId))}</strong>
      <span>${completed} / ${count(score.objectives.length, "1 ticket", "{n} tickets")}</span><b>${formatNumber(score.total)} pts</b></summary>
      <dl><dt>${t("Connections")}</dt><dd>${esc(score.routePoints)}</dd><dt>${t("Objectives")}</dt><dd>${esc(score.objectivePoints)}</dd>
      <dt>${t("Longest route")}</dt><dd>${formatNumber(score.longestRoutePoints)}</dd><dt>${t("Unused stations")}</dt><dd>${esc(score.unusedStationPoints)}</dd></dl>
      <ul>${score.objectives.map(ticket => `<li>${ticket.completed ? "✓" : "×"} ${esc(ticket.objective.endpoints.map(c => placeName(c.name)).join(" – "))} <b>${esc(ticket.points)}</b></li>`).join("")}</ul>${stationTracks(score)}</details>`
  ).join("");
}
