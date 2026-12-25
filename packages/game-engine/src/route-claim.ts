import type { Route } from "./game-map";
import type { TrainCard, TrainCardColor } from "./train-cards";

/** The player and physical track associated with a claim. */
export interface RouteClaim {
  /** ID of the player claiming this track. */
  readonly playerId: string;
  /** The specific map route selected, including which of the parallel tracks it represents. */
  readonly route: Route;
}

/** Color used to match payments and tunnel reveals. An all-locomotive payment uses locomotive as its color. */
export type ClaimColor = TrainCardColor | "locomotive";

/** Details of a validated base payment and any cards revealed for an underground attempt. */
export interface RouteBuildDetails extends RouteClaim {
  /** Payment color established before revealing underground cards. */
  readonly color: ClaimColor;
  /** Cards selected for the route length. They stay in hand until the claim succeeds. */
  readonly baseCards: readonly TrainCard[];
  /** Cards turned over and discarded for the tunnel check, in draw order. Empty for above-ground tracks. */
  readonly revealed: readonly TrainCard[];
  /** Additional matching cards required by the reveal, beyond the route length. */
  readonly extraCost: number;
}

/** Outcome of attempting a claim or resolving its underground surcharge. */
export interface RouteBuildResult extends RouteBuildDetails {
  /** Only payment-required leaves the turn open. All other outcomes pass play to the next seat. */
  readonly status: "built" | "payment-required" | "unaffordable" | "declined";
}

/** Describe the reason for rejecting an occupied track or a second track for the same player between the same cities in either direction. */
export function routeUnavailable(route: Route, playerId: string, claims: readonly RouteClaim[]): string | undefined {
  if (claims.some(claim => claim.route.id === route.id)) return "This route is already claimed.";
  const [from, to] = route.endpoints;
  const ownsParallel = claims.some(claim => {
    if (claim.playerId !== playerId) return false;
    const [a, b] = claim.route.endpoints;
    return (a.name === from.name && b.name === to.name) || (a.name === to.name && b.name === from.name);
  });
  if (ownsParallel) return "You already own a parallel route between these cities.";
}

/** Test whether a card matches the payment color. A locomotive matches every claim, including locomotive-only claims. */
export function matchesClaim(card: TrainCard, color: ClaimColor): boolean {
  return card.type === "locomotive" || card.color === color;
}

/** Check the base payment's length, color, and ferry minimum. Return the color used for an underground reveal. */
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
