import { createGame, type Game, type GameOptions, type RouteBuildResult, type StationChoice } from "@railway-winds/game-engine";
import { GameTable, type SeatView } from "@railway-winds/multiplayer";
import { applyAction, parseAction, type GameAction } from "./actions";

/** Public tunnel draws are identified by the revision of the original claim, including after resolution. */
type TunnelReveal = Pick<RouteBuildResult, "playerId" | "route" | "color" | "revealed" | "extraCost" | "status"> & {
  revision: number;
};

/** Read only what this player may see, including any choice they need to finish. */
function snapshot(game: Game, playerId: string, tunnelReveal?: TunnelReveal) {
  /** Public pile counts and the digest of the latest shuffle. */
  function pile({ drawCount, discardCount, lastShuffleHash }: Game["trainDeck"]) {
    return { drawCount, discardCount, lastShuffleHash };
  }
  return {
    phase: game.phase, openingPlayerId: game.openingPlayerId, currentPlayerId: game.currentPlayerId,
    turnNumber: game.turnNumber, tunnelReveal,
    players: game.playerIds.map(id => {
      const hand = game.hand(id);
      return { id, trains: game.trainsRemaining(id), trainCards: hand.trainCards.length, objectives: hand.objectives.length };
    }),
    hand: game.hand(playerId), visibleTrainCards: game.visibleTrainCards, stations: game.stations,
    claimedRoutes: game.claimedRoutes.map(({ playerId, route }) => ({ playerId, routeId: route.id })),
    trainDeck: pile(game.trainDeck), discardedTrainCards: game.discardedTrainCards,
    objectiveDeck: pile(game.objectiveDeck), trainCardPicksRemaining: game.trainCardPicksRemaining,
    finalTurnsRemaining: game.finalTurnsRemaining, canPass: game.canPass(playerId),
    pendingUnderground: game.pendingUnderground?.playerId === playerId ? game.pendingUnderground : undefined,
    // Older guests require these fields on every snapshot. Current hosts score in the final move.
    pendingStationPlayers: [] as string[], stationOptions: [] as StationChoice[],
    scores: game.scores, result: game.result,
  };
}

/** Personalized state after the given host revision. */
export type PlayerState = Omit<ReturnType<typeof snapshot>, "phase"> & SeatView & { phase: Game["phase"] | "scoring" };
/** Static board data sent once on each connection. */
export type Board = Pick<Game["map"], "routes" | "stationRules" | "endgame" | "visibleTrainCardCount" | "locomotiveResetCount" | "longObjectivePoints" | "maxPlayers">;
/** The host revision at which a move was applied and the result of a route attempt, when applicable. */
export interface Receipt {
  /** Monotonically increasing revision of the game after the action. */
  revision: number;
  /** Outcome of a route claim or pending tunnel decision. */
  route?: RouteBuildResult;
}

/** Bind the engine's public setup, private projections and legal moves to the shared table. */
export class Table extends GameTable<GameAction, Board, Omit<PlayerState, keyof SeatView>, Omit<Receipt, "revision">> {
  readonly #game: Game;
  constructor(players: readonly string[], options?: GameOptions) {
    const game = createGame(players, options);
    let tunnelReveal: TunnelReveal | undefined;
    super(players, parseAction, {
      publicSetup: () => game.map,
      viewFor: player => snapshot(game, player, tunnelReveal),
      apply(player, action, nextRevision) {
        const route = applyAction(game, player, action);
        if (route?.route.type === "underground") {
          const { playerId, route: track, color, revealed, extraCost, status } = route;
          const revision = action.type === "resolveUnderground" ? tunnelReveal!.revision : nextRevision;
          tunnelReveal = { revision, playerId, route: track, color, revealed, extraCost, status };
        }
        return { route };
      },
    });
    this.#game = game;
  }

  get unlimitedTrainCards() { return this.#game.unlimitedTrainCards; }

  /** Local playground control, deliberately outside the peer game-action protocol. */
  setUnlimitedTrainCards(enabled: boolean) {
    if (this.#game.unlimitedTrainCards === enabled) return;
    this.#game.setUnlimitedTrainCards(enabled);
    this.advanceRevision();
  }
}
