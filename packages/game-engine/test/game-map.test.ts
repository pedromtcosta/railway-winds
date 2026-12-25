import { expect, test } from "bun:test";
import { GameMap, type City, type Route } from "@railway-winds/game-engine";

const a: City = { name: "A" };
const b: City = { name: "B" };
const c: City = { name: "C" };
const d: City = { name: "D" };
const e: City = { name: "E" };

/** Make a one-space grey track between the given cities for map validation tests. */
function route(id: string, from: City, to: City): Route {
  return { id, endpoints: [from, to], length: 1, type: "grey", color: "grey" };
}

test("an empty map is valid", () => {
  // An empty route list has no isolated endpoints to reject.
  expect(new GameMap([]).routes).toEqual([]);
});

test("the visible train card count defaults to zero and must be a non-negative integer", () => {
  // Omit the row size on one board, then try values that cannot count physical cards.
  expect(new GameMap([]).visibleTrainCardCount).toBe(0);
  for (const count of [-1, 1.5, Infinity]) {
    expect(() => new GameMap([], { visibleTrainCardCount: count })).toThrow(RangeError);
  }
});

test("a map can set a positive whole player limit", () => {
  // A one-seat board is valid. Zero, fractional, and infinite limits cannot describe a table.
  expect(new GameMap([], { maxPlayers: 1 }).maxPlayers).toBe(1);
  for (const maxPlayers of [0, -1, 1.5, Infinity]) {
    expect(() => new GameMap([], { maxPlayers })).toThrow(/player limit/);
  }
});

test("a single route preserves its city references", () => {
  const map = new GameMap([route("ab", a, b)]);
  // A route should point to the same city objects the map builder supplied.
  expect(map.routes[0].endpoints[0]).toBe(a);
  expect(map.routes[0].endpoints[1]).toBe(b);
});

test("a chain can be listed out of order and in either direction", () => {
  // Follow A to D through shuffled, reversed tracks. The two objects named B represent the same junction.
  const routes = [route("ab", a, b), route("dc", d, c), route("cb", c, { name: "B" })];
  expect(new GameMap(routes).routes).toEqual(routes);
});

test("distinct routes can form a cycle", () => {
  // Closing the path from C back to A must still yield a connected map.
  const routes = [route("ab", a, b), route("bc", b, c), route("ca", c, a)];
  expect(new GameMap(routes).routes).toEqual(routes);
});

test("parallel routes can have identical track details in either direction", () => {
  // Give A–B three physical track IDs, including one listed from B to A.
  const routes = [route("first", a, b), route("second", b, a), route("third", { name: "A" }, b)];
  expect(new GameMap(routes).routes).toEqual(routes);
});

test("claimable routes have distinct IDs and positive whole lengths", () => {
  // Reuse an ID on a different link, then try lengths that cannot be paid in whole cards.
  expect(() => new GameMap([route("ab", a, b), route("ab", b, c)])).toThrow(/unique ID/);
  for (const length of [0, -1, 1.5, Infinity]) {
    expect(() => new GameMap([{ ...route("ab", a, b), length }])).toThrow(/length/i);
  }
});

test("a ferry requires a whole number of locomotives that fits within its length", () => {
  // A two-space ferry can require one or two locomotives. Try values outside that range and a fraction.
  for (const requiredLocomotives of [0, -1, 1.5, 3]) {
    expect(() => new GameMap([{
      ...route("ab", a, b), type: "ferry", color: "grey", length: 2, requiredLocomotives,
    }])).toThrow(/locomotive/);
  }
});

test("parallel routes can mix lengths, colors, and route types", () => {
  // Put a ferry, a tunnel, and a short grey track on A–B. All three must survive map construction.
  const ferry: Route = {
    ...route("ferry", b, a),
    length: 4,
    type: "ferry",
    color: "grey",
    requiredLocomotives: 2,
  };
  const tunnel: Route = { ...route("tunnel", a, b), length: 2, type: "underground", color: "red" };
  const routes = [route("short", a, b), ferry, tunnel, route("bc", b, c)];
  expect(new GameMap(routes).routes).toEqual(routes);
});

test("every city must be reachable from the first route", () => {
  // A–B–C is connected internally, but D–E has no path back to it.
  const routes = [route("ab", a, b), route("ba", b, a), route("bc", b, c), route("de", d, e)];
  expect(() => new GameMap(routes)).toThrow(/connected/i);
});
