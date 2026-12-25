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

test("parallel routes can share a length across colors, types, and endpoint orders", () => {
  const grey = route("grey", a, b);
  const blue: Route = {
    ...route("blue", { name: "B" }, { name: "A" }),
    type: "ferry",
    color: "blue",
    requiredLocomotives: 1,
  };
  const red: Route = { ...route("red", a, b), type: "underground", color: "red" };
  const routes = [grey, route("bc", b, c), blue, red];
  expect(new GameMap(routes).routes).toEqual(routes);
});

test("parallel routes with different colors must still have the same length", () => {
  const longer: Route = { ...route("long", b, a), length: 2, type: "regular", color: "green" };
  expect(() => new GameMap([route("short", a, b), longer])).toThrow(/same length/i);
});

test("a color cannot be reused on a city pair, even in reverse and across types", () => {
  const blue: Route = { ...route("blue", a, b), type: "regular", color: "blue" };
  const red: Route = { ...route("red", b, a), type: "regular", color: "red" };
  const blueTunnel: Route = {
    ...route("blue-tunnel", { name: "B" }, { name: "A" }),
    type: "underground",
    color: "blue",
  };
  expect(() => new GameMap([blue, red, blueTunnel])).toThrow(/different colors/i);
});

test("every city must be reachable from the first route", () => {
  const routes = [route("ab", a, b), route("bc", b, c), route("de", d, e)];
  expect(() => new GameMap(routes)).toThrow(/connected/i);
});
