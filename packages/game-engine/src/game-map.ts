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
  /** An unordered pair of cities. Routes sharing the pair have equal lengths and distinct colors. */
  readonly endpoints: readonly [City, City];
  /** Number of track spaces on the map. */
  readonly length: number;
}

export type Route = Connection & (
  | { readonly type: "regular"; readonly color: Exclude<RouteColor, "grey"> }
  | { readonly type: "grey"; readonly color: "grey" }
  | {
      readonly type: "ferry";
      readonly color: RouteColor;
      readonly requiredLocomotives: number;
    }
  | { readonly type: "underground"; readonly color: RouteColor }
);

export type RouteType = Route["type"];

export class GameMap {
  readonly routes: readonly Route[];

  constructor(routes: readonly Route[]) {
    validateRoutes(routes);
    this.routes = [...routes];
  }
}

function validateRoutes(routes: readonly Route[]): void {
  if (routes.length === 0) return;

  type Neighbors = Map<string, { length: number; colors: Set<RouteColor> }>;
  const adjacency = new Map<string, Neighbors>();

  function neighborsOf(city: string): Neighbors {
    let neighbors = adjacency.get(city);
    if (!neighbors) {
      neighbors = new Map();
      adjacency.set(city, neighbors);
    }
    return neighbors;
  }

  for (const { endpoints: [from, to], length, color } of routes) {
    const neighbors = neighborsOf(from.name);
    const existing = neighbors.get(to.name);
    if (existing) {
      if (existing.length !== length) {
        throw new Error(`Routes between "${from.name}" and "${to.name}" must have the same length.`);
      }
      if (existing.colors.has(color)) {
        throw new Error(`Routes between "${from.name}" and "${to.name}" must have different colors.`);
      }
      existing.colors.add(color);
    } else {
      const connection = { length, colors: new Set([color]) };
      neighbors.set(to.name, connection);
      neighborsOf(to.name).set(from.name, connection);
    }
  }

  const reachable = new Set([routes[0].endpoints[0].name]);
  // Set iteration also visits cities added during the walk.
  for (const city of reachable) {
    for (const neighbor of neighborsOf(city).keys()) {
      reachable.add(neighbor);
    }
  }
  if (reachable.size !== adjacency.size) {
    throw new Error("All cities on the map must be connected.");
  }
}
