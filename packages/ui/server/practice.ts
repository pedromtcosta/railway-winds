import { Table, type GameAction, type PlayerState } from "@railway-winds/connection";
import { GameMap, createEuropeTrainCards, type GameOptions } from "@railway-winds/game-engine";
import { europeMap, europeObjectives } from "@railway-winds/game-engine/maps";
import type { Scene } from "../src/scenes";

/** The next seat to operate when one person is practicing both sides. */
export function actingSeat(state: PlayerState) {
  return state.openingPlayerId ?? state.currentPlayerId ?? state.pendingStationPlayers[0] ?? state.playerId;
}

/** Keep physical card IDs unique while arranging the start of the supply. */
function deck(order: string[]) {
  const remaining = createEuropeTrainCards();
  const front = order.map(suit => {
    const i = remaining.findIndex(c => (c.type === "colored" ? c.color : c.type) === suit);
    if (i < 0) throw new Error("Invalid practice deck.");
    return remaining.splice(i, 1)[0];
  });
  return [...front, ...remaining];
}

/** Stage repeatable decisions by dealing real cards and submitting legal opening moves. */
export function practice(scene: Scene) {
  const players = ["Ada", "Jules"];
  const first = scene === "tunnel" ? ["green", "green", "green", "locomotive"] :
    scene === "failedTunnel" ? ["green", "green", "pink", "orange"] : ["pink", "green", "locomotive", "locomotive"];
  const second = scene === "parallel" ? ["locomotive", "locomotive", "orange", "blue"] : ["pink", "orange", "black", "blue"];
  const row = scene === "market" ? ["locomotive", "red", "yellow", "locomotive", "blue", "locomotive"] :
    ["blue", "red", "yellow", "locomotive", "white", "green", "black", "blue"];
  const options: GameOptions = {
    randomIndex: upper => upper - 1,
    trainCards: deck([...first.flatMap((s, i) => [s, second[i]]), ...row])
  };
  let config = options;
  if (scene === "endgame") config = {
    ...options, map: new GameMap(europeMap.routes, {
      ...europeMap, endgame: { ...europeMap.endgame, startingTrains: 3 },
    })
  };
  if (scene === "recycle") config = { ...options, trainCards: options.trainCards!.slice(0, 14) };
  if (scene === "blocked") {
    const suits = ["blue", "green", "yellow", "orange"];
    config = {
      ...options, map: new GameMap(europeMap.routes, { ...europeMap, stationRules: undefined }),
      objectives: [...europeObjectives.filter(t => europeMap.longObjectivePoints.includes(t.points)).slice(0, 2),
      ...europeObjectives.filter(t => !europeMap.longObjectivePoints.includes(t.points)).slice(0, 6)],
      trainCards: deck(suits.flatMap(s => [s, s])).slice(0, 8)
    };
  }
  const table = new Table(players, config);
  function play(player: string, action: GameAction) {
    return table.submit(player, { revision: table.revision, id: crypto.randomUUID(), action });
  }
  if (scene !== "opening") for (const player of players) {
    play(player, { type: "keepObjectives", ids: table.state(player).hand.objectives.slice(0, 2).map(c => c.id) });
  }
  if (scene === "parallel") play(players[0], {
    type: "buildRoute", routeId: "dieppe--london",
    cardIds: table.state(players[0]).hand.trainCards.filter(c => c.type === "locomotive").map(c => c.id)
  });
  if (scene === "recycle") {
    play(players[0], { type: "buildRoute", routeId: "dieppe--paris", cardIds: [table.state(players[0]).hand.trainCards[0].id] });
    play(players[1], { type: "buildRoute", routeId: "amsterdam--brussels", cardIds: [table.state(players[1]).hand.trainCards[2].id] });
  }
  if (scene === "objectives") play(players[0], { type: "drawObjectives" });
  if (scene === "endgame") {
    play(players[0], { type: "buildStation", cityName: "Paris", cardIds: [table.state(players[0]).hand.trainCards[0].id] });
    play(players[1], { type: "buildRoute", routeId: "dieppe--paris", cardIds: [table.state(players[1]).hand.trainCards[0].id] });
  }
  return table;
}
