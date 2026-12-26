import { expect, test } from "bun:test";
import { Table } from "../src/table";
import { boardMessage, readSnapshot, receiptMessage, roomMessage } from "../src/messages";

test("only typed game data crosses the guest boundary", () => {
  const table = new Table(["A", "B"]);
  const state = table.state("A");
  expect(readSnapshot(JSON.parse(JSON.stringify(state)))).toEqual(state);
  expect(() => readSnapshot({ ...state, players: [{ ...state.players[0], trains: "45" }] })).toThrow();
  const wrongTicket = { ...state.hand.objectives[0], points: "five" };
  expect(() => readSnapshot({ ...state, hand: { ...state.hand, objectives: [wrongTicket] } })).toThrow();
  expect(() => boardMessage.parse({ ...table.board, endgame: { ...table.board.endgame, routePoints: { 1: "one" } } })).toThrow();
  expect(() => roomMessage.parse({ revision: 1, members: [{ id: "B", joins: "1", connected: true, displayName: "B" }] })).toThrow();
  expect(() => receiptMessage.parse({ revision: 1, route: {} })).toThrow();
});
