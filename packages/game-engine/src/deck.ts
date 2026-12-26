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
  /** Receive each committed shuffle digest in order, including the initial shuffle. */
  readonly onShuffle?: (hash: string) => void;
}

/** Constraint for a visible row when an ordinary redeal exceeds its limit again. */
interface RowLimit<T> {
  /** Target number of visible cards. */
  readonly size: number;
  /** Maximum number matching the restricted face. */
  readonly maximum: number;
  /** Identify cards of the restricted face. */
  readonly matches: (card: T) => boolean;
}

/** Owns one supply of uniquely identified cards and tracks moves between the draw pile, hands, and discards. */
export class Deck<T extends Card> {
  /** Cards still available to draw, with the next card at index zero. */
  #drawPile: T[] = [];
  /** Returned cards in discard order, eligible for reuse if recycling is enabled. */
  #discardPile: T[] = [];
  /** Physical card objects currently drawn from this deck and eligible to be discarded. */
  readonly #deck = new Set<T>();
  /** Digests in shuffle order, including repeated orders. */
  readonly #hashes: string[] = [];
  /** Observer used by the game to record shuffles across decks. */
  readonly #onShuffle?: (hash: string) => void;
  /** Defer notifications until a compound deck operation succeeds. */
  #inTransaction = false;
  /** Chooses which card to swap at each step of a shuffle. */
  readonly #randomIndex: RandomIndex;
  /** Controls whether discarded cards can be used to satisfy a future draw. */
  readonly #recycleDiscards: boolean;

  /** Check that physical IDs are unique and shuffle a copy of the starting supply. */
  constructor(cards: readonly T[], { randomIndex = randomInt, recycleDiscards = true, onShuffle }: DeckOptions = {}) {
    if (new Set(cards.map(card => card.id)).size !== cards.length) {
      throw new Error("Every card in a deck needs a unique ID.");
    }
    this.#randomIndex = randomIndex;
    this.#recycleDiscards = recycleDiscards;
    this.#onShuffle = onShuffle;
    this.#shuffle(cards, []);
  }

  /** Return pile sizes and the last shuffle digest without exposing the hidden draw order. */
  get state() {
    return {
      /** Cards currently in the draw pile. */
      drawCount: this.#drawPile.length,
      /** Cards currently in the discard pile. */
      discardCount: this.#discardPile.length,
      /** SHA-256 of the UTF-8 JSON array of physical IDs, top first, immediately after a shuffle. */
      lastShuffleHash: this.#hashes[this.#hashes.length - 1],
      /** Digest of each committed order, oldest first. */
      shuffleHashes: [...this.#hashes],
    };
  }

  /** A snapshot of the current discards in play order, newest last. */
  get discardedCards(): readonly T[] { return [...this.#discardPile]; }

  /** Issue a new physical copy from a supplemental supply, ready to spend through ordinary deck rules. */
  issueCopy(card: T): T {
    const copy = { ...card, id: crypto.randomUUID() };
    this.#deck.add(copy);
    return copy;
  }

  /** Shuffle a suffix, optionally arrange its opening row, and record the complete top-first order. */
  #shuffle(cards: readonly T[], prefix: readonly T[], arrange?: (order: T[]) => void): void {
    const shuffled = [...cards];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = this.#randomIndex(i + 1);
      if (!Number.isInteger(j) || j < 0 || j > i) throw new RangeError("Invalid shuffle index.");
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    arrange?.(shuffled);
    const pile = prefix.concat(shuffled);
    const order = pile.map(card => card.id);
    const hash = createHash("sha256").update(JSON.stringify(order)).digest("hex");
    this.#drawPile = pile;
    this.#hashes.push(hash);
    if (!this.#inTransaction) this.#onShuffle?.(hash);
  }

  /** Run a compound draw/refill atomically, including its shuffle history. */
  transaction<R>(action: () => R): R {
    const draw = [...this.#drawPile];
    const discard = [...this.#discardPile];
    const held = new Set(this.#deck);
    const nested = this.#inTransaction;
    const historyLength = this.#hashes.length;
    this.#inTransaction = true;
    let result: R;
    try {
      result = action();
    } catch (error) {
      this.#drawPile = draw;
      this.#discardPile = discard;
      this.#deck.clear();
      for (const card of held) this.#deck.add(card);
      this.#hashes.length = historyLength;
      throw error;
    } finally {
      this.#inTransaction = nested;
    }
    if (!nested) {
      for (const hash of this.#hashes.slice(historyLength)) this.#onShuffle?.(hash);
    }
    return result;
  }

  /** Draw the first matching card, leaving every other card in its previous order. */
  drawMatching(matches: (card: T) => boolean): T {
    const index = this.#drawPile.findIndex(matches);
    if (index < 0) throw new Error("No matching card in the draw pile.");
    const [card] = this.#drawPile.splice(index, 1);
    this.#deck.add(card);
    return card;
  }

  /** Count matching cards in the live pile without exposing its order. */
  countInDrawPile(matches: (card: T) => boolean): number {
    return this.#drawPile.filter(matches).length;
  }

  /** Recycle all discards beneath the live pile and record the combined order. */
  recycleDiscards(): void {
    if (!this.#recycleDiscards || !this.#discardPile.length) return;
    this.#shuffle(this.#discardPile, this.#drawPile);
    this.#discardPile = [];
  }

  /**
   * Return drawn cards and shuffle the whole pile. With a row limit, repeat ordinary shuffles
   * until the top row is legal. If a full row is impossible, deal the largest legal row.
   */
  reshuffleDrawn(cards: readonly T[], rowLimit?: RowLimit<T>): number {
    this.#validateDiscard(cards);
    return this.transaction(() => {
      const pool = [...this.#drawPile, ...cards];
      let available = pool.length;
      if (rowLimit) available = this.#shuffleForRow(pool, rowLimit);
      else this.#shuffle(pool, []);
      for (const card of cards) this.#deck.delete(card);
      return available;
    });
  }

  /** Record every full-pile redeal, including rejected orders. */
  #shuffleForRow(pool: T[], { matches, maximum, size }: RowLimit<T>): number {
    const unrestricted = pool.filter(card => !matches(card));
    const available = Math.min(size, pool.length, unrestricted.length + maximum);
    if (available < size) {
      this.#shuffle(pool, [], order => {
        // Every unrestricted card fits. Preserve the shuffled order within the row and the hidden pile.
        const hidden = new Set(order.filter(matches).slice(maximum));
        const row = order.filter(card => !hidden.has(card));
        order.splice(0, order.length, ...row, ...hidden);
      });
      return available;
    }

    this.#shuffle(pool, []);
    while (this.#drawPile.slice(0, size).filter(matches).length > maximum) {
      // A full shuffle is uniform from any input order. Arrange the next input so even a
      // deterministic source repeating the previous swaps would now produce a legal row.
      const legalOrder = unrestricted.concat(pool.filter(matches));
      const replacement = new Map(this.#drawPile.map((card, index) => [card, legalOrder[index]]));
      pool = pool.map(card => replacement.get(card)!);
      this.#shuffle(pool, []);
    }
    return size;
  }

  /** Require distinct physical cards currently outside the piles. */
  #validateDiscard(cards: readonly T[]): void {
    if (new Set(cards).size !== cards.length || cards.some(card => !this.#deck.has(card))) {
      throw new Error("Only distinct cards drawn from this deck can be discarded.");
    }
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
    this.#validateDiscard(cards);
    const discards = cards.length ? this.#discardPile.concat(cards) : this.#discardPile;
    if (this.#recycleDiscards && count > this.#drawPile.length && discards.length > 0) {
      this.#shuffle(discards, this.#drawPile);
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
