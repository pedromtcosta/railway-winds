import { expect, test } from "bun:test";
import { createEuropeTrainCards, Deck } from "@railway-winds/game-engine";

/** Choose each shuffle position itself so the fixture keeps its original order. */
const keepOrder = (upper: number) => upper - 1;
const cards = ["a", "b", "c", "d", "e"].map(id => ({ id }));
/** Compute the expected digest independently from a top-first list of physical IDs. */
const hashOrder = (ids: string[]) => new Bun.CryptoHasher("sha256").update(JSON.stringify(ids)).digest("hex");

test("Europe has 110 individually identifiable train cards", () => {
  const trainCards = createEuropeTrainCards();
  const counts = new Map<string, number>();
  // Count the faces separately from the IDs so repeated colors and duplicate physical cards are distinguishable.
  for (const card of trainCards) {
    const key = card.type === "locomotive" ? card.type : card.color;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  expect(Object.fromEntries(counts)).toEqual({
    black: 12, blue: 12, green: 12, orange: 12, pink: 12,
    red: 12, white: 12, yellow: 12, locomotive: 14,
  });
  expect(new Set(trainCards.map(card => card.id)).size).toBe(110);
  expect(createEuropeTrainCards()).toEqual(trainCards);
});

test("the shuffle hash identifies the exact order, even for copies of the same color", () => {
  // Reverse two red copies and compare each shuffle hash with the IDs actually drawn.
  const pair = createEuropeTrainCards().filter(c => c.type === "colored" && c.color === "red").slice(0, 2);
  const first = new Deck(pair, { randomIndex: keepOrder });
  const swapped = new Deck(pair, { randomIndex: () => 0 });
  for (const deck of [first, swapped]) {
    expect(deck.state.lastShuffleHash).toBe(hashOrder(deck.draw(2).map(c => c.id)));
  }
  expect(first.state.lastShuffleHash).toBe(new Deck(pair, { randomIndex: keepOrder }).state.lastShuffleHash);
  expect(first.state.lastShuffleHash).not.toBe(swapped.state.lastShuffleHash);
  expect(() => new Deck([pair[0], { ...pair[0] }])).toThrow();
});

test("a short draw pile stays on top of the shuffled discards, including in the hash", () => {
  let recycle = false;
  const deck = new Deck(cards, { randomIndex: upper => recycle ? 0 : keepOrder(upper) });
  const [a, b, c] = deck.draw(3);
  deck.discard([a, b, c]);
  recycle = true;
  // The old pile is d,e. Shuffling a,b,c with index 0 at each step gives b,c,a.
  expect(deck.draw(3)).toEqual([cards[3], cards[4], b]);
  expect(deck.state.lastShuffleHash).toBe(hashOrder(["d", "e", "b", "c", "a"]));
  expect(deck.state.discardCount).toBe(0);
  expect(deck.state.drawCount).toBe(2);
  expect(deck.draw(2)).toEqual([c, a]);
});

test("drawing the exact remainder defers recycling until the next draw", () => {
  const deck = new Deck(cards, { randomIndex: keepOrder });
  const originalHash = deck.state.lastShuffleHash;
  const [a, b] = deck.draw(2);
  deck.discard([b, a]);
  // The last three cards satisfy this request exactly. The next positive draw must recycle b and a.
  expect(deck.draw(3)).toEqual(cards.slice(2));
  expect(deck.state.lastShuffleHash).toBe(originalHash);
  expect(deck.state.discardCount).toBe(2);
  expect(deck.draw(0)).toEqual([]);
  expect(deck.draw(1)).toEqual([b]);
  expect(deck.state.lastShuffleHash).toBe(hashOrder(["b", "a"]));
  expect(deck.draw(1)).toEqual([a]);
});

test("a request larger than both piles draws each available card once", () => {
  const deck = new Deck(cards, { randomIndex: keepOrder });
  const [a] = deck.draw(4);
  deck.discard([a]);
  // Only e remains undrawn and only a was returned. A request for six exhausts both piles.
  expect(deck.draw(6)).toEqual([cards[4], a]);
  expect(deck.draw(1)).toEqual([]);
  expect(deck.state.drawCount).toBe(0);
  expect(deck.state.discardCount).toBe(0);
});

test("an invalid draw or discard leaves the deck usable", () => {
  const deck = new Deck(cards, { randomIndex: keepOrder });
  expect(() => deck.draw(-1)).toThrow();
  expect(() => deck.draw(0.5)).toThrow();
  const [a] = deck.draw(1);
  // Reject a repeated card and a batch containing an undrawn card before accepting a single return of a.
  expect(() => deck.discard([a, a])).toThrow();
  expect(() => deck.discard([a, cards[1]])).toThrow();
  expect(deck.state.discardCount).toBe(0);
  deck.discard([a]);
  expect(() => deck.discard([a])).toThrow();
  expect(deck.draw(5)).toEqual([...cards.slice(1), a]);
});
