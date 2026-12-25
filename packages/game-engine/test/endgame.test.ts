import { expect, test } from "bun:test";
import {
  createGame, GameMap, type Game, type GameOptions, type Objective, type Route, type TrainCard,
} from "@railway-winds/game-engine";

/** Make a claimable track on a small board. */
function track(from: string, to: string, length = 1): Route {
  return { id: from + to, endpoints: [{ name: from }, { name: to }], type: "grey", color: "grey", length };
}

/** Define a ticket independently of the city's object identity on the map. */
function ticket(from: string, to: string, points: number): Objective {
  return { endpoints: [{ name: from }, { name: to }], points };
}

/** Create an ordered deck of physical train cards with the supplied colors. */
function cards(colors: readonly ("red" | "blue")[]): TrainCard[] {
  return colors.map((color, i) => ({ id: String(i), color, type: "colored" }));
}

/** Deal predictable hands and keep the selected number of tickets for each player. */
function start(map: GameMap, seats: string[], supplies: Pick<GameOptions, "trainCards" | "objectives"> = {}, keep = 2): Game {
  const game = createGame(seats, {
    map, randomIndex: upper => upper - 1, trainCards: cards(Array(40).fill("red")),
    objectives: Array(24).fill(ticket("A", "B", 1)), ...supplies,
  });
  for (const id of seats) game.keepObjectives(id, game.hand(id).objectives.slice(0, keep).map(card => card.id));
  return game;
}

/** Offer the first cards in hand for one track's base payment. */
function build(game: Game, player: string, route: Route) {
  const base = game.hand(player).trainCards.slice(0, route.length);
  return game.buildRoute(player, route.id, base.map(card => card.id));
}

/** Finish a turn with two blind picks from the fixture's stocked train deck. */
function drawTwo(game: Game, player: string): void {
  game.drawTrainCard(player);
  game.drawTrainCard(player);
}

test("each seat starts with the map's train inventory, separate from its train cards", () => {
  // On the default Europe board, the four starting cards represent a hand and all 45 pieces remain available.
  const game = createGame(["ana", "ben"]);
  for (const player of game.playerIds) {
    expect(game.hand(player).trainCards).toHaveLength(4);
    expect(game.trainsRemaining(player)).toBe(45);
  }
  expect(game.finalTurnsRemaining).toBeUndefined();
  expect(game.scores).toBeUndefined();
  expect(() => game.trainsRemaining("unknown")).toThrow();
});

test("the trigger seat goes last and another player crossing the threshold cannot restart the final round", () => {
  const ab = track("A", "B"), bc = track("B", "C", 2), cd = track("C", "D", 3);
  const tunnel: Route = { ...track("D", "E", 3), type: "underground" };
  const ef = track("E", "F", 2);
  const game = start(new GameMap([ab, bc, cd, tunnel, ef], { endgame: { startingTrains: 4 } }), ["ana", "ben", "cy"]);
  // Ana has three pieces left. Ben then reaches exactly two, giving Cy, Ana, and Ben one last turn each.
  build(game, "ana", ab);
  expect(game.phase).toBe("turns");
  expect(game.trainsRemaining("ana")).toBe(3);
  build(game, "ben", bc);
  expect(game.trainsRemaining("ben")).toBe(2);
  expect([game.phase, game.currentPlayerId, game.finalTurnsRemaining]).toEqual(["final-round", "cy", 3]);
  build(game, "cy", cd);
  expect(game.trainsRemaining("cy")).toBe(1);
  expect([game.currentPlayerId, game.finalTurnsRemaining]).toEqual(["ana", 2]);
  // Starting an objective draw keeps Ana's final turn open until she confirms her tickets.
  const offer = game.drawObjectives("ana");
  expect(game.finalTurnsRemaining).toBe(2);
  game.keepObjectives("ana", [offer[0].id]);
  expect([game.currentPlayerId, game.finalTurnsRemaining]).toEqual(["ben", 1]);
  // Ben's two pieces cannot cover a three-space tunnel. The failed attempt reveals nothing.
  const deck = game.trainDeck;
  expect(() => build(game, "ben", tunnel)).toThrow(/train pieces/);
  expect(game.trainDeck).toEqual(deck);
  expect(game.finalTurnsRemaining).toBe(1);
  build(game, "ben", ef);
  expect(game.trainsRemaining("ben")).toBe(0);
  expect([game.phase, game.finalTurnsRemaining, game.currentPlayerId]).toEqual(["finished", 0, undefined]);
  expect(game.trainCardPicksRemaining).toBe(0);
  expect(game.scores?.map(score => score.playerId)).toEqual([...game.playerIds]);
  expect(() => game.drawTrainCard("cy")).toThrow();
  expect(() => game.payTrainCards("ben", [])).toThrow();
  expect(() => game.chooseStationRoutes("ben", [])).toThrow();
});

test("a tunnel consumes only the printed length and only after a successful payment", () => {
  const tunnel: Route = { ...track("A", "B", 2), type: "underground", color: "red" };
  const map = new GameMap([tunnel], { endgame: { startingTrains: 3, finalRoundThreshold: 1 } });
  const game = start(map, ["ana"], { trainCards: cards([
    "red", "red", "red", "red", // opening hand
    "red", "red", "red", "red", "blue", "blue", "red", "blue", "blue", "blue", "blue",
  ]) });
  // The first reveal is unaffordable. Ana declines the second. Neither attempt uses a train piece.
  expect(build(game, "ana", tunnel).status).toBe("unaffordable");
  expect(build(game, "ana", tunnel).status).toBe("payment-required");
  expect(game.resolveUnderground("ana", null).status).toBe("declined");
  expect(game.trainsRemaining("ana")).toBe(3);
  expect(game.phase).toBe("turns");
  // The third reveal costs one extra card. Only the two track spaces consume pieces and trigger the round.
  expect(build(game, "ana", tunnel).status).toBe("payment-required");
  expect(game.finalTurnsRemaining).toBeUndefined();
  const extra = game.hand("ana").trainCards[2].id;
  expect(game.resolveUnderground("ana", [extra]).status).toBe("built");
  expect(game.trainsRemaining("ana")).toBe(1);
  expect(game.finalTurnsRemaining).toBe(1);
  game.drawTrainCard("ana");
  expect(game.finalTurnsRemaining).toBe(1);
  expect(game.scores).toBeUndefined();
  game.drawTrainCard("ana");
  expect(game.phase).toBe("finished");
});

test("going straight below the threshold still gives the player who triggered it another turn", () => {
  // Ana uses all four pieces in one claim. Ben's final turn comes first, then Ana can still draw objectives.
  const route = track("A", "B", 4);
  const game = start(new GameMap([route], { endgame: { startingTrains: 4 } }), ["ana", "ben"]);
  build(game, "ana", route);
  expect(game.trainsRemaining("ana")).toBe(0);
  expect([game.finalTurnsRemaining, game.currentPlayerId]).toEqual([2, "ben"]);
  drawTwo(game, "ben");
  const offer = game.drawObjectives("ana");
  game.keepObjectives("ana", [offer[0].id]);
  expect(game.phase).toBe("finished");
  expect(game.scores?.[0]).toMatchObject({ objectivePoints: 3, longestRouteLength: 4 });
});

test.each(["declined", "unaffordable"] as const)("the %s tunnel outcome ends the last turn without awarding track points", outcome => {
  // A one-seat board with a high threshold starts its final round after an ordinary two-card draw.
  const route: Route = { ...track("A", "B", outcome === "declined" ? 2 : 4), type: "underground" };
  const game = start(new GameMap([route], { endgame: { startingTrains: 4, finalRoundThreshold: 4 } }), ["ana"]);
  drawTwo(game, "ana");
  expect(game.finalTurnsRemaining).toBe(1);
  const attempt = build(game, "ana", route);
  if (outcome === "declined") {
    expect(attempt.status).toBe("payment-required");
    expect(game.finalTurnsRemaining).toBe(1);
    expect(game.resolveUnderground("ana", null).status).toBe("declined");
  } else {
    expect(attempt.status).toBe("unaffordable");
  }
  expect(game.phase).toBe("finished");
  expect(game.trainsRemaining("ana")).toBe(4);
  expect(game.scores?.[0]).toMatchObject({ longestRouteLength: 0, longestRoutePoints: 0, routePoints: 0, total: -2 });
});

test.each(["BC", "BX"])("Ana chooses %s at her station for all tickets while track ownership and the longest route stay separate", loan => {
  const ab = track("A", "B", 2), cd = track("C", "D"), bc = track("B", "C"), bx = track("B", "X", 2);
  const by = track("B", "Y");
  const map = new GameMap([ab, cd, bc, bx, by], {
    stationRules: { costs: [1, 2], requireSameColor: true, allowLocomotives: true },
    endgame: { startingTrains: 5, unusedStationPoints: 6, longestRoutePoints: 13 },
  });
  const objectives = [ticket("A", "D", 9), ticket("A", "C", 6), ticket("A", "X", 4), ticket("Y", "D", 50)]
    .flatMap(card => [card, card]);
  const game = start(map, ["ana", "ben"], { objectives }, 3);
  // Ana owns two disconnected tracks. Ben connects his two tracks at B, including one built on his final turn.
  game.buildStation("ana", "B", [game.hand("ana").trainCards[0].id]);
  game.buildStation("ben", "A", [game.hand("ben").trainCards[0].id]);
  build(game, "ana", ab);
  build(game, "ben", bx);
  build(game, "ana", cd);
  build(game, "ben", bc);
  expect(() => game.chooseStationRoutes("ana", [{ cityName: "B", routeId: loan }])).toThrow();
  drawTwo(game, "ana");
  expect(game.phase).toBe("scoring");
  expect(game.currentPlayerId).toBeUndefined();
  expect(game.pendingStationPlayers).toEqual(["ana", "ben"]);
  expect(game.stationRouteOptions("ana")).toEqual([{ cityName: "B", routeId: "BX" }, { cityName: "B", routeId: "BC" }]);
  expect(() => game.drawTrainCard("ana")).toThrow();
  // Reject borrowing both tracks at B, Ana's own track, an unbuilt track, and use of Ben's station.
  const choices = [{ cityName: "B", routeId: loan }];
  for (const invalid of [
    [...choices, { cityName: "B", routeId: "BC" }], [{ cityName: "B", routeId: "AB" }],
    [{ cityName: "B", routeId: "BY" }], [{ cityName: "A", routeId: "AB" }],
  ]) expect(() => game.chooseStationRoutes("ana", invalid)).toThrow();
  expect(game.pendingStationPlayers).toEqual(["ana", "ben"]);
  game.chooseStationRoutes("ana", choices);
  choices[0].routeId = loan === "BC" ? "BX" : "BC";
  expect(() => game.chooseStationRoutes("ana", [])).toThrow();
  expect(game.pendingStationPlayers).toEqual(["ben"]);
  expect(game.scores).toBeUndefined();
  // Ben skips borrowing. His built station earns zero either way, and he alone owns a three-space trail.
  game.chooseStationRoutes("ben", []);
  expect(game.phase).toBe("finished");
  const [ana, ben] = game.scores!;
  expect(ana.objectives.map(card => card.points)).toEqual(loan === "BC" ? [9, 6, -4] : [-9, -6, 4]);
  expect(ana).toMatchObject({
    objectivePoints: loan === "BC" ? 11 : -11, routePoints: 3, longestRouteLength: 2, longestRoutePoints: 0,
    stationChoices: [{ cityName: "B", routeId: loan }], unusedStations: 1, unusedStationPoints: 6, total: loan === "BC" ? 20 : -2,
  });
  expect(ben).toMatchObject({
    routePoints: 3, longestRouteLength: 3, longestRoutePoints: 13, objectivePoints: -19,
    unusedStations: 1, unusedStationPoints: 6, total: 3,
  });
});

test("two stations can bridge a ticket through two opposing tracks without extending the owner's longest route", () => {
  const ab = track("A", "B"), cd = track("C", "D"), bc = track("B", "C", 2);
  const map = new GameMap([ab, bc, cd], {
    stationRules: { costs: [1, 1, 1], requireSameColor: true, allowLocomotives: true }, endgame: { startingTrains: 4 },
  });
  const game = start(map, ["ana", "ben"], { objectives: Array(8).fill(ticket("A", "D", 5)) });
  // Ben builds both outer links. Ana places stations at their inner endpoints and claims the middle link.
  game.buildStation("ana", "B", [game.hand("ana").trainCards[0].id]);
  build(game, "ben", ab);
  game.buildStation("ana", "C", [game.hand("ana").trainCards[0].id]);
  build(game, "ben", cd);
  build(game, "ana", bc);
  drawTwo(game, "ben");
  expect(game.pendingStationPlayers).toEqual(["ana"]);
  expect(() => game.chooseStationRoutes("ana", [{ cityName: "B", routeId: "CD" }])).toThrow();
  game.chooseStationRoutes("ana", [{ cityName: "B", routeId: "AB" }, { cityName: "C", routeId: "CD" }]);
  expect(game.scores?.[0]).toMatchObject({ objectivePoints: 10, longestRouteLength: 2, longestRoutePoints: 20, unusedStationPoints: 4 });
  expect(game.scores?.[1]).toMatchObject({ objectivePoints: -10, longestRouteLength: 1, longestRoutePoints: 0, unusedStationPoints: 12 });
});

test("a station with no opposing track ends play automatically and earns no unbuilt-station bonus", () => {
  // Ana places her only station on her only track. No station choice is needed and both tickets stay complete.
  const route = track("A", "B");
  const map = new GameMap([route], {
    stationRules: { costs: [1], requireSameColor: true, allowLocomotives: true }, endgame: { startingTrains: 1, finalRoundThreshold: 0 },
  });
  const game = start(map, ["ana"]);
  build(game, "ana", route);
  expect(game.trainsRemaining("ana")).toBe(0);
  game.buildStation("ana", "A", [game.hand("ana").trainCards[0].id]);
  expect(game.phase).toBe("finished");
  expect(game.pendingStationPlayers).toEqual([]);
  expect(game.scores?.[0]).toMatchObject({ objectivePoints: 2, longestRouteLength: 1, unusedStationPoints: 0, total: 23 });
});
