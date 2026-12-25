export type RouteId = string;

export interface City {
  /** Identifies the city across route endpoints on a map. */
  readonly name: string;
}

export type RouteColor =
  | "black"
  | "blue"
  | "green"
  | "grey"
  | "orange"
  | "pink"
  | "red"
  | "white"
  | "yellow";

interface Connection {
  readonly id: RouteId;
  /** An unordered pair of cities. Multiple routes can connect the same pair. */
  readonly endpoints: readonly [City, City];
  /** Number of track spaces on the map. */
  readonly length: number;
}

export type Route = Connection & (
  | { readonly type: "regular"; readonly color: Exclude<RouteColor, "grey"> }
  | { readonly type: "grey"; readonly color: "grey" }
  | {
      readonly type: "ferry";
      readonly color: "grey"
      readonly requiredLocomotives: number;
    }
  | { readonly type: "underground"; readonly color: RouteColor }
);

export type RouteType = Route["type"];

interface GameMapOptions {
  readonly visibleTrainCardCount?: number;
}

export class GameMap {
  readonly routes: readonly Route[];
  readonly visibleTrainCardCount: number;

  constructor(routes: readonly Route[], { visibleTrainCardCount = 0 }: GameMapOptions = {}) {
    if (!Number.isSafeInteger(visibleTrainCardCount) || visibleTrainCardCount < 0) {
      throw new RangeError("Visible train card count must be a non-negative integer.");
    }
    validateConnectivity(routes);
    this.routes = [...routes];
    this.visibleTrainCardCount = visibleTrainCardCount;
  }
}

function validateConnectivity(routes: readonly Route[]): void {
  if (routes.length === 0) return;

  const adjacency = new Map<string, Set<string>>();

  function neighborsOf(city: string): Set<string> {
    let neighbors = adjacency.get(city);
    if (!neighbors) {
      neighbors = new Set();
      adjacency.set(city, neighbors);
    }
    return neighbors;
  }

  for (const { endpoints: [from, to] } of routes) {
    neighborsOf(from.name).add(to.name);
    neighborsOf(to.name).add(from.name);
  }

  const reachable = new Set([routes[0].endpoints[0].name]);
  // Set iteration also visits cities added during the walk.
  for (const city of reachable) {
    for (const neighbor of neighborsOf(city)) {
      reachable.add(neighbor);
    }
  }
  if (reachable.size !== adjacency.size) {
    throw new Error("All cities on the map must be connected.");
  }
}
