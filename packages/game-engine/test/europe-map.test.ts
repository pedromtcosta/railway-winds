import { expect, test } from "bun:test";
import { GameMap, type City } from "@railway-winds/game-engine";
import { europeMap } from "@railway-winds/game-engine/maps";
import { createRouteLink } from "../src/maps/route-link";

test("the Europe map exposes all four route types through the maps module", () => {
  // Read the board through the public maps export and collect the route kinds present in the data.
  expect(europeMap).toBeInstanceOf(GameMap);
  expect(new Set(europeMap.routes.map(route => route.type))).toEqual(
    new Set(["regular", "grey", "ferry", "underground"]),
  );
});

test("parallel track IDs are numbered per city pair, in either direction", () => {
  const cities = { a: { name: "A" }, b: { name: "B" }, c: { name: "C" } };
  const link = createRouteLink(cities);

  // Reversing city order shares the A–B counter. A–C and a new builder each start their own count.
  expect(link("b", "a", 2).id).toBe("a--b");
  expect(link("a", "c", 2).id).toBe("a--c");
  expect(link("a", "b", 4).id).toBe("a--b#2");
  expect(link("b", "a", 2).id).toBe("a--b#3");
  expect(createRouteLink(cities)("a", "b", 2).id).toBe("a--b");
});

test("routes have unique IDs and reuse the same city objects at junctions", () => {
  const ids = new Set(europeMap.routes.map(route => route.id));
  expect(ids.size).toBe(europeMap.routes.length);

  // Remember the first object seen for each city name and compare it with every later occurrence.
  const cities = new Map<string, City>();
  for (const { endpoints } of europeMap.routes) {
    for (const city of endpoints) {
      const existing = cities.get(city.name);
      if (existing) expect(city).toBe(existing);
      else cities.set(city.name, city);
    }
  }
});

test("routes have positive lengths and ferry costs fit within those lengths", () => {
  // Walk the configured tracks and check that every printed cost is payable in whole cards.
  for (const route of europeMap.routes) {
    expect(Number.isInteger(route.length)).toBe(true);
    expect(route.length).toBeGreaterThan(0);
    if (route.type === "ferry") {
      expect(Number.isInteger(route.requiredLocomotives)).toBe(true);
      expect(route.requiredLocomotives).toBeGreaterThanOrEqual(1);
      expect(route.requiredLocomotives).toBeLessThanOrEqual(route.length);
    }
  }
});
