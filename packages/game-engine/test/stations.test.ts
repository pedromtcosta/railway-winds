import { expect, test } from "bun:test";
import { createGame, GameMap, type Game, type Route, type StationRules, type TrainCard } from "@railway-winds/game-engine";
import { europeMap } from "@railway-winds/game-engine/maps";

const cities = ["East", "Mill", "Port", "Hill", "West", "Lake"].map(name => ({ name }));
const routes: Route[] = cities.slice(1).map((city, i) => ({
  id: `route-${i}`, endpoints: [cities[i], city], length: 1, type: "grey", color: "grey",
}));

function setup(map = new GameMap(routes, { stationRules: europeMap.stationRules })) {
  // Round-robin dealing gives Ana r1, a-blue, r2, l1 and Pedro b1, b2, b3, l2.
  const trainCards: TrainCard[] = [
    { id: "r1", type: "colored", color: "red" }, { id: "b1", type: "colored", color: "blue" },
    { id: "a-blue", type: "colored", color: "blue" }, { id: "b2", type: "colored", color: "blue" },
    { id: "r2", type: "colored", color: "red" }, { id: "b3", type: "colored", color: "blue" },
    ...["l1", "l2", "l3", "l4"].map(id => ({ id, type: "locomotive" } as const)),
  ];
  return createGame(["ana", "pedro"], { map, trainCards, randomIndex: upper => upper - 1 });
}

function start(game: Game) {
  for (const id of game.playerIds) game.keepObjectives(id, game.hand(id).objectives.map(card => card.id));
}

test("Europe charges each player one, two and three matching cards for successive stations", () => {
  expect(europeMap.stationRules).toEqual({ costs: [1, 2, 3], requireSameColor: true, allowLocomotives: true });
  const game = setup();
  start(game);
  const first = game.buildStation("ana", "East", ["r1"]);
  expect(first.playerId).toBe("ana");
  expect(first.city).toBe(cities[0]);
  expect(game.currentPlayerId).toBe("pedro");
  expect(game.buildStation("pedro", "Mill", ["b1"]).city).toBe(cities[1]);

  const before = game.hand("ana");
  expect(() => game.buildStation("ana", "Port", ["r2"])).toThrow(/cost/);
  expect(() => game.buildStation("ana", "Port", ["r2", "a-blue"])).toThrow(/match/);
  expect(() => game.buildStation("ana", "Port", ["r2", "r2"])).toThrow();
  expect(() => game.buildStation("ana", "Port", ["r2", "b2"])).toThrow();
  expect(game.hand("ana")).toEqual(before);
  expect(game.trainDeck.discardCount).toBe(2);
  expect(game.stations).toHaveLength(2);

  game.buildStation("ana", "Port", ["r2", "l1"]);
  game.buildStation("pedro", "Hill", ["b2", "b3"]);
  expect(game.hand("ana").trainCards.map(card => card.id)).toEqual(["a-blue"]);
  expect(game.trainDeck.discardCount).toBe(6);
  game.drawTrainCard("ana");
  game.drawTrainCard("ana");
  const offer = game.drawObjectives("pedro");
  game.keepObjectives("pedro", [offer[0].id]);
  game.buildStation("ana", "West", ["a-blue", "l3", "l4"]);
  expect(game.hand("ana").trainCards).toEqual([]);
  expect(game.trainDeck.discardCount).toBe(9);
  expect(game.stations.map(station => station.playerId)).toEqual(["ana", "pedro", "ana", "pedro", "ana"]);
  game.payTrainCards("pedro", ["l2"]);
  expect(() => game.buildStation("ana", "Lake", [])).toThrow(/no stations left/i);
  expect(game.currentPlayerId).toBe("ana");
});

test.each([
  { builder: "pedro", payment: ["b1"] },
  { builder: "ana", payment: ["r2", "l1"] },
])("$builder cannot build a station in a city where Ana already has one", ({ builder, payment }) => {
  const game = setup();
  start(game);
  game.buildStation("ana", "East", ["r1"]);
  if (builder === "ana") game.payTrainCards("pedro", ["b1"]);

  const hand = game.hand(builder);
  const deck = game.trainDeck;
  expect(() => game.buildStation(builder, "East", payment)).toThrow(/already has a station/);
  expect(game.stations).toEqual([{ city: cities[0], playerId: "ana" }]);
  expect(game.hand(builder)).toEqual(hand);
  expect(game.trainDeck).toEqual(deck);
  expect(game.currentPlayerId).toBe(builder);
  expect(game.trainCardPicksRemaining).toBe(2);
});

test("station building requires a city on this map and a fresh turn", () => {
  const game = setup();
  expect(() => game.buildStation("ana", "East", ["r1"])).toThrow();
  start(game);
  expect(() => game.buildStation("pedro", "East", ["b1"])).toThrow();
  expect(() => game.buildStation("ana", "Unknown", ["r1"])).toThrow(/city/i);
  const offer = game.drawObjectives("ana");
  expect(() => game.buildStation("ana", "East", ["r1"])).toThrow();
  game.keepObjectives("ana", [offer[0].id]);
  game.drawTrainCard("pedro");
  expect(() => game.buildStation("pedro", "East", ["b1"])).toThrow();
  expect(game.trainCardPicksRemaining).toBe(1);
  expect(game.stations).toEqual([]);
  expect(game.trainDeck.discardCount).toBe(0);
});

test("the selected map controls station availability, costs, and accepted cards", () => {
  const disabled = setup(new GameMap(routes));
  start(disabled);
  expect(() => disabled.buildStation("ana", "East", ["r1"])).toThrow(/no stations/i);

  const stationRules: StationRules = { costs: [2], requireSameColor: false, allowLocomotives: false };
  const game = setup(new GameMap(routes, { stationRules }));
  start(game);
  expect(() => game.buildStation("ana", "East", ["l1", "r1"])).toThrow(/locomotives/);
  expect(game.buildStation("ana", "East", ["r1", "a-blue"]).city).toBe(cities[0]);
  expect(game.trainDeck.discardCount).toBe(2);
  game.buildStation("pedro", "Port", ["b1", "b2"]);
  expect(() => game.buildStation("ana", "Mill", ["r2", "l1"])).toThrow(/no stations/i);
});

test("a station can be paid entirely with locomotives and retried if its visible row refill fails", () => {
  const map = new GameMap(routes, {
    visibleTrainCardCount: 2,
    stationRules: { costs: [2], requireSameColor: true, allowLocomotives: true },
  });
  const trains: TrainCard[] = Array.from({ length: 8 }, (_, i) => ({ id: `l${i}`, type: "locomotive" }));
  let failShuffle = false;
  const game = createGame(["ana", "pedro"], {
    map, trainCards: trains, randomIndex: upper => failShuffle ? -1 : upper - 1,
  });
  start(game);
  const hand = game.hand("ana");
  const deck = game.trainDeck;
  const paid = hand.trainCards.slice(0, 2);
  const ids = paid.map(card => card.id);
  failShuffle = true;
  expect(() => game.buildStation("ana", "East", ids)).toThrow(/shuffle/);
  expect(game.hand("ana")).toEqual(hand);
  expect(game.trainDeck).toEqual(deck);
  expect(game.visibleTrainCards).toEqual([]);
  expect(game.stations).toEqual([]);
  expect(game.currentPlayerId).toBe("ana");

  failShuffle = false;
  game.buildStation("ana", "East", ids);
  expect(game.visibleTrainCards).toEqual(paid);
  expect(game.hand("ana").trainCards).toEqual(hand.trainCards.slice(2));
  expect(game.stations).toEqual([{ city: cities[0], playerId: "ana" }]);
  expect(game.currentPlayerId).toBe("pedro");
});
