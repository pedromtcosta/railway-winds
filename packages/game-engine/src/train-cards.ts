import type { Card } from "./deck";
import type { RouteColor } from "./game-map";

export type TrainCardColor = Exclude<RouteColor, "grey">;

export type TrainCard = Card & (
  | { readonly type: "colored"; readonly color: TrainCardColor }
  | { readonly type: "locomotive" }
);

export function createEuropeTrainCards(): TrainCard[] {
  const colors: readonly TrainCardColor[] = ["black", "blue", "green", "orange", "pink", "red", "white", "yellow"];
  const cards: TrainCard[] = [];
  for (const color of colors) {
    for (let copy = 1; copy <= 12; copy++) {
      cards.push({ id: `${color}-${copy}`, type: "colored", color });
    }
  }
  for (let copy = 1; copy <= 14; copy++) {
    cards.push({ id: `locomotive-${copy}`, type: "locomotive" });
  }
  return cards;
}
