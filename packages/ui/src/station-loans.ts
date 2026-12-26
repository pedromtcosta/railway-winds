import type { StationChoice } from "@railway-winds/game-engine";
import type { Draft } from "./desk";
import type { TableView } from "./session-types";

/** Only a connected seat with an outstanding scoring decision may choose loans. */
export function stationOptions(view?: TableView): readonly StationChoice[] {
  if (!view?.connected) return [];
  const s = view.state;
  return s.phase === "scoring" && s.pendingStationPlayers.includes(s.playerId) ? s.stationOptions : [];
}

/** Assign the clicked physical lane, asking for its station when both ends qualify. */
export function pickStationTrack(view: TableView, draft: Draft, routeId: string, cityName?: string) {
  const matches = stationOptions(view).filter(choice => choice.routeId === routeId && (!cityName || choice.cityName === cityName));
  if (!matches.length) return;
  if (matches.length === 1) {
    draft.loans.set(matches[0].cityName, routeId);
    draft.loanTrack = undefined;
  } else {
    draft.loanTrack = routeId;
  }
}

/** Mark the precise tracks that can be borrowed, and the stations that can resolve an ambiguous click. */
export function paintStationLoans(board: SVGSVGElement, view: TableView | undefined, draft: Draft) {
  board.querySelectorAll(".loan-option, .loan-selected, .loan-endpoint").forEach(el =>
    el.classList.remove("loan-option", "loan-selected", "loan-endpoint"));
  const options = stationOptions(view);
  const picked = new Set(draft.loans.values());
  for (const id of new Set(options.map(o => o.routeId))) {
    const lane = CSS.escape(id);
    board.querySelectorAll(`[data-route="${lane}"], [data-track-line="${lane}"]`).forEach(el => {
      el.classList.add("loan-option");
      el.classList.toggle("loan-selected", picked.has(id) || draft.loanTrack === id);
    });
  }
  for (const option of options.filter(o => o.routeId === draft.loanTrack)) {
    board.querySelector(`[data-city="${CSS.escape(option.cityName)}"]`)?.classList.add("loan-endpoint");
  }
}
