import { Deck, type Card, type RandomIndex } from "./deck";
import type { City, GameMap } from "./game-map";
import { europeMap, europeObjectives } from "./maps/europe";
import { createEuropeTrainCards, type TrainCard } from "./train-cards";

export type Objective = {
  readonly endpoints: readonly [City, City];
  readonly points: number;
};

export type ObjectiveCard = Objective & Card;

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
    for (const id of playerIds) this.#hands.set(id, { trainCards: [], objectives: [], opening: "dealt" });
    for (let round = 0; round < startingHandSize; round++) {
      for (const hand of this.#hands.values()) {
        hand.trainCards.push(...this.#trains.draw(1));
        hand.objectives.push(...this.#objectives.draw(1));
      }
    }
    this.#fillVisibleTrainCards();
  }

  get trainDeck() { return this.#trains.state; }
  get objectiveDeck() { return this.#objectives.state; }
  get visibleTrainCards(): readonly TrainCard[] { return [...this.#visibleTrainCards]; }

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
    const { trainCards, objectives, opening } = this.#hand(playerId);
    return { trainCards: [...trainCards], objectives: [...objectives], opening };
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

  /** Confirm the final selection, optionally skipping the exchange. */
  keepObjectives(playerId: string, ids: readonly string[]): void {
    const hand = this.#hand(playerId);
    if (hand.opening === "ready") throw new Error("Opening objectives are already confirmed.");
    const kept = selectCards(hand.objectives, ids);
    this.#objectives.discard(hand.objectives.filter(card => !kept.includes(card)));
    hand.objectives = kept;
    hand.opening = "ready";
  }

  #activeHand(playerId: string): PlayerHand {
    if (this.currentPlayerId !== playerId) throw new Error("It is not this player's turn.");
    return this.#hand(playerId);
  }

  #nextTurn(): void {
    this.#turn = (this.#turn + 1) % this.playerIds.length;
    this.#picksRemaining = trainCardPicksPerTurn;
  }

  get #availableInDeck(): number {
    const { drawCount, discardCount } = this.trainDeck;
    return drawCount + discardCount;
  }

  #fillVisibleTrainCards(): void {
    const vacancies = this.map.visibleTrainCardCount - this.#visibleTrainCards.length;
    this.#visibleTrainCards.push(...this.#trains.draw(vacancies));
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
    const hand = this.#activeHand(playerId);
    if (this.#picksRemaining < trainCardPicksPerTurn) throw new Error("Choose your second train card.");
    if (ids.length === 0) throw new Error("Select at least one train card to pay.");
    const paid = selectCards(hand.trainCards, ids);
    this.#trains.discard(paid);
    hand.trainCards = hand.trainCards.filter(card => !paid.includes(card));
    this.#fillVisibleTrainCards();
    this.#nextTurn();
  }
}

export function createGame(playerIds: readonly string[], options?: GameOptions): Game {
  return new Game(playerIds, options);
}
