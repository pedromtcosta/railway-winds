import { createGame, type Game, type GameOptions, type RouteBuildResult, type StationChoice } from "@railway-winds/game-engine";
import { applyAction, isRecord, parseAction } from "./actions";

/** Public tunnel draws are identified by the revision of the original claim, including after resolution. */
type TunnelReveal = Pick<RouteBuildResult, "playerId" | "route" | "color" | "revealed" | "extraCost" | "status"> & {
  revision: number;
};

/** Read only what this player may see, including any choice they need to finish. */
function snapshot(game: Game, playerId: string, revision: number, tunnelReveal?: TunnelReveal) {
  /** Public pile counts and the digest of the latest shuffle. */
  function pile({ drawCount, discardCount, lastShuffleHash }: Game["trainDeck"]) {
    return { drawCount, discardCount, lastShuffleHash };
  }
  return {
    playerId, revision, phase: game.phase, openingPlayerId: game.openingPlayerId, currentPlayerId: game.currentPlayerId,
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
export type PlayerState = Omit<ReturnType<typeof snapshot>, "phase"> & { phase: Game["phase"] | "scoring" };
/** Static board data sent once on each connection. */
export type Board = Pick<Game["map"], "routes" | "stationRules" | "endgame" | "visibleTrainCardCount" | "locomotiveResetCount" | "longObjectivePoints" | "maxPlayers">;
/** The host revision at which a move was applied and the result of a route attempt, when applicable. */
export interface Receipt {
  /** Monotonically increasing revision of the game after the action. */
  revision: number;
  /** Outcome of a route claim or pending tunnel decision. */
  route?: RouteBuildResult;
}

/** A single in-memory game and its per-seat command receipts. Only the host owns this object. */
export class Table {
  /** Game state owned by this host process. */
  readonly #game: Game;
  /** Successful commands indexed by seat and caller-assigned ID for reconnects. */
  readonly #receipts = new Map<string, Map<string, { action: string; receipt: Receipt }>>();
  /** Number of committed moves since setup. */
  #revision = 0;
  /** Last public tunnel attempt, without the player's private payment cards. */
  #tunnelReveal?: TunnelReveal;

  /** Create one engine in the agreed seating order. */
  constructor(players: readonly string[], options?: GameOptions) {
    this.#game = createGame(players, options);
    for (const player of players) this.#receipts.set(player, new Map());
  }

  /** Current public revision. */
  get revision() { return this.#revision; }

  /** Whether this local table is using its practice supply. */
  get unlimitedTrainCards() { return this.#game.unlimitedTrainCards; }

  /** Local playground control, deliberately outside the peer game-action protocol. */
  setUnlimitedTrainCards(enabled: boolean) {
    if (this.#game.unlimitedTrainCards === enabled) return;
    this.#game.setUnlimitedTrainCards(enabled);
    this.#revision++;
  }

  /** Copy the board configuration for a newly connected seat. */
  get board(): Board { return structuredClone(this.#game.map); }

  /** Copy a seat's current view so callers cannot mutate the engine through it. */
  state(player: string): PlayerState { return structuredClone(snapshot(this.#game, player, this.#revision, this.#tunnelReveal)); }

  /** Resolve a retry before checking its revision. Failed or stale moves leave the game untouched. */
  submit(player: string, command: unknown): Receipt {
    const receipts = this.#receipts.get(player);
    if (!receipts || !isRecord(command) || typeof command.id !== "string" || !command.id.length || command.id.length > 128 ||
      !Number.isSafeInteger(command.revision)) throw new Error("Invalid command.");
    const action = parseAction(command.action);
    const key = JSON.stringify(action);
    const previous = receipts.get(command.id);
    if (previous) {
      if (previous.action !== key) throw new Error("Command ID already used for a different action.");
      return structuredClone(previous.receipt);
    }
    if (command.revision !== this.#revision) throw new Error("Stale game revision.");
    const route = applyAction(this.#game, player, action);
    const receipt = { revision: ++this.#revision, route };
    if (route?.route.type === "underground") {
      const { playerId, route: track, color, revealed, extraCost, status } = route;
      const revision = action.type === "resolveUnderground" ? this.#tunnelReveal!.revision : receipt.revision;
      this.#tunnelReveal = { revision, playerId, route: track, color, revealed, extraCost, status };
    }
    receipts.set(command.id, { action: key, receipt });
    return structuredClone(receipt);
  }
}
