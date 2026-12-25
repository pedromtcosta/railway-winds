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

test("two routes cannot connect the same cities, even with different types and IDs", () => {
  const ferry: Route = {
    id: "ferry",
    endpoints: [{ name: "A" }, { name: "B" }],
    length: 2,
    type: "ferry",
    color: "grey",
    requiredLocomotives: 1,
  };
  expect(() => new GameMap([route("ab", a, b), ferry])).toThrow(/duplicate route/i);
});

test("reversing the endpoints still duplicates the connection", () => {
  const routes = [route("ab", a, b), route("bc", b, c), route("ba", b, a)];
  expect(() => new GameMap(routes)).toThrow(/duplicate route/i);
});

test("every city must be reachable from the first route", () => {
  const routes = [route("ab", a, b), route("bc", b, c), route("de", d, e)];
  expect(() => new GameMap(routes)).toThrow(/connected/i);
});
