import { createHash, randomInt } from "node:crypto";

/** A physical card whose ID can be used to compare deck orders across peers. */
export interface Card {
  /** Stable across peers, unique to this physical copy within its deck. */
  readonly id: string;
}

/** Choose an integer from zero (inclusive) to the supplied upper bound (exclusive). */
export type RandomIndex = (upperBoundExclusive: number) => number;

/** Shuffle and discard policies for one deck. */
interface DeckOptions {
  /** Index selector for each shuffle swap. Defaults to the runtime's random integer generator. */
  readonly randomIndex?: RandomIndex;
  /** Whether to shuffle discards back underneath the draw pile when a draw runs short. Defaults to true. */
  readonly recycleDiscards?: boolean;
}

/** Owns one supply of uniquely identified cards and tracks moves between the draw pile, hands, and discards. */
export class Deck<T extends Card> {
  /** Cards still available to draw, with the next card at index zero. */
  #drawPile: T[] = [];
  /** Returned cards in discard order, eligible for reuse if recycling is enabled. */
  #discardPile: T[] = [];
  /** Physical card objects currently drawn from this deck and eligible to be discarded. */
  readonly #deck = new Set<T>();
  /** Digest of the entire draw order immediately after the most recent shuffle. */
  #lastShuffleHash: string;
  /** Chooses which card to swap at each step of a shuffle. */
  readonly #randomIndex: RandomIndex;
  /** Controls whether discarded cards can be used to satisfy a future draw. */
  readonly #recycleDiscards: boolean;

  /** Check that physical IDs are unique and shuffle a copy of the starting supply. */
  constructor(cards: readonly T[], { randomIndex = randomInt, recycleDiscards = true }: DeckOptions = {}) {
    if (new Set(cards.map(card => card.id)).size !== cards.length) {
      throw new Error("Every card in a deck needs a unique ID.");
    }
    this.#randomIndex = randomIndex;
    this.#recycleDiscards = recycleDiscards;
    this.#lastShuffleHash = this.#shuffleBelow(cards);
  }

  /** Return pile sizes and the last shuffle digest without exposing the hidden draw order. */
  get state() {
    return {
      /** Cards currently in the draw pile. */
      drawCount: this.#drawPile.length,
      /** Cards currently in the discard pile. */
      discardCount: this.#discardPile.length,
      /** SHA-256 of the UTF-8 JSON array of physical IDs, top first, immediately after a shuffle. */
      lastShuffleHash: this.#lastShuffleHash,
    };
  }

  /** Shuffle the supplied cards beneath the remaining ones and hash the combined top-first order. */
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

  /** Return distinct drawn card objects to this deck's discard pile. Reject the whole batch if any is ineligible. */
  discard(cards: readonly T[]): void {
    this.discardAndDraw(cards, 0);
  }

  /**
   * Discard cards and draw their refill together. If the shuffle fails, both piles keep their prior order.
   * @param cards - Distinct physical cards previously drawn from this deck.
   * @param count - Number to draw. If recycling is enabled and the pile runs short, shuffle all discards
   *   (including this payment) beneath the remaining cards.
   * @returns Up to the requested number of cards, in draw order.
   */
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
