import type { Game, RouteBuildResult, StationChoice } from "@railway-winds/game-engine";

/** The moves a seated player may submit to the host. The connection determines the actor. */
export type GameAction =
  | { type: "drawTrainCard" | "drawObjectives" | "passTurn" }
  | { type: "keepObjectives" | "replaceObjectives"; ids: string[] }
  | { type: "purchaseTrainCard"; cardId: string }
  | { type: "buildRoute"; routeId: string; cardIds: string[] }
  | { type: "buildStation"; cityName: string; cardIds: string[] }
  | { type: "resolveUnderground"; extraCardIds: string[] | null }
  | { type: "chooseStationRoutes"; choices: StationChoice[] };

/** Check an incoming JSON object before reading its fields. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Read a list of physical IDs from an incoming move. */
function ids(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(id => typeof id === "string");
}

/** Validate move arguments and return the canonical fields used to identify retries. */
export function parseAction(value: unknown): GameAction {
  if (!isRecord(value)) throw new Error("Invalid action.");
  const { type } = value;
  switch (type) {
    case "drawTrainCard": case "drawObjectives": case "passTurn":
      return { type };
    case "keepObjectives": case "replaceObjectives":
      if (ids(value.ids)) return { type, ids: value.ids };
      break;
    case "purchaseTrainCard":
      if (typeof value.cardId === "string") return { type, cardId: value.cardId };
      break;
    case "buildRoute":
      if (typeof value.routeId === "string" && ids(value.cardIds)) return { type, routeId: value.routeId, cardIds: value.cardIds };
      break;
    case "buildStation":
      if (typeof value.cityName === "string" && ids(value.cardIds)) return { type, cityName: value.cityName, cardIds: value.cardIds };
      break;
    case "resolveUnderground":
      if (value.extraCardIds === null || ids(value.extraCardIds)) return { type, extraCardIds: value.extraCardIds };
      break;
    case "chooseStationRoutes":
      if (Array.isArray(value.choices)) {
        const choices = value.choices.map(choice => {
          if (!isRecord(choice) || typeof choice.cityName !== "string" || typeof choice.routeId !== "string") {
            throw new Error("Invalid station choice.");
          }
          return { cityName: choice.cityName, routeId: choice.routeId };
        });
        return { type, choices };
      }
  }
  throw new Error("Unknown action or invalid arguments.");
}

/** Apply one validated command. Tunnel reveals and claim outcomes also go back to the claimant. */
export function applyAction(game: Game, actor: string, action: GameAction): RouteBuildResult | undefined {
  switch (action.type) {
    case "drawTrainCard": game.drawTrainCard(actor); break;
    case "drawObjectives": game.drawObjectives(actor); break;
    case "passTurn": game.passTurn(actor); break;
    case "replaceObjectives": game.replaceObjectives(actor, action.ids); break;
    case "keepObjectives": game.keepObjectives(actor, action.ids); break;
    case "purchaseTrainCard": game.purchaseTrainCard(actor, action.cardId); break;
    case "buildRoute": return game.buildRoute(actor, action.routeId, action.cardIds);
    case "buildStation": game.buildStation(actor, action.cityName, action.cardIds); break;
    case "resolveUnderground": return game.resolveUnderground(actor, action.extraCardIds);
    case "chooseStationRoutes": game.chooseStationRoutes(actor, action.choices); break;
  }
}
