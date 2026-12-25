import { expect, test } from "bun:test";
import {
  createEuropeTrainCards, createGame, GameMap, type Card, type Game, type Objective,
} from "@railway-winds/game-engine";

test("a game keeps its starting players when the lobby list changes", () => {
  const lobby = ["ana", "pedro"];
  const game = createGame(lobby);

  // Sam joins the lobby after the deal. Only the two original seats belong to this game.
  lobby.push("sam");

  expect(game.playerIds).toEqual(["ana", "pedro"]);
});

const players = ["ana", "pedro"];
/** Return the IDs a player would send to select these cards. */
const ids = (cards: readonly Card[]) => cards.map(card => card.id);

/** Create a two-player game with a fixed deal, numbered tickets, and no visible train row. */
function setup(trainCount = 12, objectiveCount = 16) {
  const objectives: Objective[] = Array.from({ length: objectiveCount }, (_, i) => ({
    endpoints: [{ name: "Junction" }, { name: `Stop ${i + 1}` }],
    points: i + 1,
  }));
  const trains = createEuropeTrainCards().slice(-trainCount);
  const map = new GameMap([1, 3].map(length => ({
    id: String(length), length, endpoints: [{ name: "Junction" }, { name: "End" }], type: "grey", color: "grey",
  })));
  return createGame(players, { map, trainCards: trains, objectives, randomIndex: upper => upper - 1 });
}

/** Confirm all tickets in a player's opening hand to make that seat ready. */
function keepAll(game: Game, playerId: string) {
  game.keepObjectives(playerId, ids(game.hand(playerId).objectives));
}

test("the opening deals four train cards and four objectives per player before turns begin", () => {
  const game = createGame(players);
  const dealt = players.map(id => game.hand(id));
  // Two seats take eight distinct cards from each deck. Five more train cards go face up.
  for (const hand of dealt) {
    expect(hand.trainCards).toHaveLength(4);
    expect(hand.objectives).toHaveLength(4);
  }
  expect(new Set(dealt.flatMap(hand => ids(hand.trainCards))).size).toBe(8);
  expect(new Set(dealt.flatMap(hand => ids(hand.objectives))).size).toBe(8);
  expect(game.visibleTrainCards).toHaveLength(5);
  expect(new Set([...dealt.flatMap(hand => ids(hand.trainCards)), ...ids(game.visibleTrainCards)]).size).toBe(13);
  expect(game.trainDeck.drawCount).toBe(97);
  expect(game.trainCardPicksRemaining).toBe(0);
  expect(game.currentPlayerId).toBeUndefined();
  expect(game.phase).toBe("opening");
  // The predetermined first seat confirms first, and gets the first turn once both seats are ready.
  expect(() => keepAll(game, "pedro")).toThrow(/seating order/);
  keepAll(game, "ana");
  expect(() => game.purchaseTrainCard("ana", game.visibleTrainCards[0].id)).toThrow();
  expect(() => game.drawTrainCard("ana")).toThrow();
  expect(() => game.passTurn("pedro")).toThrow();
  keepAll(game, "pedro");
  expect(game.phase).toBe("turns");
  expect(game.currentPlayerId).toBe("ana");
});

test("objective IDs identify physical copies and their shuffle hash follows their order", () => {
  const objective: Objective = { endpoints: [{ name: "East" }, { name: "West" }], points: 3 };
  const other: Objective = { endpoints: [{ name: "East" }, { name: "North" }], points: 5 };
  /** Deal the supplied ticket definitions in order to a single player. */
  const deal = (objectives: Objective[]) =>
    createGame(["ana"], { map: new GameMap([]), objectives, randomIndex: upper => upper - 1 });
  // Swap two pairs of identical tickets. Each copy keeps its ID, but the recorded order changes.
  const first = deal([objective, objective, other, other]);
  const second = deal([other, other, objective, objective]);
  const firstOrder = ids(first.hand("ana").objectives);
  expect(new Set(firstOrder).size).toBe(4);
  expect(ids(second.hand("ana").objectives)).toEqual([...firstOrder.slice(2), ...firstOrder.slice(0, 2)]);
  expect(first.objectiveDeck.lastShuffleHash).not.toBe(second.objectiveDeck.lastShuffleHash);
});

test("exchange a subset once, then keep any of the original and replacement objectives", () => {
  const game = setup();
  const original = ids(game.hand("ana").objectives);
  const other = ids(game.hand("pedro").objectives);
  // Ana trades her last two tickets, then keeps one original and one replacement.
  game.replaceObjectives("ana", original.slice(2));
  const after = ids(game.hand("ana").objectives);
  expect(after).toHaveLength(4);
  expect(after.slice(0, 2)).toEqual(original.slice(0, 2));
  expect(after.slice(2).every(id => !original.includes(id) && !other.includes(id))).toBe(true);
  expect(game.hand("ana").opening).toBe("exchanged");
  expect(() => game.replaceObjectives("ana", [after[0]])).toThrow();
  game.keepObjectives("ana", [after[1], after[2]]);
  expect(ids(game.hand("ana").objectives)).toEqual([after[1], after[2]]);
  expect(game.objectiveDeck.discardCount).toBe(4);
  expect(() => game.keepObjectives("ana", [])).toThrow();
  expect(() => game.replaceObjectives("ana", [])).toThrow();
});

test("the opening minimum is two objectives, including after a full exchange", () => {
  const game = setup();
  // Ana chooses from her first deal and Pedro exchanges all four. Each must still finish with at least two.
  for (const player of players) {
    if (player === "pedro") game.replaceObjectives(player, ids(game.hand(player).objectives));
    const offered = ids(game.hand(player).objectives);
    const deck = game.objectiveDeck;
    expect(() => game.keepObjectives(player, [])).toThrow(/two opening/);
    expect(() => game.keepObjectives(player, offered.slice(0, 1))).toThrow(/two opening/);
    expect(ids(game.hand(player).objectives)).toEqual(offered);
    expect(game.objectiveDeck).toEqual(deck);
    game.keepObjectives(player, offered.slice(0, 2));
    expect(ids(game.hand(player).objectives)).toEqual(offered.slice(0, 2));
  }
  expect(game.currentPlayerId).toBe("ana");
});

test("exchanged and finally discarded objectives stay unavailable to the next player", () => {
  const game = setup(12, 13);
  const original = ids(game.hand("ana").objectives);
  // Ana trades four tickets and discards two replacements, leaving just one fresh ticket.
  game.replaceObjectives("ana", original);
  const replacements = ids(game.hand("ana").objectives);
  game.keepObjectives("ana", replacements.slice(0, 2));
  expect(ids(game.hand("ana").objectives)).toEqual(replacements.slice(0, 2));
  expect(game.objectiveDeck.drawCount).toBe(1);
  expect(game.objectiveDeck.discardCount).toBe(6);

  const before = game.hand("pedro");
  // Pedro's request for four fails. He can still exchange one for the last unused ticket.
  expect(() => game.replaceObjectives("pedro", ids(before.objectives))).toThrow();
  expect(game.hand("pedro")).toEqual(before);
  game.replaceObjectives("pedro", [before.objectives[0].id]);
  const unavailable = new Set([...original, ...replacements]);
  expect(game.hand("pedro").objectives.every(card => !unavailable.has(card.id))).toBe(true);
  expect(game.objectiveDeck.drawCount).toBe(0);
  keepAll(game, "pedro");
  expect(game.currentPlayerId).toBe("ana");
});

test("invalid opening choices leave the player's exchange and confirmation available", () => {
  const game = setup();
  const own = game.hand("ana").objectives[0].id;
  const other = game.hand("pedro").objectives[0].id;
  // Ana tries a duplicate ID and Pedro's ticket. She can still choose to exchange zero and confirm her hand.
  expect(() => game.replaceObjectives("ana", [own, own])).toThrow();
  expect(() => game.keepObjectives("ana", [other])).toThrow();
  game.replaceObjectives("ana", []);
  expect(game.objectiveDeck.drawCount).toBe(8);
  keepAll(game, "ana");
  keepAll(game, "pedro");
  expect(() => game.replaceObjectives("pedro", [other])).toThrow();
});

test("an objective turn offers three fresh cards and adds only the selected cards to the hand", () => {
  const game = setup(12, 13);
  for (const id of players) keepAll(game, id);
  const original = game.hand("ana").objectives;
  // Ana previews tickets 9, 10, and 11. Her previously kept objectives stay in hand.
  const offer = game.drawObjectives("ana");
  expect(offer.map(card => card.points)).toEqual([9, 10, 11]);
  expect(game.hand("ana").objectives).toEqual(original);
  expect(game.hand("ana").offeredObjectives).toEqual(offer);
  expect(game.hand("pedro").offeredObjectives).toEqual([]);
  expect(game.currentPlayerId).toBe("ana");
  expect(game.trainCardPicksRemaining).toBe(0);

  // Pedro cannot choose for Ana, and Ana must settle this offer before starting another action.
  expect(() => game.keepObjectives("pedro", [offer[0].id])).toThrow();
  expect(() => game.keepObjectives("ana", [])).toThrow(/at least one/);
  expect(() => game.keepObjectives("ana", [original[0].id])).toThrow();
  expect(() => game.keepObjectives("ana", [offer[0].id, offer[0].id])).toThrow();
  expect(() => game.drawObjectives("ana")).toThrow();
  expect(() => game.drawTrainCard("ana")).toThrow();
  expect(() => game.passTurn("ana")).toThrow();
  expect(game.hand("ana").offeredObjectives).toEqual(offer);
  expect(game.objectiveDeck.drawCount).toBe(2);
  expect(game.objectiveDeck.discardCount).toBe(0);

  game.keepObjectives("ana", [offer[0].id, offer[2].id]);
  expect(game.hand("ana").objectives).toEqual([...original, offer[0], offer[2]]);
  expect(game.hand("ana").offeredObjectives).toEqual([]);
  expect(game.objectiveDeck.discardCount).toBe(1);
  expect(game.currentPlayerId).toBe("pedro");
  expect(() => game.keepObjectives("ana", [offer[1].id])).toThrow();

  // Only two fresh tickets remain for Pedro. Once he chooses, Ana's empty-deck attempt preserves her turn.
  const remaining = game.drawObjectives("pedro");
  expect(remaining.map(card => card.points)).toEqual([12, 13]);
  game.keepObjectives("pedro", [remaining[0].id]);
  expect(() => game.drawObjectives("ana")).toThrow(/empty/);
  expect(game.currentPlayerId).toBe("ana");
  expect(game.trainCardPicksRemaining).toBe(2);
});

test("drawing objectives requires the active player's entire turn", () => {
  const game = setup();
  // Try the draw during setup, on another seat's turn, and after Ana has spent her first train pick.
  expect(() => game.drawObjectives("ana")).toThrow();
  for (const id of players) keepAll(game, id);
  const deck = game.objectiveDeck;
  expect(() => game.drawObjectives("pedro")).toThrow();
  game.drawTrainCard("ana");
  expect(() => game.drawObjectives("ana")).toThrow();
  expect(game.objectiveDeck).toEqual(deck);
  expect(game.trainCardPicksRemaining).toBe(1);
});

test("a route payment passes the turn and the last card in the pile is drawn first", () => {
  const game = setup(9);
  for (const id of players) keepAll(game, id);
  const beforePay = game.hand("ana").trainCards;
  const paid = beforePay.slice(0, 3);
  // Ana claims three spaces while one card remains in the pile. Pedro gets that original card on his first pick.
  game.buildRoute("ana", "3", ids(paid));
  expect(game.hand("ana").trainCards).toEqual(beforePay.slice(3));
  expect(game.trainDeck.discardCount).toBe(3);
  expect(game.trainDeck.drawCount).toBe(1);
  expect(game.currentPlayerId).toBe("pedro");

  const beforeDraw = game.hand("pedro").trainCards;
  const top = createEuropeTrainCards().at(-1)!;
  expect(game.drawTrainCard("pedro")).toEqual(top);
  expect(game.trainDeck.discardCount).toBe(3);
  expect(game.trainCardPicksRemaining).toBe(1);
  // His second pick triggers recycling. The remaining two paid cards are available on Ana's turn.
  expect(game.drawTrainCard("pedro")).toBe(paid[0]);
  expect(game.hand("pedro").trainCards).toEqual([...beforeDraw, top, paid[0]]);
  expect(game.trainDeck.discardCount).toBe(0);
  expect(game.trainDeck.drawCount).toBe(2);
  expect(game.currentPlayerId).toBe("ana");
  expect(game.drawTrainCard("ana")).toBe(paid[1]);
  expect(game.drawTrainCard("ana")).toBe(paid[2]);
  expect(game.currentPlayerId).toBe("pedro");
});

test("failed payments and draws leave the hand, piles and active player intact", () => {
  const game = setup(8);
  for (const id of players) keepAll(game, id);
  const hand = game.hand("ana");
  const deck = game.trainDeck;
  const own = hand.trainCards[0].id;
  const other = game.hand("pedro").trainCards[0].id;
  // The opening deal emptied the pile. Try the wrong seat, invalid card IDs, and an empty draw.
  expect(() => game.drawTrainCard("pedro")).toThrow(/turn/);
  expect(() => game.buildRoute("pedro", "1", [other])).toThrow();
  expect(() => game.buildRoute("ana", "1", [own, other])).toThrow();
  expect(() => game.buildRoute("ana", "1", [own, own])).toThrow();
  expect(() => game.buildRoute("ana", "1", [])).toThrow();
  expect(() => game.drawTrainCard("ana")).toThrow(/empty/);
  expect(game.hand("ana")).toEqual(hand);
  expect(game.trainDeck).toEqual(deck);
  expect(game.currentPlayerId).toBe("ana");
  // Ana can still pay her own card, which then becomes Pedro's only available draw.
  game.buildRoute("ana", "1", [own]);
  expect(game.drawTrainCard("pedro").id).toBe(own);
  expect(game.currentPlayerId).toBe("ana");
});

test("setup rejects ambiguous player IDs and supplies too small for the opening deal", () => {
  // Two players need distinct IDs and eight cards in each supply to receive four apiece.
  expect(() => createGame(["ana", "ana"])).toThrow();
  expect(() => setup(7)).toThrow();
  expect(() => setup(8, 7)).toThrow();
});
