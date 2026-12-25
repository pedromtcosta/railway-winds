import { expect, test } from "bun:test";
import { GameMap, type City, type Route } from "@railway-winds/game-engine";

const a: City = { name: "A" };
const b: City = { name: "B" };
const c: City = { name: "C" };
const d: City = { name: "D" };
const e: City = { name: "E" };

function route(id: string, from: City, to: City): Route {
  return { id, endpoints: [from, to], length: 1, type: "grey", color: "grey" };
}

test("an empty map is valid", () => {
  expect(new GameMap([]).routes).toEqual([]);
});

test("the visible train card count defaults to zero and must be a non-negative integer", () => {
  expect(new GameMap([]).visibleTrainCardCount).toBe(0);
  for (const count of [-1, 1.5, Infinity]) {
    expect(() => new GameMap([], { visibleTrainCardCount: count })).toThrow(RangeError);
  }
});

test("a single route preserves its city references", () => {
  const map = new GameMap([route("ab", a, b)]);
  expect(map.routes[0].endpoints[0]).toBe(a);
  expect(map.routes[0].endpoints[1]).toBe(b);
});

test("a chain can be listed out of order and in either direction", () => {
  const routes = [route("ab", a, b), route("dc", d, c), route("cb", c, { name: "B" })];
  expect(new GameMap(routes).routes).toEqual(routes);
});

test("distinct routes can form a cycle", () => {
  const routes = [route("ab", a, b), route("bc", b, c), route("ca", c, a)];
  expect(new GameMap(routes).routes).toEqual(routes);
});

test("parallel routes can have identical track details in either direction", () => {
  const routes = [route("first", a, b), route("second", b, a), route("third", { name: "A" }, b)];
  expect(new GameMap(routes).routes).toEqual(routes);
});

test("claimable routes have distinct IDs and positive whole lengths", () => {
  expect(() => new GameMap([route("ab", a, b), route("ab", b, c)])).toThrow(/unique ID/);
  for (const length of [0, -1, 1.5, Infinity]) {
    expect(() => new GameMap([{ ...route("ab", a, b), length }])).toThrow(/length/i);
  }
});

test("a ferry requires a whole number of locomotives that fits within its length", () => {
  for (const requiredLocomotives of [0, -1, 1.5, 3]) {
    expect(() => new GameMap([{
      ...route("ab", a, b), type: "ferry", color: "grey", length: 2, requiredLocomotives,
    }])).toThrow(/locomotive/);
  }
});

test("parallel routes can mix lengths, colors, and route types", () => {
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
  const routes = [route("ab", a, b), route("ba", b, a), route("bc", b, c), route("de", d, e)];
  expect(() => new GameMap(routes)).toThrow(/connected/i);
});
