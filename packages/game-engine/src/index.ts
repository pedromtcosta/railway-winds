export { GameMap } from "./game-map";
export type { City, CityId, Route, RouteColor, RouteId, RouteType } from "./game-map";

export interface GameState {
  readonly playerIds: readonly string[];
}

export function createGame(playerIds: readonly string[]): GameState {
  return { playerIds: [...playerIds] };
}
