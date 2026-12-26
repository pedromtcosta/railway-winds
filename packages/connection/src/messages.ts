import { z } from "zod";
import { profileName } from "./room";
import type { Board, PlayerState, Receipt } from "./table";

const count = z.int().nonnegative();
const id = z.string();
const color = z.enum(["black", "blue", "green", "orange", "pink", "red", "white", "yellow"]);
const city = z.object({ name: id });
const endpoints = z.tuple([city, city]);
const ticket = z.object({ id, endpoints, points: z.number() });
const card = z.discriminatedUnion("type", [
  z.object({ id, type: z.literal("colored"), color }),
  z.object({ id, type: z.literal("locomotive") }),
]);
const track = { id, endpoints, length: count };
const grey = z.literal("grey");
const route = z.discriminatedUnion("type", [
  z.object({ ...track, type: z.literal("regular"), color }),
  z.object({ ...track, type: grey, color: grey }),
  z.object({ ...track, type: z.literal("ferry"), color: grey, requiredLocomotives: count }),
  z.object({ ...track, type: z.literal("underground"), color: z.union([color, grey]) }),
]);

export const boardMessage = z.object({
  routes: route.array(), visibleTrainCardCount: count, locomotiveResetCount: count.optional(),
  maxPlayers: count.optional(), longObjectivePoints: z.number().array(),
  stationRules: z.object({ costs: count.array(), requireSameColor: z.boolean(), allowLocomotives: z.boolean() }).optional(),
  endgame: z.object({
    startingTrains: count, finalRoundThreshold: count, longestRoutePoints: count, unusedStationPoints: count,
    routePoints: z.record(z.string().regex(/^[1-9]\d*$/), count),
  }),
}) satisfies z.ZodType<Board>;

const pile = z.object({ drawCount: count, discardCount: count, lastShuffleHash: z.string() });
const stationChoice = z.object({ cityName: id, routeId: id });
const player = z.object({ id, trains: count, trainCards: count, objectives: count });
const claim = z.object({
  playerId: id, route, color: z.union([color, z.literal("locomotive")]), extraCost: count, revealed: card.array(),
});
const status = z.enum(["built", "payment-required", "unaffordable", "declined"]);
const pendingClaim = claim.extend({ baseCards: card.array() });
const score = z.object({
  playerId: id, stationChoices: stationChoice.array(), objectives: z.object({
    objective: ticket, completed: z.boolean(), points: z.number(),
  }).array(), objectivePoints: z.number(), routePoints: z.number(), longestRouteLength: count,
  longestRoutePoints: z.number(), unusedStations: count, unusedStationPoints: z.number(), total: z.number(),
});

export const receiptMessage = z.object({
  revision: count, route: pendingClaim.extend({ status }).optional(),
}) satisfies z.ZodType<Receipt>;

export const roomMessage = z.object({
  revision: count, members: z.object({
    id, displayName: z.string().transform(profileName), connected: z.boolean(), joins: count,
  }).array(),
});

const snapshot = z.object({
  playerId: id, revision: count, phase: z.enum(["opening", "turns", "final-round", "scoring", "finished"]),
  players: player.array().nonempty(), openingPlayerId: id.optional(), currentPlayerId: id.optional(),
  turnNumber: count.optional(), finalTurnsRemaining: count.optional(), trainCardPicksRemaining: count,
  canPass: z.boolean(), hand: z.object({ trainCards: card.array(), objectives: ticket.array(),
    offeredObjectives: ticket.array(), opening: z.enum(["dealt", "exchanged", "ready"]) }),
  trainDeck: pile, objectiveDeck: pile, visibleTrainCards: card.array(), discardedTrainCards: card.array(),
  stations: z.object({ playerId: id, city }).array(), claimedRoutes: z.object({ playerId: id, routeId: id }).array(),
  pendingStationPlayers: id.array(), stationOptions: stationChoice.array(), pendingUnderground: pendingClaim.optional(),
  tunnelReveal: claim.extend({ revision: count, status }).optional(), scores: score.array().optional(),
  result: z.object({ status: z.enum(["winner", "draw"]), playerIds: id.array().nonempty() }).optional(),
});

/** Restore optional engine fields omitted by JSON and reject states without a local seat. */
export function readSnapshot(value: unknown): PlayerState {
  const state = snapshot.parse(value);
  if (!state.players.some(p => p.id === state.playerId)) throw new Error("Missing local seat.");
  const { currentPlayerId, openingPlayerId, turnNumber, finalTurnsRemaining, pendingUnderground, tunnelReveal, scores, result } = state;
  return { ...state, currentPlayerId, openingPlayerId, turnNumber, finalTurnsRemaining, pendingUnderground, tunnelReveal, scores, result };
}
