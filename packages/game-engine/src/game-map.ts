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

export interface StationRules {
  /** Cost in train cards for each successive station built by one player. */
  readonly costs: readonly number[];
  readonly requireSameColor: boolean;
  readonly allowLocomotives: boolean;
}

interface GameMapOptions {
  readonly visibleTrainCardCount?: number;
  readonly stationRules?: StationRules;
}

export class GameMap {
  readonly routes: readonly Route[];
  readonly visibleTrainCardCount: number;
  readonly stationRules?: StationRules;

  constructor(routes: readonly Route[], { visibleTrainCardCount = 0, stationRules }: GameMapOptions = {}) {
    if (!Number.isSafeInteger(visibleTrainCardCount) || visibleTrainCardCount < 0) {
      throw new RangeError("Visible train card count must be a non-negative integer.");
    }
    validateRoutes(routes);
    this.routes = [...routes];
    this.visibleTrainCardCount = visibleTrainCardCount;
    if (stationRules) {
      const costs = [...stationRules.costs];
      if (costs.some(cost => !Number.isSafeInteger(cost) || cost < 0)) {
        throw new RangeError("Station costs must be non-negative integers.");
      }
      this.stationRules = Object.freeze({ ...stationRules, costs: Object.freeze(costs) });
    }
  }

  findCity(name: string): City | undefined {
    for (const route of this.routes) {
      const city = route.endpoints.find(endpoint => endpoint.name === name);
      if (city) return city;
    }
  }
}

function validateRoutes(routes: readonly Route[]): void {
  if (routes.length === 0) return;

  const ids = new Set<RouteId>();
  const adjacency = new Map<string, Set<string>>();

  function neighborsOf(city: string): Set<string> {
    let neighbors = adjacency.get(city);
    if (!neighbors) {
      neighbors = new Set();
      adjacency.set(city, neighbors);
    }
    return neighbors;
  }

  for (const route of routes) {
    if (ids.has(route.id)) throw new Error("Each route on the map needs a unique ID.");
    ids.add(route.id);
    if (!Number.isSafeInteger(route.length) || route.length < 1) {
      throw new Error("Route lengths must be positive integers.");
    }
    if (route.type === "ferry") {
      const minimum = route.requiredLocomotives;
      if (!Number.isSafeInteger(minimum) || minimum < 1 || minimum > route.length) {
        throw new Error("The ferry locomotive minimum must be a whole number from one to the route length.");
      }
    }
    const [from, to] = route.endpoints;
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
