import { City } from "./game-map";

export type Objective = {
  readonly endpoints: readonly [City, City];
  readonly points: number;
}