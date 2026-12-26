import type { Card } from "./deck";
import type { RouteColor } from "./game-map";

/** One of the eight colors printed on train cards. */
export type TrainCardColor = Exclude<RouteColor, "grey">;

/** A uniquely identified colored card or wildcard locomotive. */
export type TrainCard = Card & (
  | {
      /** Identifies a card with a printed train color. */
      readonly type: "colored";
      /** Color matched against a route, station payment, or underground reveal. */
      readonly color: TrainCardColor;
    }
  | {
      /** Identifies a wildcard that can also satisfy a ferry's locomotive minimum. */
      readonly type: "locomotive";
    }
);

/** The printed train colors, in deck order. */
export const trainCardColors: readonly TrainCardColor[] = ["black", "blue", "green", "orange", "pink", "red", "white", "yellow"];

/** Create the Europe supply before shuffling, with twelve copies of each color and fourteen locomotives. */
export function createEuropeTrainCards(): TrainCard[] {
  const cards: TrainCard[] = [];
  for (const color of trainCardColors) {
    for (let copy = 1; copy <= 12; copy++) {
      cards.push({ id: `${color}-${copy}`, type: "colored", color });
    }
  }
  for (let copy = 1; copy <= 14; copy++) {
    cards.push({ id: `locomotive-${copy}`, type: "locomotive" });
  }
  return cards;
}
