import type { Route } from "./game-map";
import type { TrainCard, TrainCardColor } from "./train-cards";

export interface RouteClaim {
  readonly playerId: string;
  readonly route: Route;
}

export type ClaimColor = TrainCardColor | "locomotive";

export interface RouteBuildDetails extends RouteClaim {
  readonly color: ClaimColor;
  readonly baseCards: readonly TrainCard[];
  readonly revealed: readonly TrainCard[];
  readonly extraCost: number;
}

export interface RouteBuildResult extends RouteBuildDetails {
  readonly status: "built" | "payment-required" | "unaffordable" | "declined";
}

export function checkRouteAvailable(route: Route, playerId: string, claims: readonly RouteClaim[]): void {
  if (claims.some(claim => claim.route.id === route.id)) throw new Error("This route is already claimed.");
  const [from, to] = route.endpoints;
  const ownsParallel = claims.some(claim => {
    if (claim.playerId !== playerId) return false;
    const [a, b] = claim.route.endpoints;
    return (a.name === from.name && b.name === to.name) || (a.name === to.name && b.name === from.name);
  });
  if (ownsParallel) throw new Error("You already own a parallel route between these cities.");
}

export function matchesClaim(card: TrainCard, color: ClaimColor): boolean {
  return card.type === "locomotive" || card.color === color;
}

export function checkBasePayment(route: Route, paid: readonly TrainCard[]): ClaimColor {
  if (paid.length !== route.length) throw new Error("Pay one train card per route space.");
  const colored = paid.filter(card => card.type === "colored");
  const paymentColor = colored[0]?.color ?? "locomotive";
  const requiredColor = route.color === "grey" ? paymentColor : route.color;
  if (colored.some(card => card.color !== requiredColor)) throw new Error("Train cards must match the claimed color.");
  if (route.type === "ferry" && paid.length - colored.length < route.requiredLocomotives) {
    throw new Error("The ferry payment needs more locomotives.");
  }
  return paymentColor;
}
