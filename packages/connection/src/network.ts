import type { GameOptions } from "@railway-winds/game-engine";
import { scoreStationTickets } from "@railway-winds/game-engine/scoring";
import { createGuestClient, hostTable, type GameMessages, type HostOptions, type ManualOffer as Offer,
  type ManualReply as Reply } from "@railway-winds/multiplayer";
import { parseAction, type GameAction } from "./actions";
import { boardMessage, readSnapshot, receiptMessage } from "./messages";
import { Table, type Board, type PlayerState, type Receipt } from "./table";

const wire = { channel: "railway-winds/2", offerType: "railway-offer-v1", replyType: "railway-reply-v1" } as const;
export type ManualOffer = Offer<typeof wire.offerType>;
export type ManualReply = Reply<typeof wire.replyType>;

export async function hostGame(options: HostOptions & { players: readonly string[]; gameOptions?: GameOptions }) {
  return hostTable(wire, new Table(options.players, options.gameOptions), options);
}

const messages: GameMessages<GameAction, Board, PlayerState, Receipt> = {
  readAction: parseAction, readSetup: value => boardMessage.parse(value),
  readView: readSnapshot, readReceipt: value => receiptMessage.parse(value),
};

/** Older hosts request station choices in a separate revision. Only this adapter knows that move. */
function legacyStationMove(board: Board, state: PlayerState) {
  if (state.phase !== "scoring" || !state.pendingStationPlayers.includes(state.playerId)) return;
  const routes = new Map(board.routes.map(route => [route.id, route]));
  const claims = state.claimedRoutes.map(({ playerId, routeId }) => ({ playerId, route: routes.get(routeId)! }));
  const { stationChoices } = scoreStationTickets({
    playerId: state.playerId, objectives: state.hand.objectives,
    stationCities: state.stations.filter(station => station.playerId === state.playerId).map(station => station.city.name),
  }, claims, 1_000_000);
  return { type: "chooseStationRoutes", choices: stationChoices };
}

export const { joinGame, acceptManualOffer } = createGuestClient(wire, messages, legacyStationMove);
export type GuestSeat = Awaited<Awaited<ReturnType<typeof acceptManualOffer>>["connected"]>;
