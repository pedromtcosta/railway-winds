/** Unique identifier for one physical track on a map, including a particular parallel track. */
export type RouteId = string;

/** A junction identified by name across route endpoints and objectives. */
export interface City {
  /** Identifies the city across route endpoints on a map. */
  readonly name: string;
}

/** Printed track colors. Grey lets the claimant choose a single payment color. */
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

/** Map data shared by every kind of track. */
interface Connection {
  /** Stable key used to select this specific track when building a route. */
  readonly id: RouteId;
  /** An unordered pair of cities. Multiple routes can connect the same pair. */
  readonly endpoints: readonly [City, City];
  /** Number of track spaces on the map. */
  readonly length: number;
}

/** An undirected track whose type determines its payment and reveal rules. */
export type Route = Connection & (
  | {
      /** Marks a track paid for with its printed color and any wildcard locomotives. */
      readonly type: "regular";
      /** Required color for colored cards in the base payment. */
      readonly color: Exclude<RouteColor, "grey">;
    }
  | {
      /** Marks a track where the player chooses the payment color. */
      readonly type: "grey";
      /** Grey permits a single chosen color plus locomotives. */
      readonly color: "grey";
    }
  | {
      /** Marks a crossing that requires locomotives in the base payment. */
      readonly type: "ferry";
      /** Ferries accept any one color for the rest of the payment. */
      readonly color: "grey";
      /** Minimum number of locomotives included in the route's base cost. */
      readonly requiredLocomotives: number;
    }
  | {
      /** Marks a track that reveals up to three cards to determine a surcharge. */
      readonly type: "underground";
      /** Printed payment color, or grey to allow a color chosen by the player. */
      readonly color: RouteColor;
    }
);

/** The route variant used to select the applicable construction rules. */
export type RouteType = Route["type"];

/** Station limits and payment rules for a particular map. */
export interface StationRules {
  /** Cost in train cards for each successive station built by one player. */
  readonly costs: readonly number[];
  /** Whether all colored cards in a station payment must share one color. */
  readonly requireSameColor: boolean;
  /** Whether locomotives may contribute to the station cost. */
  readonly allowLocomotives: boolean;
}

/** Inventory, final-round trigger, and points awarded by this board. */
export interface EndgameRules {
  /** Train pieces each player receives at setup. */
  readonly startingTrains: number;
  /** End a turn with this many pieces or fewer to trigger one final turn per seat. */
  readonly finalRoundThreshold: number;
  /** Points for owning a track of each length. Unlisted lengths earn zero. */
  readonly routePoints: Readonly<Partial<Record<number, number>>>;
  /** Bonus shared equally by players tied for the longest positive trail. */
  readonly longestRoutePoints: number;
  /** Points per station piece a player never built. */
  readonly unusedStationPoints: number;
}

/** Default board rules, including the scoring schedule used on the Europe board. */
const defaultEndgame: EndgameRules = {
  startingTrains: 45, finalRoundThreshold: 2,
  routePoints: { 1: 1, 2: 2, 3: 4, 4: 7, 6: 15, 8: 21 },
  longestRoutePoints: 20, unusedStationPoints: 4,
};

/** Copy the scoring table and validate whole-piece inventories and point awards at map creation. */
function endgameRules(overrides?: Partial<EndgameRules>): EndgameRules {
  const rules = { ...defaultEndgame, ...overrides };
  for (const value of [rules.startingTrains, rules.finalRoundThreshold, rules.longestRoutePoints, rules.unusedStationPoints]) {
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError("Endgame settings must be non-negative integers.");
  }
  for (const [key, points] of Object.entries(rules.routePoints)) {
    const length = Number(key);
    if (!Number.isSafeInteger(length) || length < 1 || String(length) !== key ||
        points === undefined || !Number.isSafeInteger(points) || points < 0) {
      throw new RangeError("Route points need positive whole lengths and non-negative whole scores.");
    }
  }
  return Object.freeze({ ...rules, routePoints: Object.freeze({ ...rules.routePoints }) });
}

/** Rules that vary by board alongside its route layout. */
interface GameMapOptions {
  /** Maximum number of seats the board supports. Omit for an uncapped table. */
  readonly maxPlayers?: number;
  /** Target size of the face-up train card row. Defaults to zero. */
  readonly visibleTrainCardCount?: number;
  /** Number of visible locomotives that triggers a market reshuffle. Defaults to three for rows of at least three. */
  readonly locomotiveResetCount?: number;
  /** Point values identifying long objectives. A configured map deals one per player. */
  readonly longObjectivePoints?: readonly number[];
  /** Station payment schedule and restrictions. Omit to disable station building. */
  readonly stationRules?: StationRules;
  /** Override individual endgame settings. Supplying routePoints replaces the entire length table. */
  readonly endgame?: Partial<EndgameRules>;
}

/** A validated network of routes together with the rules specific to its board. */
export class GameMap {
  /** Maximum number of players who may start a game on this board. */
  readonly maxPlayers?: number;
  /** Every physical track on the board, including parallel tracks. */
  readonly routes: readonly Route[];
  /** Number of visible train cards to offer when the supply permits. */
  readonly visibleTrainCardCount: number;
  /** Number of visible locomotives that triggers a market reshuffle. Defaults to three for rows of at least three. */
  readonly locomotiveResetCount?: number;
  /** Point values identifying long objectives. A configured map deals one per player. */
  readonly longObjectivePoints: readonly number[];
  /** Station construction rules, if this board supports stations. */
  readonly stationRules?: StationRules;
  /** Validated train inventory and scoring rules for this map. */
  readonly endgame: EndgameRules;

  /** Copy the routes and board settings after checking connectivity, route costs, and configuration bounds. */
  constructor(routes: readonly Route[], {
    visibleTrainCardCount = 0, locomotiveResetCount = visibleTrainCardCount >= 3 ? 3 : undefined,
    longObjectivePoints = [], stationRules, endgame, maxPlayers,
  }: GameMapOptions = {}) {
    if (maxPlayers !== undefined && (!Number.isSafeInteger(maxPlayers) || maxPlayers < 1)) {
      throw new RangeError("The player limit must be a positive integer.");
    }
    this.maxPlayers = maxPlayers;
    if (!Number.isSafeInteger(visibleTrainCardCount) || visibleTrainCardCount < 0) {
      throw new RangeError("Visible train card count must be a non-negative integer.");
    }
    if (locomotiveResetCount !== undefined && (!Number.isSafeInteger(locomotiveResetCount) ||
        locomotiveResetCount < 1 || locomotiveResetCount > visibleTrainCardCount)) {
      throw new RangeError("The locomotive reset count must fit the visible row.");
    }
    this.locomotiveResetCount = locomotiveResetCount;
    this.longObjectivePoints = Object.freeze([...longObjectivePoints]);
    validateRoutes(routes);
    this.routes = [...routes];
    this.visibleTrainCardCount = visibleTrainCardCount;
    this.endgame = endgameRules(endgame);
    if (stationRules) {
      const costs = [...stationRules.costs];
      if (costs.some(cost => !Number.isSafeInteger(cost) || cost < 0)) {
        throw new RangeError("Station costs must be non-negative integers.");
      }
      this.stationRules = Object.freeze({ ...stationRules, costs: Object.freeze(costs) });
    }
  }

  /** Find a city by its exact name among the route endpoints. Returns undefined if the name is absent. */
  findCity(name: string): City | undefined {
    for (const route of this.routes) {
      const city = route.endpoints.find(endpoint => endpoint.name === name);
      if (city) return city;
    }
  }
}

/** Check unique track IDs, payable route lengths and ferry costs, and reachability of every endpoint. */
function validateRoutes(routes: readonly Route[]): void {
  if (routes.length === 0) return;

  const ids = new Set<RouteId>();
  const adjacency = new Map<string, Set<string>>();

  /** Get or create the set of neighboring city names used by the connectivity walk. */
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
