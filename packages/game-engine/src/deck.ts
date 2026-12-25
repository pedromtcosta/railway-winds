import { createHash, randomInt } from "node:crypto";

export interface Card {
  /** Stable across peers, unique to this physical copy within its deck. */
  readonly id: string;
}

export type RandomIndex = (upperBoundExclusive: number) => number;

interface DeckOptions {
  readonly randomIndex?: RandomIndex;
  readonly recycleDiscards?: boolean;
}

export class Deck<T extends Card> {
  #drawPile: T[] = [];
  #discardPile: T[] = [];
  readonly #deck = new Set<T>();
  #lastShuffleHash: string;
  readonly #randomIndex: RandomIndex;
  readonly #recycleDiscards: boolean;

  constructor(cards: readonly T[], { randomIndex = randomInt, recycleDiscards = true }: DeckOptions = {}) {
    if (new Set(cards.map(card => card.id)).size !== cards.length) {
      throw new Error("Every card in a deck needs a unique ID.");
    }
    this.#randomIndex = randomIndex;
    this.#recycleDiscards = recycleDiscards;
    this.#lastShuffleHash = this.#shuffleBelow(cards);
  }

  get state() {
    return {
      drawCount: this.#drawPile.length,
      discardCount: this.#discardPile.length,
      // SHA-256 of the UTF-8 JSON array of IDs, top first, immediately after a shuffle.
      lastShuffleHash: this.#lastShuffleHash,
    };
  }

  #shuffleBelow(cards: readonly T[]): string {
    const shuffled = [...cards];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = this.#randomIndex(i + 1);
      if (!Number.isInteger(j) || j < 0 || j > i) throw new RangeError("Invalid shuffle index.");
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const pile = this.#drawPile.concat(shuffled);
    const order = pile.map(card => card.id);
    const hash = createHash("sha256").update(JSON.stringify(order)).digest("hex");
    this.#drawPile = pile;
    return hash;
  }

  /** Draw up to count cards. Recycle discards only when the current pile falls short. */
  draw(count: number): T[] {
    return this.discardAndDraw([], count);
  }

  discard(cards: readonly T[]): void {
    this.discardAndDraw(cards, 0);
  }

  /** Commit a payment and its refill together, including when the refill needs a shuffle. */
  discardAndDraw(cards: readonly T[], count: number): T[] {
    if (!Number.isSafeInteger(count) || count < 0) throw new RangeError("Invalid draw count.");
    if (new Set(cards).size !== cards.length || cards.some(card => !this.#deck.has(card))) {
      throw new Error("Only distinct cards drawn from this deck can be discarded.");
    }
    const discards = cards.length ? this.#discardPile.concat(cards) : this.#discardPile;
    if (this.#recycleDiscards && count > this.#drawPile.length && discards.length > 0) {
      this.#lastShuffleHash = this.#shuffleBelow(discards);
      this.#discardPile = [];
    } else {
      this.#discardPile = discards;
    }
    for (const card of cards) this.#deck.delete(card);
    const drawn = this.#drawPile.splice(0, count);
    for (const card of drawn) this.#deck.add(card);
    return drawn;
  }
}
