import { expect, test } from "bun:test";
import { GameMap, type City, type Route } from "@railway-winds/game-engine";

test("parallel routes keep their own identity and track details", () => {
  const coast: City = { id: "tidehaven", name: "Tidehaven" };
  const hill: City = { id: "high-tor", name: "High Tor" };
  const endpoints = [coast, hill] as const;
  const ferry: Route = {
    id: "bay",
    endpoints,
    length: 3,
    type: "ferry",
    color: "grey",
    requiredLocomotives: 1,
  };
  const tunnel: Route = { id: "ridge", endpoints, length: 4, type: "underground", color: "red" };
  const map = new GameMap([coast, hill], [ferry, tunnel]);

  expect(map.routes).toEqual([ferry, tunnel]);
  for (const route of map.routes) {
    expect(route.endpoints[0]).toBe(map.cities[0]);
    expect(route.endpoints[1]).toBe(map.cities[1]);
  }
});
