import { expect, test } from "bun:test";
import { Table } from "../src/table";
import { parseAction, type GameAction } from "../src/actions";

test("commands are bound to the connected seat, the observed revision, and the original action", () => {
  const table = new Table(["Ana", "Ben"]);
  const choose = (player: string) => ({
    type: "keepObjectives", ids: table.state(player).hand.objectives.map(card => card.id),
  });
  const openingA = { id: "opening", revision: 0, action: choose("Ana") };
  const openingB = { id: "opening", revision: 0, action: choose("Ben") };
  // An envelope naming Ana still acts as Ben. Neither rejected choices nor stale views advance play.
  expect(() => table.submit("Ben", { ...openingA, playerId: "Ana" })).toThrow(/seating order/);
  table.submit("Ana", openingA);
  expect(() => table.submit("Ben", openingB)).toThrow(/Stale/);
  expect(table.revision).toBe(1);
  table.submit("Ben", { ...openingB, revision: 1 });
  expect(table.state("Ana").currentPlayerId).toBe("Ana");

  // Recover Ana's original receipt even after Ben moved, and reject conflicting reuse of its ID.
  expect(table.submit("Ana", openingA).revision).toBe(1);
  expect(() => table.submit("Ana", { ...openingA, action: { type: "drawTrainCard" } })).toThrow(/different action/);
  expect(table.revision).toBe(2);
  const copy = table.state("Ana");
  copy.hand.trainCards.length = 0;
  expect(table.state("Ana").hand.trainCards).toHaveLength(4);
});

test("the wire protocol accepts each engine move and rejects malformed arguments before dispatch", () => {
  // Preserve the physical IDs, including a deliberate decision to decline a tunnel surcharge.
  for (const action of [
    { type: "drawTrainCard" }, { type: "drawObjectives" }, { type: "passTurn" },
    { type: "replaceObjectives", ids: ["a"] }, { type: "keepObjectives", ids: ["b", "c"] },
    { type: "purchaseTrainCard", cardId: "a" }, { type: "buildStation", cityName: "X", cardIds: ["b"] },
    { type: "buildRoute", routeId: "r", cardIds: ["c"] }, { type: "resolveUnderground", extraCardIds: null },
    { type: "resolveUnderground", extraCardIds: ["d"] },
    { type: "chooseStationRoutes", choices: [{ cityName: "X", routeId: "r" }] },
  ] satisfies GameAction[]) expect(parseAction({ ...action, playerId: "someone else" })).toEqual(action);
  for (const bad of [null, { type: "hand" }, { type: "keepObjectives", ids: "a" },
    { type: "purchaseTrainCard" }, { type: "resolveUnderground", extraCardIds: [1] },
    { type: "chooseStationRoutes", choices: [{ cityName: "X" }] }]) {
    expect(() => parseAction(bad)).toThrow();
  }
});
