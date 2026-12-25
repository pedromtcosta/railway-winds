export type CityId = string;
export type RouteId = string;

export interface City {
  readonly id: CityId;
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
  /** An unordered pair of city IDs. Parallel routes have distinct route IDs. */
  readonly endpoints: readonly [CityId, CityId];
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
  readonly cities: readonly City[];
  readonly routes: readonly Route[];

  constructor(cities: readonly City[], routes: readonly Route[]) {
    this.cities = [...cities];
    this.routes = [...routes];
  }
}
