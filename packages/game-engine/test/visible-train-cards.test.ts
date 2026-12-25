import { expect, test } from "bun:test";
import { createEuropeTrainCards, createGame, GameMap, type TrainCard } from "@railway-winds/game-engine";

const red: TrainCard = { id: "r", type: "colored", color: "red" };
const blue: TrainCard = { id: "b", type: "colored", color: "blue" };
const green: TrainCard = { id: "g", type: "colored", color: "green" };
const yellow: TrainCard = { id: "y", type: "colored", color: "yellow" };
const engine: TrainCard = { id: "l1", type: "locomotive" };
const otherEngine: TrainCard = { id: "l2", type: "locomotive" };

/** Start Ana's turn with the specified face-up row and the draw pile in the supplied order. */
function startGame(row: TrainCard[], pile: TrainCard[]) {
  const openingHands = createEuropeTrainCards().slice(0, 8);
  const map = new GameMap([1, 3].map(length => ({
    id: String(length), length, endpoints: [{ name: "East" }, { name: "West" }], type: "grey", color: "grey",
  })), { visibleTrainCardCount: row.length });
  const game = createGame(["ana", "pedro"], {
    map,
    trainCards: [...openingHands, ...row, ...pile],
    randomIndex: upper => upper - 1,
  });
  for (const player of game.playerIds) {
    game.keepObjectives(player, game.hand(player).objectives.map(card => card.id));
  }
  expect(game.visibleTrainCards).toEqual(row);
  return game;
}

test("a purchase refills the same slot immediately and its replacement is eligible for the second pick", () => {
  const game = startGame([red, blue, engine], [green, yellow]);
  const originalHand = game.hand("ana").trainCards;
  const originalRow = game.visibleTrainCards;
  // Ana takes the middle card. Green fills its slot while the earlier row snapshot stays intact.
  expect(game.purchaseTrainCard("ana", blue.id)).toBe(blue);
  expect(game.visibleTrainCards).toEqual([red, green, engine]);
  expect(originalRow).toEqual([red, blue, engine]);
  expect(game.trainDeck.drawCount).toBe(1);
  expect(game.currentPlayerId).toBe("ana");
  expect(game.trainCardPicksRemaining).toBe(1);
  // Blue is gone and Pedro must wait. Ana can use her second pick on the green replacement.
  expect(() => game.purchaseTrainCard("ana", blue.id)).toThrow();
  expect(() => game.purchaseTrainCard("pedro", green.id)).toThrow();
  expect(game.purchaseTrainCard("ana", green.id)).toBe(green);
  expect(game.visibleTrainCards).toEqual([red, yellow, engine]);
  expect(game.hand("ana").trainCards).toEqual([...originalHand, blue, green]);
  expect(game.currentPlayerId).toBe("pedro");
  expect(game.trainCardPicksRemaining).toBe(2);
});

test("a blind locomotive costs one pick and only a colored card can be purchased second", () => {
  const game = startGame([red, engine], [otherEngine, blue, green]);
  // Drawing a locomotive face down leaves one pick. Taking the visible locomotive would require both.
  expect(game.drawTrainCard("ana")).toBe(otherEngine);
  const hand = game.hand("ana");
  const deck = game.trainDeck;
  expect(() => game.purchaseTrainCard("ana", engine.id)).toThrow(/locomotive/);
  expect(() => game.buildRoute("ana", "1", [otherEngine.id])).toThrow();
  expect(() => game.drawTrainCard("pedro")).toThrow();
  expect(game.hand("ana")).toEqual(hand);
  expect(game.trainDeck).toEqual(deck);
  expect(game.visibleTrainCards).toEqual([red, engine]);
  expect(game.trainCardPicksRemaining).toBe(1);
  // The rejected moves leave Ana free to spend her remaining pick on red.
  expect(game.purchaseTrainCard("ana", red.id)).toBe(red);
  expect(game.visibleTrainCards).toEqual([blue, engine]);
  expect(game.currentPlayerId).toBe("pedro");
});

test("after a purchase, a newly revealed locomotive can only be taken by a later player", () => {
  const game = startGame([blue], [engine, otherEngine, green]);
  // Blue reveals a locomotive. Ana can still draw blind, even if that card is also a locomotive.
  game.purchaseTrainCard("ana", blue.id);
  expect(game.visibleTrainCards).toEqual([engine]);
  expect(() => game.purchaseTrainCard("ana", engine.id)).toThrow(/locomotive/);
  expect(game.drawTrainCard("ana")).toBe(otherEngine);
  expect(game.currentPlayerId).toBe("pedro");
  // Pedro has a full turn available, so taking the face-up locomotive spends both picks.
  const hand = game.hand("pedro").trainCards;
  expect(game.purchaseTrainCard("pedro", engine.id)).toBe(engine);
  expect(game.hand("pedro").trainCards).toEqual([...hand, engine]);
  expect(game.visibleTrainCards).toEqual([green]);
  expect(game.currentPlayerId).toBe("ana");
  expect(() => game.drawTrainCard("pedro")).toThrow();
});

test("two individual deck draws advance the turn and leave the visible row in place", () => {
  const game = startGame([engine], [red, blue]);
  // Ana draws red and blue in sequence. Pedro's turn starts after the second draw.
  expect(game.drawTrainCard("ana")).toBe(red);
  expect(game.currentPlayerId).toBe("ana");
  expect(game.drawTrainCard("ana")).toBe(blue);
  expect(game.currentPlayerId).toBe("pedro");
  expect(game.visibleTrainCards).toEqual([engine]);
});

test("an empty deck still allows two visible colors and the row refills when cards are paid", () => {
  const game = startGame([red, engine, blue], []);
  // With nothing face down, Ana can still take both face-up colors and leave the locomotive.
  expect(() => game.drawTrainCard("ana")).toThrow(/empty/);
  game.purchaseTrainCard("ana", red.id);
  expect(game.currentPlayerId).toBe("ana");
  expect(game.visibleTrainCards).toEqual([engine, blue]);
  expect(() => game.purchaseTrainCard("ana", engine.id)).toThrow(/locomotive/);
  game.purchaseTrainCard("ana", blue.id);
  expect(game.visibleTrainCards).toEqual([engine]);
  // Pedro's payment fills the two empty slots and leaves the third paid card on top of the deck.
  const paid = game.hand("pedro").trainCards.slice(0, 3);
  game.buildRoute("pedro", "3", paid.map(card => card.id));
  expect(game.visibleTrainCards).toEqual([engine, paid[0], paid[1]]);
  expect(game.trainDeck.drawCount).toBe(1);
  expect(game.drawTrainCard("ana")).toBe(paid[2]);
});

test("a purchase refills from discards when the draw pile is empty", () => {
  const game = startGame([red, blue], []);
  // Ana claims a one-space track with the row full. When Pedro opens a slot, her payment fills it.
  const [paid] = game.hand("ana").trainCards;
  game.buildRoute("ana", "1", [paid.id]);
  expect(game.trainDeck.discardCount).toBe(1);
  game.purchaseTrainCard("pedro", red.id);
  expect(game.visibleTrainCards).toEqual([paid, blue]);
  expect(game.trainDeck.discardCount).toBe(0);
  expect(game.purchaseTrainCard("pedro", paid.id)).toBe(paid);
});

test("when only visible locomotives remain after a blind draw, the turn passes", () => {
  const game = startGame([engine], [red]);
  // Red exhausts the pile. Ana has no legal second pick, so Pedro can take the face-up locomotive.
  expect(game.drawTrainCard("ana")).toBe(red);
  expect(game.currentPlayerId).toBe("pedro");
  expect(game.purchaseTrainCard("pedro", engine.id)).toBe(engine);
  expect(game.currentPlayerId).toBe("ana");
});
