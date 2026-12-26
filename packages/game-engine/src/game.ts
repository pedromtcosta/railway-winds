import { Deck, type Card, type RandomIndex } from "./deck";
import type { City, GameMap, RouteId } from "./game-map";
import { europeMap, europeObjectives } from "./maps/europe";
import {
  checkBasePayment, routeUnavailable, matchesClaim,
  type RouteBuildDetails, type RouteBuildResult, type RouteClaim,
} from "./route-claim";
import { createEuropeTrainCards, trainCardColors, type TrainCard } from "./train-cards";
import { determineResult, scoreGame, type GameResult, type PlayerScore, type StationChoice } from "./scoring";

/** A ticket describing a connection between two cities and its point value. */
export type Objective = {
  /** Cities the ticket asks the player to connect. */
  readonly endpoints: readonly [City, City];
  /** Point value printed on this objective. */
  readonly points: number;
};

/** A physical objective ticket with its own deck ID, even when another copy has the same endpoints and value. */
export type ObjectiveCard = Objective & Card;

/** A player's station occupying one city on the map. */
export interface Station {
  /** ID of the player who paid to build the station. */
  readonly playerId: string;
  /** The map city occupied by this station. */
  readonly city: City;
}

/** Identify each ticket by its unordered city names, point value, and copy number. */
function makeObjectiveCards(objectives: readonly Objective[]): ObjectiveCard[] {
  const copies = new Map<string, number>();
  return objectives.map(objective => {
    const cities = objective.endpoints.map(city => city.name).sort();
    const key = JSON.stringify([...cities, objective.points]);
    const copy = (copies.get(key) ?? 0) + 1;
    copies.set(key, copy);
    return { ...objective, id: `objective:${key}#${copy}` };
  });
}

/** Turn order shared with callers that only need the list of seated players. */
export interface GameState {
  /** Player IDs in the order they take turns. */
  readonly playerIds: readonly string[];
}

/** Overrides for the map, card supplies, and shuffle used when starting a game. */
export interface GameOptions {
  /** Board and station rules to use. Defaults to the Europe map. */
  readonly map?: GameMap;
  /** Physical train cards to shuffle and deal. Defaults to the Europe train deck. */
  readonly trainCards?: readonly TrainCard[];
  /** Tickets to assign IDs and shuffle. Defaults to the Europe objectives. */
  readonly objectives?: readonly Objective[];
  /** Index selector used by both decks for their initial shuffles and subsequent refills. */
  readonly randomIndex?: RandomIndex;
}

/** One committed shuffle in the order in which it occurred in the game. */
export interface ShuffleRecord {
  /** Supply that was shuffled. */
  readonly deck: "train" | "objective";
  /** SHA-256 digest of its full resulting draw order. */
  readonly hash: string;
}

/** Cards and outstanding objective choices for one player. */
interface PlayerHand {
  /** Train cards this player currently holds, including any proposed underground payment. */
  trainCards: TrainCard[];
  /** Opening tickets awaiting confirmation, then the objectives this player has kept. */
  objectives: ObjectiveCard[];
  /** Fresh tickets awaiting a decision after drawing objectives during a turn. */
  offeredObjectives: ObjectiveCard[];
  /** Tracks whether the player can still exchange tickets or has finished the opening selection. */
  opening: "dealt" | "exchanged" | "ready";
}

/** Resolve distinct IDs to cards in hand order. Throws if an ID is repeated or missing. */
function selectCards<T extends Card>(hand: readonly T[], ids: readonly string[]): T[] {
  const requested = new Set(ids);
  const selected = hand.filter(card => requested.has(card.id));
  if (selected.length !== ids.length) throw new Error("Select distinct cards from your hand.");
  return selected;
}

/** Number of cards dealt to each player from each deck during setup. */
const startingHandSize = 4;
/** Number of train-card picks available at the start of a turn. */
const trainCardPicksPerTurn = 2;

/** Runs the opening deal and player turns, including card payments and ownership of routes and stations. */
export class Game implements GameState {
  /** Player IDs in turn order, fixed at the opening deal. */
  readonly playerIds: readonly string[];
  /** Board supplying the track layout, station rules, train inventory, and scoring schedule. */
  readonly map: GameMap;
  /** Chronological history across both decks. */
  readonly #shuffles: ShuffleRecord[] = [];
  /** Consecutive forced passes since the last action changed the board or hands. */
  #passes = 0;
  /** Mutable hands keyed by the seated players' IDs. */
  readonly #hands = new Map<string, PlayerHand>();
  /** Reusable practice cards in the hands. Spending one issues a physical copy into the usual discard flow. */
  readonly #practiceCards = new Set<TrainCard>();
  /** Train supply shared by blind draws, visible refills, and underground reveals. */
  readonly #trains: Deck<TrainCard>;
  /** Objective supply. Exchanged and discarded tickets stay out of circulation. */
  readonly #objectives: Deck<ObjectiveCard>;
  /** Face-up train cards in their current slots. Purchases replace the card in the chosen slot. */
  readonly #visibleTrainCards: TrainCard[] = [];
  /** Built stations in placement order. */
  readonly #stations: Station[] = [];
  /** Physical routes that players have successfully paid for. */
  readonly #claimedRoutes: RouteClaim[] = [];
  /** Underground attempt awaiting its claimant's decision on the revealed surcharge. */
  #underground?: RouteBuildDetails;
  /** Zero-based turn count, including turns played by the same solo seat. */
  #turn = 0;
  /** Full turns still due after the trigger. Undefined until a player ends a turn at the train threshold. */
  #finalTurnsRemaining?: number;
  /** Confirmed station loans for each seat, including empty selections. */
  readonly #stationChoices = new Map<string, readonly StationChoice[]>();
  /** Final score sheet, published once the last station owner decides. */
  #scores?: readonly PlayerScore[];
  /** Train picks left this turn. A pending objective or underground decision uses both picks. */
  #picksRemaining = trainCardPicksPerTurn;

  /**
   * Shuffle both supplies, deal four cards from each to every player in round-robin order, then fill the visible row.
   * @param playerIds - Unique player IDs in turn order. The first seat opens play.
   * @param options - Optional board, card supplies, and source of shuffle indices.
   * @throws If seating violates the board's limits, seats repeat, or supplies cannot satisfy the deal.
   */
  constructor(playerIds: readonly string[], options: GameOptions = {}) {
    if (playerIds.length === 0) throw new Error("Seat at least one player before starting a game.");
    if (new Set(playerIds).size !== playerIds.length) throw new Error("Player IDs must be unique.");
    this.map = options.map ?? europeMap;
    if (this.map.maxPlayers !== undefined && playerIds.length > this.map.maxPlayers) {
      throw new Error(`This map supports at most ${this.map.maxPlayers} players.`);
    }
    const objectives = options.objectives ?? europeObjectives;
    const trains = options.trainCards ?? createEuropeTrainCards();
    const dealSize = startingHandSize * playerIds.length;
    if (trains.length < dealSize || objectives.length < dealSize) {
      throw new Error("Each player needs four train cards and four objectives for the opening deal.");
    }

    this.playerIds = Object.freeze([...playerIds]);
    const { randomIndex } = options;
    const longPoints = this.map.longObjectivePoints;
    const longCount = objectives.filter(card => longPoints.includes(card.points)).length;
    if (longPoints.length && (longCount < playerIds.length || objectives.length - longCount < 3 * playerIds.length)) {
      throw new Error("Each player needs one long and three regular opening objectives on this map.");
    }
    this.#trains = new Deck(trains, {
      randomIndex,
      onShuffle: hash => this.#shuffles.push(Object.freeze({ deck: "train", hash })),
    });
    this.#objectives = new Deck(makeObjectiveCards(objectives), {
      randomIndex, recycleDiscards: false,
      onShuffle: hash => this.#shuffles.push(Object.freeze({ deck: "objective", hash })),
    });
    for (const id of playerIds) {
      this.#hands.set(id, { trainCards: [], objectives: [], offeredObjectives: [], opening: "dealt" });
    }
    for (let round = 0; round < startingHandSize; round++) {
      for (const hand of this.#hands.values()) {
        hand.trainCards.push(...this.#trains.draw(1));
        if (longPoints.length) {
          const dealLong = round === 0;
          hand.objectives.push(this.#objectives.drawMatching(card => longPoints.includes(card.points) === dealLong));
        } else {
          hand.objectives.push(...this.#objectives.draw(1));
        }
      }
    }
    this.#refillMarket([]);
  }

  /** Initial shuffles and all committed reshuffles, oldest first. */
  get shuffleHistory(): readonly ShuffleRecord[] { return [...this.#shuffles]; }

  /** Whether seats have access to the unlimited practice supply. */
  get unlimitedTrainCards(): boolean { return this.#practiceCards.size > 0; }

  /** Change the practice supply between decisions, preserving ordinary cards and the live deck. */
  setUnlimitedTrainCards(enabled: boolean): void {
    if (enabled === this.unlimitedTrainCards) return;
    if (this.#underground) throw new Error("Finish the tunnel payment before changing the practice supply.");
    if (!enabled) {
      for (const hand of this.#hands.values()) hand.trainCards = hand.trainCards.filter(c => !this.#practiceCards.has(c));
      this.#practiceCards.clear();
      return;
    }
    // Every possible single payment fits, including a tunnel's three extra cards and an excess selection.
    const copies = 1 + Math.max(1, ...(this.map.stationRules?.costs ?? []),
      ...this.map.routes.map(r => r.length + (r.type === "underground" ? 3 : 0)));
    for (const hand of this.#hands.values()) {
      const supply: TrainCard[] = [];
      for (const suit of [...trainCardColors, "locomotive"] as const) {
        for (let i = 0; i < copies; i++) {
          const id = crypto.randomUUID();
          const card: TrainCard = suit === "locomotive" ? { type: "locomotive", id } : { type: "colored", color: suit, id };
          this.#practiceCards.add(card);
          supply.push(card);
        }
      }
      hand.trainCards.unshift(...supply);
    }
  }

  /** Seat whose opening selection is due next. The same order is used for regular turns. */
  get openingPlayerId(): string | undefined {
    return this.playerIds.find(id => this.#hands.get(id)!.opening !== "ready");
  }

  /** Final winner or draw, available together with the confirmed scores. */
  get result(): GameResult | undefined { return this.#scores && determineResult(this.#scores); }

  /** Train pile counts and the hash from the most recent shuffle. */
  get trainDeck() { return this.#trains.state; }
  /** Public train cards currently in the discard pile, newest last. */
  get discardedTrainCards() { return this.#trains.discardedCards; }
  /** Objective pile counts and the hash of the initial ticket shuffle. */
  get objectiveDeck() { return this.#objectives.state; }
  /** Snapshot of the train cards currently available to purchase, in slot order. */
  get visibleTrainCards(): readonly TrainCard[] { return [...this.#visibleTrainCards]; }
  /** Snapshot of station placements and their owners. */
  get stations(): readonly Station[] { return [...this.#stations]; }
  /** Snapshot of the tracks that players own. */
  get claimedRoutes(): readonly RouteClaim[] { return [...this.#claimedRoutes]; }
  /** The original reveal and base payment while an underground surcharge is pending. */
  get pendingUnderground(): RouteBuildDetails | undefined { return this.#underground; }

  /** Train picks left for the current seat. Returns zero during setup or a pending decision. */
  get trainCardPicksRemaining(): number {
    return this.currentPlayerId === undefined ? 0 : this.#picksRemaining;
  }

  /** Current stage, including the final round and the post-play station selection. */
  get phase(): "opening" | "turns" | "final-round" | "scoring" | "finished" {
    if (this.#scores) return "finished";
    if (this.#finalTurnsRemaining === 0) return "scoring";
    if (this.#finalTurnsRemaining !== undefined) return "final-round";
    for (const hand of this.#hands.values()) {
      if (hand.opening !== "ready") return "opening";
    }
    return "turns";
  }

  /** Active seat during regular and final turns. Station decisions after play can arrive in any order. */
  get currentPlayerId(): string | undefined {
    const phase = this.phase;
    return phase === "turns" || phase === "final-round" ? this.playerIds[this.#turn % this.playerIds.length] : undefined;
  }

  /** Ordinal of the active regular or final turn. */
  get turnNumber(): number | undefined { return this.currentPlayerId === undefined ? undefined : this.#turn + 1; }

  /** Full final turns remaining, including the active one. Undefined until the final round starts. */
  get finalTurnsRemaining(): number | undefined { return this.#finalTurnsRemaining; }

  /** Final score breakdowns in seating order, available after all station choices are settled. */
  get scores(): readonly PlayerScore[] | undefined { return this.#scores; }

  /** Train pieces still available to place. Only successfully claimed tracks consume pieces. */
  trainsRemaining(playerId: string): number {
    this.#hand(playerId);
    let remaining = this.map.endgame.startingTrains;
    for (const claim of this.#claimedRoutes) {
      if (claim.playerId === playerId) remaining -= claim.route.length;
    }
    return remaining;
  }

  /** Owners who still have a station choice to confirm after the last turn. */
  get pendingStationPlayers(): readonly string[] {
    return this.phase === "scoring" ? this.playerIds.filter(id => !this.#stationChoices.has(id)) : [];
  }

  /** List each opposing track incident to one of this player's stations on the current board. */
  stationRouteOptions(playerId: string): readonly StationChoice[] {
    this.#hand(playerId);
    const options: StationChoice[] = [];
    for (const { playerId: owner, city } of this.#stations) {
      if (owner !== playerId) continue;
      for (const claim of this.#claimedRoutes) {
        if (claim.playerId !== playerId && claim.route.endpoints.some(endpoint => endpoint.name === city.name)) {
          options.push({ cityName: city.name, routeId: claim.route.id });
        }
      }
    }
    return options;
  }

  /**
   * Confirm a player's station loans once, after the final round. Pick at most one track per built station.
   * Omit a station to skip borrowing from it. The same choices apply to every ticket that player holds.
   */
  chooseStationRoutes(playerId: string, choices: readonly StationChoice[]): void {
    if (this.phase !== "scoring" || this.#stationChoices.has(playerId)) throw new Error("No pending station choice for this player.");
    const options = this.stationRouteOptions(playerId);
    const cities = new Set<string>();
    for (const { cityName, routeId } of choices) {
      if (cities.has(cityName)) throw new Error("Choose at most one route per station.");
      if (!options.some(option => option.cityName === cityName && option.routeId === routeId)) {
        throw new Error("Choose an opposing claimed track incident to your station.");
      }
      cities.add(cityName);
    }
    const confirmed = choices.map(({ cityName, routeId }) => Object.freeze({ cityName, routeId }));
    this.#stationChoices.set(playerId, Object.freeze(confirmed));
    this.#scoreIfReady();
  }

  /** Publish scores when every station owner with an eligible connection has confirmed their choice. */
  #scoreIfReady(): void {
    if (this.#stationChoices.size !== this.playerIds.length) return;
    this.#scores = scoreGame(this.map, this.#claimedRoutes, this.playerIds.map(playerId => ({
      playerId, objectives: this.#hand(playerId).objectives,
      stationsBuilt: this.#stations.filter(station => station.playerId === playerId).length,
      stationChoices: this.#stationChoices.get(playerId)!,
    })));
  }

  /** Look up the mutable hand for a seated player. Throws for an unknown ID. */
  #hand(playerId: string): PlayerHand {
    const hand = this.#hands.get(playerId);
    if (!hand) throw new Error("Unknown player.");
    return hand;
  }

  /** Read a player's train cards, objectives, pending offer, and opening status as a snapshot. */
  hand(playerId: string) {
    const { trainCards, objectives, offeredObjectives, opening } = this.#hand(playerId);
    return {
      /** Train cards the player currently holds. */
      trainCards: [...trainCards],
      /** Opening tickets during setup, then the tickets the player has kept. */
      objectives: [...objectives],
      /** Tickets awaiting a decision after an in-turn objective draw. */
      offeredObjectives: [...offeredObjectives],
      /** Whether the player may still exchange opening tickets or has confirmed their choice. */
      opening,
    };
  }

  /** Exchange the selected opening ticket IDs for the same number of fresh tickets, once per player. */
  replaceObjectives(playerId: string, ids: readonly string[]): void {
    const hand = this.#hand(playerId);
    if (hand.opening !== "dealt") throw new Error("The opening exchange is already complete.");
    if (this.openingPlayerId !== playerId) throw new Error("Wait for your opening selection in seating order.");
    const returned = selectCards(hand.objectives, ids);
    if (returned.length > this.objectiveDeck.drawCount) throw new Error("Too few fresh objectives.");
    const replacements = this.#objectives.draw(returned.length);
    this.#objectives.discard(returned);
    hand.objectives = hand.objectives.filter(card => !returned.includes(card)).concat(replacements);
    hand.opening = "exchanged";
  }

  /**
   * Keep the selected ticket IDs and permanently discard the rest of the offer.
   * Keep at least two during setup or at least one from a later draw. A later selection ends the turn.
   */
  keepObjectives(playerId: string, ids: readonly string[]): void {
    const hand = this.#hand(playerId);
    const opening = hand.opening !== "ready";
    if (opening && this.openingPlayerId !== playerId) throw new Error("Wait for your opening selection in seating order.");
    const offer = opening ? hand.objectives : hand.offeredObjectives;
    if (!opening && offer.length === 0) throw new Error("There are no objectives to choose from.");
    const kept = selectCards(offer, ids);
    if (opening && kept.length < 2) throw new Error("Keep at least two opening objectives.");
    if (!opening && kept.length < 1) throw new Error("Keep at least one drawn objective.");
    this.#objectives.discard(offer.filter(card => !kept.includes(card)));
    if (opening) {
      hand.objectives = kept;
      hand.opening = "ready";
    } else {
      hand.objectives.push(...kept);
      hand.offeredObjectives = [];
      this.#nextTurn();
    }
  }

  /** Get the active player's hand. Any pending objective choice or underground payment must be resolved first. */
  #activeHand(playerId: string): PlayerHand {
    if (this.currentPlayerId !== playerId) throw new Error("It is not this player's turn.");
    if (this.#underground) throw new Error("Resolve the underground payment first.");
    const hand = this.#hand(playerId);
    if (hand.offeredObjectives.length > 0) throw new Error("Choose which drawn objectives to keep first.");
    return hand;
  }

  /** Require the active player to have both train picks available for a full-turn action. */
  #startOfTurnHand(playerId: string): PlayerHand {
    const hand = this.#activeHand(playerId);
    if (this.#picksRemaining < trainCardPicksPerTurn) throw new Error("Choose your second train card.");
    return hand;
  }

  /** Offer up to three fresh tickets at the start of a turn. The player must keep at least one to pass play. */
  drawObjectives(playerId: string): ObjectiveCard[] {
    const hand = this.#startOfTurnHand(playerId);
    const offer = this.#objectives.draw(3);
    if (offer.length === 0) throw new Error("The objective draw pile is empty.");
    hand.offeredObjectives = offer;
    this.#picksRemaining = 0;
    return [...offer];
  }

  /** Advance after a complete action. The trigger turn is followed by one full turn per seat. */
  #nextTurn(forcedPass = false): void {
    this.#passes = forcedPass ? this.#passes + 1 : 0;
    this.#underground = undefined;
    if (this.#finalTurnsRemaining !== undefined) {
      this.#finalTurnsRemaining--;
    } else if (this.trainsRemaining(this.playerIds[this.#turn % this.playerIds.length]) <= this.map.endgame.finalRoundThreshold) {
      this.#finalTurnsRemaining = this.playerIds.length;
    }
    if (this.#passes === this.playerIds.length && this.#finalTurnsRemaining === undefined) this.#finalTurnsRemaining = 0;
    if (this.#finalTurnsRemaining === 0) {
      for (const id of this.playerIds) {
        if (this.stationRouteOptions(id).length === 0) this.#stationChoices.set(id, Object.freeze([]));
      }
      this.#scoreIfReady();
      return;
    }
    this.#turn++;
    this.#picksRemaining = trainCardPicksPerTurn;
  }

  /** Number of cards available for blind draws, including recyclable discards. */
  get #availableInDeck(): number {
    const { drawCount, discardCount } = this.trainDeck;
    return drawCount + discardCount;
  }

  /** Add a picked card to the hand and pass the turn when the picks are spent or there is no legal second pick. */
  #takeCard(hand: PlayerHand, card: TrainCard, picksUsed: number): TrainCard {
    hand.trainCards.push(card);
    this.#picksRemaining -= picksUsed;
    const canPickAgain = this.#availableInDeck > 0 || this.#visibleTrainCards.some(visible => visible.type === "colored");
    if (this.#picksRemaining === 0 || !canPickAgain) this.#nextTurn();
    return card;
  }

  /** Take one blind train card. A locomotive drawn this way also costs one pick. */
  drawTrainCard(playerId: string): TrainCard {
    const hand = this.#activeHand(playerId);
    const [card] = this.#trains.draw(1);
    if (!card) throw new Error("The train card draw pile is empty.");
    return this.#takeCard(hand, card, 1);
  }

  /** Take a visible card by ID and refill its slot if possible. Taking a visible locomotive costs both picks. */
  purchaseTrainCard(playerId: string, cardId: string): TrainCard {
    const hand = this.#activeHand(playerId);
    const slot = this.#visibleTrainCards.findIndex(card => card.id === cardId);
    if (slot === -1) throw new Error("Choose a visible train card.");
    const card = this.#visibleTrainCards[slot];
    const cost = card.type === "locomotive" ? trainCardPicksPerTurn : 1;
    if (cost > this.#picksRemaining) throw new Error("A visible locomotive must be your first pick.");
    this.#refillMarket([], slot);
    return this.#takeCard(hand, card, cost);
  }

  /** A forced pass is available only on a fresh turn with no legal draw, station, or route. */
  canPass(playerId: string): boolean {
    if (this.currentPlayerId !== playerId || this.#picksRemaining !== trainCardPicksPerTurn ||
        this.#availableInDeck || this.#visibleTrainCards.length || this.objectiveDeck.drawCount) return false;
    const cards = this.#hand(playerId).trainCards;
    const wild = cards.filter(card => card.type === "locomotive").length;
    const colors = new Map<string, number>();
    for (const card of cards) {
      if (card.type === "colored") colors.set(card.color, (colors.get(card.color) ?? 0) + 1);
    }
    const largest = Math.max(0, ...colors.values());
    const pieces = this.trainsRemaining(playerId);
    const canBuild = this.map.routes.some(route => route.length <= pieces &&
      route.length <= wild + (route.color === "grey" ? largest : colors.get(route.color) ?? 0) &&
      (route.type !== "ferry" || wild >= route.requiredLocomotives) &&
      !routeUnavailable(route, playerId, this.#claimedRoutes));
    if (canBuild) return false;
    const rules = this.map.stationRules;
    const cost = rules?.costs[this.#stations.filter(station => station.playerId === playerId).length];
    if (!rules || cost === undefined) return true;
    const available = (rules.requireSameColor ? largest : cards.length - wild) + (rules.allowLocomotives ? wild : 0);
    const occupied = new Set(this.#stations.map(station => station.city.name));
    return available < cost || !this.map.routes.some(route => route.endpoints.some(city => !occupied.has(city.name)));
  }

  /** Pass an otherwise unplayable turn. A full table of blocked seats proceeds to scoring. */
  passTurn(playerId: string): void {
    if (!this.canPass(playerId)) throw new Error("A forced pass requires an active turn with no legal move.");
    this.#nextTurn(true);
  }

  /** Refill the purchased slot immediately and commit any reshuffles together with the payment. */
  #refillMarket(payment: readonly TrainCard[], purchasedSlot?: number): void {
    const size = this.map.visibleTrainCardCount;
    const row = this.#trains.transaction(() => {
      const next = [...this.#visibleTrainCards];
      const slot = purchasedSlot ?? next.length;
      if (purchasedSlot !== undefined) next.splice(slot, 1);
      const discards = payment.map(card => this.#practiceCards.has(card) ? this.#trains.issueCopy(card) : card);
      const refill = this.#trains.discardAndDraw(discards, size - next.length);
      next.splice(slot, 0, ...refill);
      return refill.length ? this.#resetMarketIfNeeded(next) : next;
    });
    this.#visibleTrainCards.splice(0, this.#visibleTrainCards.length, ...row);
  }

  /** Return a locomotive-heavy row to the deck and deal a legal replacement with the available supply. */
  #resetMarketIfNeeded(row: TrainCard[]): TrainCard[] {
    const threshold = this.map.locomotiveResetCount;
    const size = this.map.visibleTrainCardCount;
    /** Count locomotives separately from colored train cards when deciding which cards can be shown. */
    const matches = (card: TrainCard) => card.type === "locomotive";
    if (threshold === undefined || row.filter(matches).length < threshold) return row;
    this.#trains.reshuffleDrawn(row);
    if (this.#trains.state.drawCount < size ||
        this.#trains.countInDrawPile(card => !matches(card)) < size - threshold + 1) {
      this.#trains.recycleDiscards();
    }
    const replacement = this.#trains.draw(size);
    if (replacement.filter(matches).length < threshold) return replacement;
    // Keep reshuffling a full supply. A scarce supply can show only its largest legal row.
    const available = this.#trains.reshuffleDrawn(replacement, { size, maximum: threshold - 1, matches });
    return this.#trains.draw(available);
  }

  /** Discard a construction payment and refill any vacant market slots before charging the hand. */
  #spendTrainCards(hand: PlayerHand, paid: readonly TrainCard[]): void {
    this.#refillMarket(paid);
    hand.trainCards = hand.trainCards.filter(card => this.#practiceCards.has(card) || !paid.includes(card));
  }

  /**
   * Attempt to buy one physical track as the player's full-turn action.
   * @param playerId - Active player who will own the track if the claim succeeds.
   * @param routeId - ID of the specific track, including which parallel track to claim.
   * @param cardIds - Distinct cards from the player's hand covering the route's base cost.
   * @returns The claim outcome and any underground reveal. Use {@link Game.resolveUnderground} when payment is pending.
   * @throws If the turn or track is invalid, or the player lacks the required pieces or base payment.
   * Both the train inventory and base cards are checked before any reveal.
   */
  buildRoute(playerId: string, routeId: RouteId, cardIds: readonly string[]): RouteBuildResult {
    const hand = this.#startOfTurnHand(playerId);
    const route = this.map.routes.find(route => route.id === routeId);
    if (!route) throw new Error("Choose a route on the game map.");
    const unavailable = routeUnavailable(route, playerId, this.#claimedRoutes);
    if (unavailable) throw new Error(unavailable);
    if (route.length > this.trainsRemaining(playerId)) throw new Error("Too few train pieces to build this route.");
    const baseCards = selectCards(hand.trainCards, cardIds);
    const color = checkBasePayment(route, baseCards);

    return this.#trains.transaction(() => {
      const revealed = route.type === "underground" ? this.#trains.draw(3) : [];
      if (revealed.length) this.#trains.discard(revealed);
      const extraCost = revealed.filter(card => matchesClaim(card, color)).length;
      const attempt = Object.freeze({
        playerId, route, color, extraCost, baseCards: Object.freeze(baseCards), revealed: Object.freeze(revealed),
      });
      if (extraCost === 0) return this.#completeRoute(hand, attempt, baseCards);

      const available = hand.trainCards.filter(card => !baseCards.includes(card) && matchesClaim(card, color));
      if (available.length < extraCost) {
        this.#nextTurn();
        return { ...attempt, status: "unaffordable" };
      }
      this.#underground = attempt;
      this.#picksRemaining = 0;
      return { ...attempt, status: "payment-required" };
    });
  }

  /**
   * Resolve the claimant's pending underground payment using the original reveal.
   * @param playerId - Player who made the pending claim.
   * @param extraCardIds - Additional matching cards, or null to decline and keep the base payment.
   * @returns The completed or declined attempt. Either outcome ends the turn.
   */
  resolveUnderground(playerId: string, extraCardIds: readonly string[] | null): RouteBuildResult {
    const attempt = this.#underground;
    if (!attempt || attempt.playerId !== playerId) throw new Error("No underground payment for this player.");
    if (extraCardIds === null) {
      this.#nextTurn();
      return { ...attempt, status: "declined" };
    }
    if (extraCardIds.length !== attempt.extraCost) throw new Error("Pay the exact underground surcharge.");
    const hand = this.#hand(playerId);
    const extra = selectCards(hand.trainCards.filter(card => !attempt.baseCards.includes(card)), extraCardIds);
    if (extra.some(card => !matchesClaim(card, attempt.color))) throw new Error("Extra cards must match the claimed color.");
    return this.#completeRoute(hand, attempt, [...attempt.baseCards, ...extra]);
  }

  /** Spend the agreed cards, record ownership of the track, and pass play to the next seat. */
  #completeRoute(hand: PlayerHand, attempt: RouteBuildDetails, paid: readonly TrainCard[]): RouteBuildResult {
    this.#spendTrainCards(hand, paid);
    this.#claimedRoutes.push(Object.freeze({ playerId: attempt.playerId, route: attempt.route }));
    this.#nextTurn();
    return { ...attempt, status: "built" };
  }

  /**
   * Build the player's next station as a full turn in an unoccupied city.
   * @param playerId - Active player whose station cost and hand are used.
   * @param cityName - Name of a city on the active map.
   * @param cardIds - Cards paying the map's cost for this player's next station.
   * @returns The station and its owner after payment succeeds.
   */
  buildStation(playerId: string, cityName: string, cardIds: readonly string[]): Station {
    const hand = this.#startOfTurnHand(playerId);
    const city = this.map.findCity(cityName);
    if (!city) throw new Error("Choose a city on the game map.");
    if (this.#stations.some(station => station.city.name === cityName)) {
      throw new Error("This city already has a station.");
    }
    const rules = this.map.stationRules;
    const built = this.#stations.filter(station => station.playerId === playerId).length;
    if (!rules || built >= rules.costs.length) throw new Error("No stations left to build on this map.");
    const cost = rules.costs[built];
    if (cardIds.length !== cost) throw new Error(`This station costs ${cost} train card(s).`);
    const paid = selectCards(hand.trainCards, cardIds);
    if (!rules.allowLocomotives && paid.some(card => card.type === "locomotive")) {
      throw new Error("This map does not accept locomotives for stations.");
    }
    const colors = paid.filter(card => card.type === "colored").map(card => card.color);
    if (rules.requireSameColor && new Set(colors).size > 1) throw new Error("Station colors must match.");

    this.#spendTrainCards(hand, paid);
    const station = Object.freeze({ playerId, city });
    this.#stations.push(station);
    this.#nextTurn();
    return station;
  }
}

/** Create a game in the supplied seating order, using the Europe board and decks by default. */
export function createGame(playerIds: readonly string[], options?: GameOptions): Game {
  return new Game(playerIds, options);
}
