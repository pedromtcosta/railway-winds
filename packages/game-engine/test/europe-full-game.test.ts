import { expect, test } from "bun:test";
import {
  createEuropeTrainCards, createGame, type Game, type Route, type TrainCard, type TrainCardColor,
} from "@railway-winds/game-engine";
import { europeMap } from "@railway-winds/game-engine/maps";
import { checkFinalScores, checkSupplies, ids, playToCompletion, seededShuffle } from "./europe-playthrough";

const seats = ["Ana", "Ben", "Cy", "Dee", "Eli"];

/** Find a specific physical track in the shipped Europe configuration. */
function track(id: string): Route {
  const route = europeMap.routes.find(route => route.id === id);
  if (!route) throw new Error(`Missing Europe track ${id}`);
  return route;
}

/** Select an exact number of physical cards of one face from the current hand. */
function fromHand(game: Game, player: string, face: TrainCardColor | "locomotive", count: number): TrainCard[] {
  const cards = game.hand(player).trainCards.filter(card => card.type === "colored" ? card.color === face : face === "locomotive");
  expect(cards.length).toBeGreaterThanOrEqual(count);
  return cards.slice(0, count);
}

/** Buy one named track with a chosen suit and exactly the specified number of locomotives. */
function claim(game: Game, player: string, id: string, suit: TrainCardColor, locomotives = 0) {
  const route = track(id);
  const base = [...fromHand(game, player, suit, route.length - locomotives), ...fromHand(game, player, "locomotive", locomotives)];
  return game.buildRoute(player, id, ids(base));
}

/** Move specified physical cards to the front, keeping the full standard deck for scripted decisions. */
function arrangedGame(players: readonly string[], prefix: readonly string[]): Game {
  const deck = createEuropeTrainCards();
  const front = prefix.map(id => {
    const index = deck.findIndex(card => card.id === id);
    if (index < 0) throw new Error(`Missing or repeated card in the fixture: ${id}`);
    return deck.splice(index, 1)[0];
  });
  return createGame(players, { trainCards: [...front, ...deck], randomIndex: upper => upper - 1 });
}

/** Alternate blind draws until exactly one hidden card remains in a two-player game. */
function stockpiledGame(game = createGame(["Ana", "Ben"], { randomIndex: upper => upper - 1 })): Game {
  for (const player of game.playerIds) game.keepObjectives(player, ids(game.hand(player).objectives.slice(0, 2)));
  for (let turn = 0; turn < 48; turn++) {
    const player = turn % 2 === 0 ? "Ana" : "Ben";
    game.drawTrainCard(player);
    game.drawTrainCard(player);
  }
  game.keepObjectives("Ana", [game.drawObjectives("Ana")[0].id]);
  expect(game.currentPlayerId).toBe("Ben");
  expect(game.trainDeck).toMatchObject({ drawCount: 1, discardCount: 0 });
  checkSupplies(game);
  return game;
}

/** Use the standard deal and give each seat a different opening exchange and keep decision. */
function openSeededGame(count: number, seed: number): Game {
  const game = createGame(seats.slice(0, count), { randomIndex: seededShuffle(seed) });
  expect(game.map).toBe(europeMap);
  expect(game.phase).toBe("opening");
  expect(game.visibleTrainCards).toHaveLength(5);
  expect(game.trainDeck.drawCount).toBe(110 - 4 * count - 5);
  expect(game.objectiveDeck.drawCount).toBe(46 - 4 * count);
  for (const [i, player] of game.playerIds.entries()) {
    const opening = game.hand(player);
    expect(opening.trainCards).toHaveLength(4);
    expect(opening.objectives).toHaveLength(4);
    expect(opening.objectives.filter(ticket => [20, 21].includes(ticket.points))).toHaveLength(1);
    expect(game.trainsRemaining(player)).toBe(45);
    if (i > 0) game.replaceObjectives(player, ids(opening.objectives.slice(0, i)));
    game.keepObjectives(player, ids(game.hand(player).objectives.slice(0, 2 + i % 3)));
  }
  return game;
}

test.each([2, 3, 4, 5].flatMap(count => [7, 127, 2027].map(seed => ({ count, seed }))))(
  "$count players play Europe from the opening deal to the score sheet, shuffle $seed", ({ count, seed }) => {
    // Vary the shuffle and the seating, play each move, then reconcile the final scores with the board.
    playToCompletion(openSeededGame(count, seed));
  },
);

/** Reach the final round with Ben's station on a gap between his northern and southern tracks. */
function londonFinalRound(piecesLeft: 0 | 1 | 2 = 1): Game {
  const game = stockpiledGame();
  const firstHash = game.trainDeck.lastShuffleHash;
  // Ben places a station in London. Ana takes the orange parallel track and keeps two locomotives for her last turn.
  const [stationCard] = fromHand(game, "Ben", "orange", 1);
  game.buildStation("Ben", "London", [stationCard.id]);
  const orange = claim(game, "Ana", "edinburgh--london#2", "orange");
  expect(orange.status).toBe("built");

  // The tunnel needs three cards but the old pile has only one. Its last locomotive comes before the first two discards.
  const tunnel = claim(game, "Ben", "marseille--rome", "yellow");
  expect(tunnel.status).toBe("payment-required");
  expect(ids(tunnel.revealed)).toEqual(["locomotive-14", stationCard.id, orange.baseCards[0].id]);
  expect(game.trainDeck.lastShuffleHash).not.toBe(firstHash);
  expect(tunnel.extraCost).toBe(1);
  const extra = fromHand(game, "Ben", "yellow", 5)[4];
  expect(game.resolveUnderground("Ben", [extra.id]).status).toBe("built");

  // Ben's northern track is separate from a southern trail containing a cycle. Ana builds sidetracks and draws new objectives between Ben's claims.
  const itinerary: readonly [string, TrainCardColor, number?][] = [
    ["edinburgh--london", "black"], ["dieppe--paris", "pink"], ["marseille--paris", "green"],
    ["brindisi--rome", "white"], ["athens--brindisi", "red", 1], ["athens--smyrna", "orange", 1],
    ["palermo--smyrna", "white", 2], ["palermo--rome", "orange", 1], ["brussels--dieppe", "green"],
    ["brussels--frankfurt", "blue"], ["berlin--frankfurt#2", "red"], ["berlin--warsaw", "pink"],
  ];
  // From three pieces left, the last claim can use one, two, or all three to start the final round.
  const finish: [string, TrainCardColor, number?] = piecesLeft === 2 ? ["amsterdam--brussels", "black", 1]
    : piecesLeft === 1 ? ["danzig--warsaw", "blue"] : ["copenhagen--esen", "blue", 1];
  const sidetracks: [string, TrainCardColor][] = [
    ["brussels--paris", "yellow"], ["cadiz--lisbon", "blue"], ["berlin--esen", "blue"], ["kiev--smolensk", "red"],
  ];
  for (const [turn, [id, suit, wild]] of [...itinerary, finish].entries()) {
    if (turn < sidetracks.length) claim(game, "Ana", ...sidetracks[turn]);
    else game.keepObjectives("Ana", [game.drawObjectives("Ana")[0].id]);
    expect(game.phase).toBe("turns");
    expect(claim(game, "Ben", id, suit, wild).status).toBe("built");
  }
  expect(game.trainsRemaining("Ben")).toBe(piecesLeft);
  expect([game.currentPlayerId, game.finalTurnsRemaining]).toEqual(["Ana", 2]);

  return game;
}

test.each(["borrow", "decline"])("Ben can %s a ferry built on Ana's final turn to decide his long ticket", decision => {
  const borrow = decision === "borrow";
  const game = londonFinalRound();
  // Ana's final crossing is the missing link. Ben takes both train picks and then decides whether to use her ferry.
  const ferry = claim(game, "Ana", "dieppe--london", "blue", 2);
  expect(ferry.status).toBe("built");
  expect(() => game.chooseStationRoutes("Ben", [])).toThrow();
  game.drawTrainCard("Ben");
  expect(game.finalTurnsRemaining).toBe(1);
  game.drawTrainCard("Ben");
  expect(game.pendingStationPlayers).toEqual(["Ben"]);
  expect(game.scores).toBeUndefined();
  const loan = { cityName: "London", routeId: ferry.route.id };
  expect(game.stationRouteOptions("Ben")).toContainEqual(loan);
  const choices = borrow ? [loan] : [];
  game.chooseStationRoutes("Ben", choices);
  checkFinalScores(game, new Map([["Ben", choices]]));

  // Borrowing flips a 21-point ticket, a 42-point swing. Ben owns the same 40-space trail either way.
  const [ana, ben] = game.scores!;
  expect(ben.objectives[0].objective.endpoints.map(city => city.name)).toEqual(["Edinburgh", "Athens"]);
  expect(ben.objectives.map(ticket => ticket.points)).toEqual([borrow ? 21 : -21, -5]);
  expect(ben).toMatchObject({ routePoints: 72, longestRouteLength: 40, longestRoutePoints: 20,
    unusedStationPoints: 8, total: borrow ? 116 : 74 });
  expect(ana).toMatchObject({ routePoints: 19, longestRouteLength: 6, unusedStationPoints: 12, total: -97 });
});

test("five players trade opening tickets, exhaust all fresh objectives, and still finish the game", () => {
  const game = createGame(seats, { randomIndex: seededShuffle(73) });
  const seen = new Set(game.playerIds.flatMap(player => ids(game.hand(player).objectives)));
  const rejected = new Set<string>();
  // Four seats exchange all four tickets. Eli exchanges three, leaving seven fresh tickets in the pile.
  for (const [index, player] of seats.entries()) {
    const opening = ids(game.hand(player).objectives);
    const traded = opening.slice(0, index === 4 ? 3 : 4);
    game.replaceObjectives(player, traded);
    for (const id of traded) rejected.add(id);
    const after = ids(game.hand(player).objectives);
    for (const id of after.filter(id => !opening.includes(id))) {
      expect(seen.has(id)).toBe(false);
      seen.add(id);
    }
    for (const id of after.slice(2)) rejected.add(id);
    game.keepObjectives(player, after.slice(0, 2));
  }
  expect(game.objectiveDeck.drawCount).toBe(7);
  // The last three offers have sizes 3, 3, and 1. Even an empty-pile retry cannot bring back a discarded ticket.
  for (const [i, size] of [3, 3, 1].entries()) {
    const offer = game.drawObjectives(seats[i]);
    expect(offer).toHaveLength(size);
    for (const id of ids(offer)) {
      expect(seen.has(id)).toBe(false);
      seen.add(id);
    }
    for (const id of ids(offer.slice(1))) rejected.add(id);
    game.keepObjectives(seats[i], [offer[0].id]);
  }
  expect(seen.size).toBe(46);
  expect(() => game.drawObjectives("Dee")).toThrow(/empty/);
  expect(game.currentPlayerId).toBe("Dee");
  playToCompletion(game);
  expect(game.objectiveDeck).toMatchObject({ drawCount: 0, discardCount: rejected.size });
  for (const score of game.scores!) {
    for (const { objective } of score.objectives) expect(rejected.has(objective.id)).toBe(false);
  }
});

test.each([
  { count: 3, seed: 6, length: 13, leaders: ["Ben", "Cy"] },
  { count: 4, seed: 14, length: 11, leaders: ["Ben", "Cy", "Dee"] },
])("$count-player finish splits the longest-route bonus among $leaders", ({ count, seed, length, leaders }) => {
  // These deals produce equal trails on different networks. The three-way share keeps the fractional points.
  const game = openSeededGame(count, seed);
  playToCompletion(game);
  expect(game.scores!.filter(score => score.longestRoutePoints > 0).map(score => score.playerId)).toEqual([...leaders]);
  for (const score of game.scores!) {
    if (leaders.some(id => id === score.playerId)) {
      expect(score.longestRouteLength).toBe(length);
      expect(score.longestRoutePoints).toBe(20 / leaders.length);
    } else {
      expect(score.longestRouteLength).toBeLessThan(length);
      expect(score.longestRoutePoints).toBe(0);
    }
  }
});

test("one player uses all three stations while both rivals collect the full unused-station bonus", () => {
  // Ana borrows a track at each station. Ben and Cy each finish with all three pieces still in their supply.
  const game = openSeededGame(3, 1);
  playToCompletion(game);
  expect(game.scores!.map(score => [score.stationChoices.length, score.unusedStationPoints])).toEqual([[3, 0], [0, 12], [0, 12]]);
});

test("three players contest parallel tracks, take a replacement, and continue after illegal moves", () => {
  const game = arrangedGame(seats.slice(0, 3), [
    "red-1", "white-1", "orange-1", "white-2", "yellow-1", "black-1",
    "black-2", "green-1", "red-2", "red-3", "pink-1", "yellow-2",
    "blue-1", "locomotive-1", "locomotive-2", "green-2", "white-3",
    "green-3", "black-3", "blue-2", "locomotive-3", "yellow-3",
  ]);
  for (const player of game.playerIds) game.keepObjectives(player, ids(game.hand(player).objectives));
  const first = "budapest--vienna", second = "budapest--vienna#2";
  expect(claim(game, "Ana", first, "red").status).toBe("built");
  // Ben takes a replacement in the very same slot. Cy's first-pick visible locomotive ends his turn immediately.
  game.purchaseTrainCard("Ben", "blue-1");
  expect(game.visibleTrainCards[0].id).toBe("green-3");
  game.purchaseTrainCard("Ben", "green-3");
  expect(game.visibleTrainCards[0].id).toBe("black-3");
  game.purchaseTrainCard("Cy", "locomotive-1");
  expect(game.currentPlayerId).toBe("Ana");

  // Ana cannot buy both tracks. Drawing a locomotive blind lets her take a second pick, but only a face-up color.
  expect(() => claim(game, "Ana", second, "white")).toThrow(/parallel/);
  expect(game.drawTrainCard("Ana").id).toBe("locomotive-3");
  expect(() => game.purchaseTrainCard("Ana", "locomotive-2")).toThrow(/locomotive/);
  game.purchaseTrainCard("Ana", "green-2");
  expect(claim(game, "Ben", second, "white").status).toBe("built");

  // Both tracks are now occupied. Cy also lacks the second locomotive for a ferry, so he builds a station instead.
  const before = game.hand("Cy");
  for (const id of [first, second]) expect(() => game.buildRoute("Cy", id, ["red-2"])).toThrow(/claimed/);
  expect(() => game.buildRoute("Cy", "dieppe--london", ["locomotive-1", "red-2"])).toThrow(/locomotives/);
  expect(game.hand("Cy")).toEqual(before);
  game.buildStation("Cy", "Vienna", ["red-2"]);
  expect(() => game.buildStation("Ana", "Vienna", ["red-3"])).toThrow(/station/);
  playToCompletion(game);
  expect(game.claimedRoutes.filter(claim => [first, second].includes(claim.route.id)).map(claim => claim.playerId)).toEqual(["Ana", "Ben"]);
});

test("an unaffordable tunnel, a declined surcharge, and a paid third attempt lead to one owned track", () => {
  const game = arrangedGame(["Ana", "Ben"], [
    "red-1", "blue-1", "red-2", "green-1", "red-3", "green-2", "red-4", "green-3",
    "orange-1", "orange-2", "orange-3", "orange-4", "pink-1",
    "red-5", "locomotive-1", "blue-5", "red-6", "blue-4", "white-3", "locomotive-2", "pink-2", "pink-3",
  ]);
  for (const player of game.playerIds) game.keepObjectives(player, ids(game.hand(player).objectives.slice(0, 2)));
  const original = game.hand("Ana");
  const route = "erzurum--sochi";
  // Two matching reveals exceed Ana's spare red. On the second attempt she can afford one extra but declines it.
  const first = claim(game, "Ana", route, "red");
  expect([first.status, first.extraCost]).toEqual(["unaffordable", 2]);
  game.keepObjectives("Ben", [game.drawObjectives("Ben")[0].id]);
  const second = claim(game, "Ana", route, "red");
  expect([second.status, second.extraCost]).toEqual(["payment-required", 1]);
  expect(game.resolveUnderground("Ana", null).status).toBe("declined");
  expect(game.hand("Ana")).toEqual(original);
  expect(game.trainsRemaining("Ana")).toBe(45);
  expect(game.claimedRoutes).toBeEmpty();
  game.keepObjectives("Ben", [game.drawObjectives("Ben")[0].id]);
  // The third reveal has one locomotive. Paying her fourth red buys the track for three train pieces.
  const third = claim(game, "Ana", route, "red");
  expect(ids(third.revealed)).toEqual(["locomotive-2", "pink-2", "pink-3"]);
  expect(game.resolveUnderground("Ana", ["red-4"]).status).toBe("built");
  expect(game.trainsRemaining("Ana")).toBe(42);
  expect(game.trainDeck.discardCount).toBe(13);
  playToCompletion(game);
  expect(game.claimedRoutes.filter(claim => claim.route.id === route)).toEqual([{ playerId: "Ana", route: track(route) }]);
});

test("the eight-space tunnel charges for a short reveal and earns its full connection value", () => {
  const game = stockpiledGame();
  // Only one card is available for the reveal. Ben uses six red cards and three locomotives for eight pieces.
  const id = "petrograd--stockholm";
  const attempt = claim(game, "Ben", id, "red", 2);
  expect(ids(attempt.revealed)).toEqual(["locomotive-14"]);
  expect([attempt.status, attempt.extraCost]).toEqual(["payment-required", 1]);
  const extra = fromHand(game, "Ben", "locomotive", 3)[2];
  game.resolveUnderground("Ben", [extra.id]);
  expect(game.trainsRemaining("Ben")).toBe(37);
  playToCompletion(game);
  const ben = game.scores!.find(score => score.playerId === "Ben")!;
  expect(game.claimedRoutes).toContainEqual({ playerId: "Ben", route: track(id) });
  expect(ben.routePoints).toBeGreaterThanOrEqual(21);
});

test("an opening row of locomotives is returned to the deck before the first turn", () => {
  const game = arrangedGame(["Ana", "Ben"], [
    ...Array.from({ length: 8 }, (_, i) => `black-${i + 1}`),
    ...Array.from({ length: 5 }, (_, i) => `locomotive-${i + 1}`),
  ]);
  // The reset combines the entire row with the draw pile and deals five replacements.
  expect(game.visibleTrainCards.filter(card => card.type === "locomotive").length).toBeLessThan(3);
  expect(game.trainDeck.shuffleHashes).toHaveLength(2);
  for (const player of game.playerIds) game.keepObjectives(player, ids(game.hand(player).objectives));
  playToCompletion(game);
});

test.each([
  { decision: "pay", piecesLeft: 2 }, { decision: "decline", piecesLeft: 0 }, { decision: "use only locomotives", piecesLeft: 1 },
] as const)("final tunnel decision '$decision' followed by a final ticket draw, with $piecesLeft trains left", ({ decision, piecesLeft }) => {
  const game = londonFinalRound(piecesLeft);
  const tunnel = "ancora--smyrna";
  const before = game.hand("Ana");
  // Three orange cards remain after the earlier reshuffle. Ana can use that color or claim entirely in locomotives.
  const attempt = claim(game, "Ana", tunnel, "orange", decision === "use only locomotives" ? 3 : 1);
  expect(attempt.revealed.map(card => card.type === "colored" && card.color)).toEqual(["orange", "orange", "orange"]);
  if (decision === "use only locomotives") {
    expect([attempt.status, attempt.extraCost]).toEqual(["built", 0]);
  } else {
    expect([attempt.status, attempt.extraCost]).toEqual(["payment-required", 3]);
    expect(game.finalTurnsRemaining).toBe(2);
    expect(() => game.resolveUnderground("Ana", [])).toThrow();
    expect(game.hand("Ana")).toEqual(before);
    const spare = fromHand(game, "Ana", "locomotive", 4).slice(1);
    game.resolveUnderground("Ana", decision === "pay" ? ids(spare) : null);
    if (decision === "decline") expect(game.hand("Ana")).toEqual(before);
  }
  expect(game.claimedRoutes.some(claim => claim.route.id === tunnel)).toBe(decision !== "decline");

  // Ben triggered the round and chooses objectives on its last turn, even when he has no pieces left.
  const offer = game.drawObjectives("Ben");
  expect(game.finalTurnsRemaining).toBe(1);
  expect(game.scores).toBeUndefined();
  expect(() => game.keepObjectives("Ben", [])).toThrow();
  expect(() => game.drawTrainCard("Ben")).toThrow();
  game.keepObjectives("Ben", [offer[0].id]);
  expect(game.phase).toBe("scoring");
  game.chooseStationRoutes("Ben", []);
  checkFinalScores(game);
  expect(game.scores![1].objectives.at(-1)?.objective.id).toBe(offer[0].id);
});

test("a one-seat Europe game gives its only player the triggering turn and the last turn", () => {
  // The engine accepts one seat. Ending a turn keeps the same active ID until the final turn actually finishes.
  const game = openSeededGame(1, 31);
  playToCompletion(game);
  expect(game.scores).toHaveLength(1);
  expect(game.scores![0].longestRoutePoints).toBe(20);
});

test.each([
  { danzig: false, frankfurt: false }, { danzig: true, frankfurt: false },
  { danzig: false, frankfurt: true }, { danzig: true, frankfurt: true },
])("Ana's two station choices on one ticket, Danzig = $danzig and Frankfurt = $frankfurt", ({ danzig, frankfurt }) => {
  // Replay the same four-seat game. Ana needs both opposing links to complete Brest–Petrograd.
  const game = openSeededGame(4, 122);
  playToCompletion(game, (player, choice) => player !== "Ana" ||
    (choice.cityName === "Danzig" && danzig) || (choice.cityName === "Frankfurt" && frankfurt));
  const ana = game.scores!.find(score => score.playerId === "Ana")!;
  const ticket = ana.objectives.find(({ objective }) => objective.endpoints.map(city => city.name).join("/") === "Brest/Petrograd");
  expect(ticket?.points).toBe(danzig && frankfurt ? 20 : -20);
  expect(ana.stationChoices.map(choice => choice.cityName)).toEqual([
    ...(danzig ? ["Danzig"] : []), ...(frankfurt ? ["Frankfurt"] : []),
  ]);
  expect(ana.unusedStationPoints).toBe(4);
});

test.each([
  { seed: 120, points: 25, leaders: ["Ben", "Dee"], completed: [0, 0], winners: ["Ben", "Dee"], status: "draw" },
  { seed: 401, points: 21, leaders: ["Ana", "Cy"], completed: [1, 0], winners: ["Ana"], status: "winner" },
])("equal totals of $points resolve to a $status after counting completed objectives", scenario => {
  // Both leaders reach the same score. A remaining ticket-count tie is a draw even if only one earned the trail bonus.
  const game = openSeededGame(4, scenario.seed);
  expect(game.result).toBeUndefined();
  playToCompletion(game);
  const high = Math.max(...game.scores!.map(score => score.total));
  const leaders = game.scores!.filter(score => score.total === high);
  expect(high).toBe(scenario.points);
  expect(leaders.map(score => score.playerId)).toEqual([...scenario.leaders]);
  expect(leaders.map(score => score.objectives.filter(ticket => ticket.completed).length)).toEqual([...scenario.completed]);
  expect(game.result).toEqual({ status: scenario.status, playerIds: [...scenario.winners] });
});
