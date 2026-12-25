import { expect, test } from "bun:test";
import { createGame, GameMap, type Game, type Objective, type Route, type TrainCard } from "@railway-winds/game-engine";
import { europeMap } from "@railway-winds/game-engine/maps";

const stops = [{ name: "First" }, { name: "Last" }] as const;
const track: Route = { id: "track", endpoints: stops, length: 1, type: "regular", color: "red" };

/** Make distinguishable physical cards in a specified order for public draws. */
function trains(...faces: ("red" | "blue" | "locomotive")[]): TrainCard[] {
  return faces.map((face, i) => face === "locomotive"
    ? { type: "locomotive", id: String(i) } : { type: "colored", color: face, id: String(i) });
}

/** Create a ticket pool with distinguishable values. */
function tickets(...values: number[]): Objective[] {
  return values.map(points => ({ points, endpoints: stops }));
}

/** Finish the opening in the agreed seat order. */
function start(game: Game): void {
  for (const player of game.playerIds) game.keepObjectives(player, game.hand(player).objectives.map(card => card.id));
}

/** Hash a known top-first sequence of physical IDs independently of the deck. */
function digest(...order: number[]): string {
  return new Bun.CryptoHasher("sha256").update(JSON.stringify(order.map(String))).digest("hex");
}

test("the table must have a seat and the lobby order governs exchanges and turns", () => {
  expect(() => createGame([])).toThrow(/at least one player/);
  const order = ["Cy", "Ana"];
  const game = createGame(order, { randomIndex: n => n - 1 });
  order.reverse();
  // Ana cannot take Cy's replacement, even if she submits her selection first.
  const original = game.hand("Ana");
  const deck = game.objectiveDeck;
  expect(game.openingPlayerId).toBe("Cy");
  expect(() => game.replaceObjectives("Ana", [original.objectives[0].id])).toThrow(/seating order/);
  expect(() => game.keepObjectives("Ana", original.objectives.map(card => card.id))).toThrow(/seating order/);
  expect(game.hand("Ana")).toEqual(original);
  expect(game.objectiveDeck).toEqual(deck);
  for (const id of game.playerIds) {
    expect(game.openingPlayerId).toBe(id);
    game.replaceObjectives(id, [game.hand(id).objectives[0].id]);
    game.keepObjectives(id, game.hand(id).objectives.map(card => card.id));
  }
  expect(game.openingPlayerId).toBeUndefined();
  expect(game.currentPlayerId).toBe("Cy");
  game.drawTrainCard("Cy");
  game.drawTrainCard("Cy");
  expect(game.currentPlayerId).toBe("Ana");
});

test("each map defines its long tickets; surplus long tickets can be exchanged for and drawn later", () => {
  const map = new GameMap([], { longObjectivePoints: [9, 17] });
  const objectives = tickets(9, 17, 9, 17, 1, 2, 3, 4, 5, 6, 7, 8, 10);
  const game = createGame(["a", "b"], { map, objectives, randomIndex: n => n - 1 });
  // Select one long and three regulars per seat from the shuffled pool without disturbing the leftover order.
  expect(game.hand("a").objectives.map(card => card.points)).toEqual([9, 1, 3, 5]);
  expect(game.hand("b").objectives.map(card => card.points)).toEqual([17, 2, 4, 6]);
  game.replaceObjectives("a", [game.hand("a").objectives[1].id]);
  expect(game.hand("a").objectives.map(card => card.points)).toEqual([9, 3, 5, 9]);
  start(game);
  expect(game.drawObjectives("a").map(card => card.points)).toEqual([17, 7, 8]);
  expect(europeMap.longObjectivePoints).toEqual([20, 21]);
  for (const pool of [tickets(9, 1, 2, 3, 4, 5, 6, 7), tickets(9, 9, 9, 9, 9, 1, 2, 3)]) {
    expect(() => createGame(["a", "b"], { map, objectives: pool })).toThrow(/one long and three regular/);
  }
});

test("all five Europe players can replace four tickets, and a sixth seat is rejected before dealing", () => {
  const seats = ["A", "B", "C", "D", "E"];
  const game = createGame(seats, { randomIndex: n => n - 1 });
  // Every seat exchanges its entire opening hand. Even the last seat receives four fresh tickets.
  const dealt = new Set(seats.flatMap(id => game.hand(id).objectives.map(ticket => ticket.id)));
  for (const id of seats) {
    game.replaceObjectives(id, game.hand(id).objectives.map(ticket => ticket.id));
    const fresh = game.hand(id).objectives.map(ticket => ticket.id);
    expect(fresh).toHaveLength(4);
    for (const ticket of fresh) {
      expect(dealt.has(ticket)).toBe(false);
      dealt.add(ticket);
    }
    game.keepObjectives(id, fresh.slice(0, 2));
  }
  expect(game.currentPlayerId).toBe("A");
  const six = [...seats, "F"];
  expect(() => createGame(six, { randomIndex: () => { throw new Error("Shuffle started."); } })).toThrow(/at most 5 players/);
  expect(createGame(six, { map: new GameMap([]) }).playerIds).toEqual(six);
});

test("a third face-up locomotive brings in discards when needed and records every resulting order", () => {
  const map = new GameMap([track], { visibleTrainCardCount: 5 });
  const supply = trains("red", "red", "red", "red", "locomotive", "locomotive", "red", "blue", "blue", "locomotive");
  let swapsUntilFailure: number | undefined;
  const game = createGame(["a"], {
    map, trainCards: supply, randomIndex: n => swapsUntilFailure !== undefined && --swapsUntilFailure === 0 ? -1 : n - 1,
  });
  start(game);
  game.buildRoute("a", track.id, ["0"]);
  const before = game.trainDeck;
  const hand = game.hand("a");
  const row = game.visibleTrainCards;
  // Buying 6 would reveal the third locomotive. A failed reset must roll back the purchase and its refill.
  swapsUntilFailure = 10; // Fail during the retry, after a reset, a recycle, and another rejected shuffle.
  expect(() => game.purchaseTrainCard("a", "6")).toThrow(/shuffle/);
  expect(game.trainDeck).toEqual(before);
  expect(game.visibleTrainCards).toEqual(row);
  expect(game.hand("a")).toEqual(hand);
  expect(game.shuffleHistory).toHaveLength(2);
  swapsUntilFailure = undefined;
  game.purchaseTrainCard("a", "6");
  // Card 0 was paid for the route. Only recycling it makes a full legal replacement row possible.
  expect(game.visibleTrainCards.map(card => card.id)).toEqual(["0", "7", "8", "4", "5"]);
  expect(game.trainDeck.discardCount).toBe(0);
  const hashes = [
    digest(0, 1, 2, 3, 4, 5, 6, 7, 8, 9), digest(4, 5, 9, 7, 8), digest(4, 5, 9, 7, 8, 0),
    digest(0, 4, 5, 9, 7, 8), digest(0, 7, 8, 4, 5, 9),
  ];
  expect(game.trainDeck.shuffleHashes).toEqual(hashes);
  expect(game.shuffleHistory.map(event => event.deck)).toEqual(["train", "objective", "train", "train", "train", "train"]);
  expect(game.shuffleHistory.filter(event => event.deck === "train").map(event => event.hash)).toEqual(hashes);
  expect(game.trainCardPicksRemaining).toBe(1);
  expect(game.drawTrainCard("a").id).toBe("9");
  expect(game.trainDeck.lastShuffleHash).toBe(hashes.at(-1)!);
});

test.each([1, 3])("a short market recycles a payment of %i colored cards and shows the largest legal row", cost => {
  const route: Route = { ...track, length: cost };
  const map = new GameMap([route], { visibleTrainCardCount: 5 });
  const supply = trains("red", "red", "red", "red", "locomotive", "locomotive", "locomotive", "locomotive", "locomotive");
  const game = createGame(["a"], { map, trainCards: supply, randomIndex: n => n - 1 });
  start(game);
  // All the colored cards are in hand. Repeated identical shuffles still produce separate history entries.
  expect(game.visibleTrainCards).toHaveLength(2);
  expect(game.trainDeck.drawCount).toBe(3);
  expect(game.trainDeck.shuffleHashes.slice(-2)).toEqual([digest(4, 5, 6, 7, 8), digest(4, 5, 6, 7, 8)]);
  game.buildRoute("a", route.id, ["0", "1", "2"].slice(0, cost));
  expect(game.visibleTrainCards).toHaveLength(2 + cost);
  expect(game.visibleTrainCards.filter(card => card.type === "colored")).toHaveLength(cost);
  expect(game.drawTrainCard("a").type).toBe("locomotive");
});

test("a forced pass requires all draws and all affordable construction to be unavailable", () => {
  const map = new GameMap([track], { endgame: { startingTrains: 1, finalRoundThreshold: 0 } });
  const game = createGame(["a", "b"], {
    map, objectives: tickets(1, 2, 3, 4, 5, 6, 7, 8), randomIndex: n => n - 1,
    trainCards: trains("blue", "red", "blue", "red", "blue", "red", "blue", "red"),
  });
  expect(() => game.passTurn("a")).toThrow();
  start(game);
  // Both supplies are empty. Only B can pay for the red track, so A must yield the first turn.
  expect(game.canPass("a")).toBe(true);
  expect(() => game.passTurn("b")).toThrow();
  game.passTurn("a");
  expect(game.canPass("b")).toBe(false);
  expect(() => game.passTurn("b")).toThrow();
  game.buildRoute("b", track.id, ["1"]);
  // A can draw the paid card. With nothing left to do afterward, B's forced pass consumes the last turn.
  expect(() => game.passTurn("a")).toThrow();
  game.drawTrainCard("a");
  expect(game.finalTurnsRemaining).toBe(1);
  game.passTurn("b");
  expect(game.phase).toBe("finished");
  expect(game.result).toEqual({ status: "winner", playerIds: ["b"] });
});

test("station affordability, unclaimed parallel tracks, and a fully blocked table affect passing", () => {
  const route: Route = { ...track, type: "ferry", color: "grey", requiredLocomotives: 1 };
  const regular: Route = { ...track, id: "parallel", color: "blue" };
  const cards = trains("blue", "red", "blue", "red", "blue", "red", "blue", "red");
  const options = { trainCards: cards, objectives: tickets(1, 2, 3, 4, 5, 6, 7, 8), randomIndex: (n: number) => n - 1 };
  // Neither player has a locomotive. A payable station or free blue parallel nevertheless prevents A from passing.
  for (const map of [new GameMap([route, regular]), new GameMap([route], {
    stationRules: { costs: [2], allowLocomotives: false, requireSameColor: true },
  })]) {
    const game = createGame(["a", "b"], { map, ...options });
    start(game);
    expect(() => game.passTurn("a")).toThrow();
  }
  const blocked = createGame(["a", "b"], { map: new GameMap([route]), ...options });
  start(blocked);
  blocked.passTurn("a");
  expect(blocked.phase).toBe("turns");
  blocked.passTurn("b");
  expect(blocked.phase).toBe("finished");
});

test("a single available draw or an unfinished choice prevents a pass", () => {
  const base = { objectives: tickets(1, 2, 3, 4), randomIndex: (n: number) => n - 1 };
  // With no tracks or stations on the board, each supply on its own is still a legal action.
  const hand = trains("blue", "blue", "blue", "blue");
  const withCard = [...hand, { id: "last", type: "locomotive" } as const];
  const games = [
    createGame(["a"], { ...base, map: new GameMap([]), trainCards: withCard }),
    createGame(["a"], { ...base, map: new GameMap([], { visibleTrainCardCount: 1 }), trainCards: withCard }),
    createGame(["a"], { ...base, map: new GameMap([]), trainCards: hand, objectives: tickets(1, 2, 3, 4, 5) }),
  ];
  for (const game of games) {
    start(game);
    expect(() => game.passTurn("a")).toThrow();
  }
  // Once the last objective has been offered, every pile is empty. The player must still resolve the offer.
  const choosing = games[2];
  const offer = choosing.drawObjectives("a");
  expect(choosing.objectiveDeck.drawCount).toBe(0);
  expect(() => choosing.passTurn("a")).toThrow();
  choosing.keepObjectives("a", [offer[0].id]);
  expect(choosing.canPass("a")).toBe(true);
});
