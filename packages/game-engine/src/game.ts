import { Deck, type Card, type RandomIndex } from "./deck";
import type { City, GameMap, RouteId } from "./game-map";
import { europeMap, europeObjectives } from "./maps/europe";
import {
  checkBasePayment, checkRouteAvailable, matchesClaim,
  type RouteBuildDetails, type RouteBuildResult, type RouteClaim,
} from "./route-claim";
import { createEuropeTrainCards, type TrainCard } from "./train-cards";

export type Objective = {
  readonly endpoints: readonly [City, City];
  readonly points: number;
};

export type ObjectiveCard = Objective & Card;

export interface Station {
  readonly playerId: string;
  readonly city: City;
}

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

export interface GameState {
  readonly playerIds: readonly string[];
}

export interface GameOptions {
  readonly map?: GameMap;
  readonly trainCards?: readonly TrainCard[];
  readonly objectives?: readonly Objective[];
  readonly randomIndex?: RandomIndex;
}

interface PlayerHand {
  trainCards: TrainCard[];
  objectives: ObjectiveCard[];
  offeredObjectives: ObjectiveCard[];
  opening: "dealt" | "exchanged" | "ready";
}

function selectCards<T extends Card>(hand: readonly T[], ids: readonly string[]): T[] {
  const requested = new Set(ids);
  const selected = hand.filter(card => requested.has(card.id));
  if (selected.length !== ids.length) throw new Error("Select distinct cards from your hand.");
  return selected;
}

const startingHandSize = 4;
const trainCardPicksPerTurn = 2;

export class Game implements GameState {
  readonly playerIds: readonly string[];
  readonly map: GameMap;
  readonly #hands = new Map<string, PlayerHand>();
  readonly #trains: Deck<TrainCard>;
  readonly #objectives: Deck<ObjectiveCard>;
  readonly #visibleTrainCards: TrainCard[] = [];
  readonly #stations: Station[] = [];
  readonly #claimedRoutes: RouteClaim[] = [];
  #underground?: RouteBuildDetails;
  #turn = 0;
  #picksRemaining = trainCardPicksPerTurn;

  constructor(playerIds: readonly string[], options: GameOptions = {}) {
    if (new Set(playerIds).size !== playerIds.length) throw new Error("Player IDs must be unique.");
    const objectives = options.objectives ?? europeObjectives;
    const trains = options.trainCards ?? createEuropeTrainCards();
    const dealSize = startingHandSize * playerIds.length;
    if (trains.length < dealSize || objectives.length < dealSize) {
      throw new Error("Each player needs four train cards and four objectives for the opening deal.");
    }

    this.playerIds = Object.freeze([...playerIds]);
    this.map = options.map ?? europeMap;
    const { randomIndex } = options;
    this.#trains = new Deck(trains, { randomIndex });
    this.#objectives = new Deck(makeObjectiveCards(objectives), { randomIndex, recycleDiscards: false });
    for (const id of playerIds) {
      this.#hands.set(id, { trainCards: [], objectives: [], offeredObjectives: [], opening: "dealt" });
    }
    for (let round = 0; round < startingHandSize; round++) {
      for (const hand of this.#hands.values()) {
        hand.trainCards.push(...this.#trains.draw(1));
        hand.objectives.push(...this.#objectives.draw(1));
      }
    }
    this.#visibleTrainCards.push(...this.#trains.draw(this.map.visibleTrainCardCount));
  }

  get trainDeck() { return this.#trains.state; }
  get objectiveDeck() { return this.#objectives.state; }
  get visibleTrainCards(): readonly TrainCard[] { return [...this.#visibleTrainCards]; }
  get stations(): readonly Station[] { return [...this.#stations]; }
  get claimedRoutes(): readonly RouteClaim[] { return [...this.#claimedRoutes]; }
  get pendingUnderground(): RouteBuildDetails | undefined { return this.#underground; }

  get trainCardPicksRemaining(): number {
    return this.currentPlayerId === undefined ? 0 : this.#picksRemaining;
  }

  get phase(): "opening" | "turns" {
    for (const hand of this.#hands.values()) {
      if (hand.opening !== "ready") return "opening";
    }
    return "turns";
  }

  get currentPlayerId(): string | undefined {
    return this.phase === "turns" ? this.playerIds[this.#turn] : undefined;
  }

  #hand(playerId: string): PlayerHand {
    const hand = this.#hands.get(playerId);
    if (!hand) throw new Error("Unknown player.");
    return hand;
  }

  hand(playerId: string) {
    const { trainCards, objectives, offeredObjectives, opening } = this.#hand(playerId);
    return {
      trainCards: [...trainCards], objectives: [...objectives],
      offeredObjectives: [...offeredObjectives], opening,
    };
  }

  /** Replace any subset once, before confirming the objectives to keep. */
  replaceObjectives(playerId: string, ids: readonly string[]): void {
    const hand = this.#hand(playerId);
    if (hand.opening !== "dealt") throw new Error("The opening exchange is already complete.");
    const returned = selectCards(hand.objectives, ids);
    if (returned.length > this.objectiveDeck.drawCount) throw new Error("Too few fresh objectives.");
    const replacements = this.#objectives.draw(returned.length);
    this.#objectives.discard(returned);
    hand.objectives = hand.objectives.filter(card => !returned.includes(card)).concat(replacements);
    hand.opening = "exchanged";
  }

  /** Confirm the opening hand or choose from the latest objective draw. */
  keepObjectives(playerId: string, ids: readonly string[]): void {
    const hand = this.#hand(playerId);
    const opening = hand.opening !== "ready";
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

  #activeHand(playerId: string): PlayerHand {
    if (this.currentPlayerId !== playerId) throw new Error("It is not this player's turn.");
    if (this.#underground) throw new Error("Resolve the underground payment first.");
    const hand = this.#hand(playerId);
    if (hand.offeredObjectives.length > 0) throw new Error("Choose which drawn objectives to keep first.");
    return hand;
  }

  #startOfTurnHand(playerId: string): PlayerHand {
    const hand = this.#activeHand(playerId);
    if (this.#picksRemaining < trainCardPicksPerTurn) throw new Error("Choose your second train card.");
    return hand;
  }

  drawObjectives(playerId: string): ObjectiveCard[] {
    const hand = this.#startOfTurnHand(playerId);
    const offer = this.#objectives.draw(3);
    if (offer.length === 0) throw new Error("The objective draw pile is empty.");
    hand.offeredObjectives = offer;
    this.#picksRemaining = 0;
    return [...offer];
  }

  #nextTurn(): void {
    this.#underground = undefined;
    this.#turn = (this.#turn + 1) % this.playerIds.length;
    this.#picksRemaining = trainCardPicksPerTurn;
  }

  get #availableInDeck(): number {
    const { drawCount, discardCount } = this.trainDeck;
    return drawCount + discardCount;
  }

  #takeCard(hand: PlayerHand, card: TrainCard, picksUsed: number): TrainCard {
    hand.trainCards.push(card);
    this.#picksRemaining -= picksUsed;
    const canPickAgain = this.#availableInDeck > 0 || this.#visibleTrainCards.some(visible => visible.type === "colored");
    if (this.#picksRemaining === 0 || !canPickAgain) this.#nextTurn();
    return card;
  }

  drawTrainCard(playerId: string): TrainCard {
    const hand = this.#activeHand(playerId);
    const [card] = this.#trains.draw(1);
    if (!card) throw new Error("The train card draw pile is empty.");
    return this.#takeCard(hand, card, 1);
  }

  purchaseTrainCard(playerId: string, cardId: string): TrainCard {
    const hand = this.#activeHand(playerId);
    const slot = this.#visibleTrainCards.findIndex(card => card.id === cardId);
    if (slot === -1) throw new Error("Choose a visible train card.");
    const card = this.#visibleTrainCards[slot];
    const cost = card.type === "locomotive" ? trainCardPicksPerTurn : 1;
    if (cost > this.#picksRemaining) throw new Error("A visible locomotive must be your first pick.");
    this.#visibleTrainCards.splice(slot, 1, ...this.#trains.draw(1));
    return this.#takeCard(hand, card, cost);
  }

  payTrainCards(playerId: string, ids: readonly string[]): void {
    const hand = this.#startOfTurnHand(playerId);
    if (ids.length === 0) throw new Error("Select at least one train card to pay.");
    const paid = selectCards(hand.trainCards, ids);
    this.#spendTrainCards(hand, paid);
    this.#nextTurn();
  }

  #spendTrainCards(hand: PlayerHand, paid: readonly TrainCard[]): void {
    const vacancies = this.map.visibleTrainCardCount - this.#visibleTrainCards.length;
    const refill = this.#trains.discardAndDraw(paid, vacancies);
    hand.trainCards = hand.trainCards.filter(card => !paid.includes(card));
    this.#visibleTrainCards.push(...refill);
  }

  buildRoute(playerId: string, routeId: RouteId, cardIds: readonly string[]): RouteBuildResult {
    const hand = this.#startOfTurnHand(playerId);
    const route = this.map.routes.find(route => route.id === routeId);
    if (!route) throw new Error("Choose a route on the game map.");
    checkRouteAvailable(route, playerId, this.#claimedRoutes);
    const baseCards = selectCards(hand.trainCards, cardIds);
    const color = checkBasePayment(route, baseCards);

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
  }

  /** Pay the revealed surcharge, or pass null to decline and end the turn. */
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

  #completeRoute(hand: PlayerHand, attempt: RouteBuildDetails, paid: readonly TrainCard[]): RouteBuildResult {
    this.#spendTrainCards(hand, paid);
    this.#claimedRoutes.push(Object.freeze({ playerId: attempt.playerId, route: attempt.route }));
    this.#nextTurn();
    return { ...attempt, status: "built" };
  }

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

export function createGame(playerIds: readonly string[], options?: GameOptions): Game {
  return new Game(playerIds, options);
}
