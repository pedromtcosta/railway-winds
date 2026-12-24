export interface GameState {
  readonly playerIds: readonly string[];
}

export function createGame(playerIds: readonly string[]): GameState {
  return { playerIds: [...playerIds] };
}
