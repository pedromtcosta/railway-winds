import { expect, test } from "bun:test";
import { GameMap, type City, type Route } from "@railway-winds/game-engine";

test("parallel routes keep their own identity and track details", () => {
  const coast = "tidehaven";
  const hill = "high-tor";
  const endpoints = [coast, hill] as const;
  const cities: City[] = [
    { id: coast, name: "Tidehaven" },
    { id: hill, name: "High Tor" },
  ];
  const ferry: Route = {
    id: "bay",
    endpoints,
    length: 3,
    type: "ferry",
    color: "grey",
    requiredLocomotives: 1,
  };
  const tunnel: Route = { id: "ridge", endpoints, length: 4, type: "underground", color: "red" };
  const map = new GameMap(cities, [ferry, tunnel]);

  expect(map.cities).toEqual(cities);
  expect(map.routes).toEqual([ferry, tunnel]);
});
