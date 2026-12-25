import { expect, test } from "bun:test";
import { hostGame, joinGame, type GameAction, type PlayerState } from "@railway-winds/connection";
import type { StationChoice } from "@railway-winds/game-engine";
import { europeMap } from "@railway-winds/game-engine/maps";
import { checkEuropeScoreSheet, ids, payment, seededShuffle } from "../../game-engine/test/europe-playthrough";
import { localRelay, loopback, waitFor } from "./loopback";

type Host = Awaited<ReturnType<typeof hostGame>>;
type Guest = Awaited<ReturnType<typeof joinGame>>;
type Seat = Host | Guest;
type Play = (player: string, action: GameAction) => ReturnType<Guest["play"]>;

/** Fields that must agree across seats even while a player has a private choice pending. */
function publicView(state: PlayerState) {
  const { playerId, hand, canPass, stationOptions, pendingUnderground, ...shared } = state;
  return shared;
}

/** Check the broadcasts against each other and account for the two physical Europe decks. */
function checkViews(states: PlayerState[]) {
  const first = states[0];
  const shared = publicView(first);
  const trainIds = ids(first.visibleTrainCards);
  const objectiveIds: string[] = [];
  for (const state of states) {
    expect(publicView(state)).toEqual(shared);
    const player = first.players.find(player => player.id === state.playerId)!;
    expect(state.hand.trainCards).toHaveLength(player.trainCards);
    expect(state.hand.objectives).toHaveLength(player.objectives);
    trainIds.push(...ids(state.hand.trainCards));
    objectiveIds.push(...ids(state.hand.objectives), ...ids(state.hand.offeredObjectives));
  }
  expect(new Set(trainIds).size).toBe(trainIds.length);
  expect(new Set(objectiveIds).size).toBe(objectiveIds.length);
  expect(trainIds.length + first.trainDeck.drawCount + first.trainDeck.discardCount).toBe(110);
  expect(objectiveIds.length + first.objectiveDeck.drawCount + first.objectiveDeck.discardCount).toBe(46);
}

/** Play one complete turn using the acting seat's received board, hand, and legal choices. */
async function playTurn(seat: Seat, turn: number, play: Play) {
  const state = seat.state;
  const player = state.playerId;
  const hand = state.hand.trainCards;
  if (state.canPass) {
    await play(player, { type: "passTurn" });
    return;
  }
  if (turn < state.players.length && state.objectiveDeck.drawCount) {
    await play(player, { type: "drawObjectives" });
    const offer = seat.state.hand.offeredObjectives;
    expect(offer).toHaveLength(Math.min(3, state.objectiveDeck.drawCount));
    await play(player, { type: "keepObjectives", ids: [offer[0].id] });
    return;
  }
  const routes = new Map(seat.board.routes.map(route => [route.id, route]));
  const claims = state.claimedRoutes.map(claim => ({ player: claim.playerId, route: routes.get(claim.routeId)! }));
  // Put a station beside an opposing track so its owner has a real decision after the final round.
  if (hand.length && !state.stations.some(station => station.playerId === player)) {
    const city = claims.filter(claim => claim.player !== player).flatMap(claim => claim.route.endpoints)
      .find(city => !state.stations.some(station => station.city.name === city.name));
    if (city) {
      await play(player, { type: "buildStation", cityName: city.name, cardIds: [hand[0].id] });
      return;
    }
  }
  const pieces = state.players.find(seat => seat.id === player)!.trains;
  if (hand.length >= 6 || state.phase === "final-round") {
    const candidates = [...routes.values()].sort((a, b) => b.length - a.length);
    for (const route of candidates) {
      if (route.length > pieces || claims.some(claim => claim.route.id === route.id ||
        (claim.player === player && route.endpoints.every(city => claim.route.endpoints.some(end => end.name === city.name))))) continue;
      const cards = payment(hand, route);
      if (!cards) continue;
      const { route: attempt } = await play(player, { type: "buildRoute", routeId: route.id, cardIds: ids(cards) });
      if (!attempt) throw new Error("Missing route claim receipt.");
      expect(attempt.route.id).toBe(route.id);
      if (attempt.status === "payment-required") {
        expect(seat.state.pendingUnderground?.revealed).toEqual(attempt.revealed);
        const extra = hand.filter(card => !cards.includes(card) && (card.type === "locomotive" || card.color === attempt.color));
        const paid = await play(player, { type: "resolveUnderground", extraCardIds: ids(extra.slice(0, attempt.extraCost)) });
        expect(paid.route?.status).toBe("built");
      }
      return;
    }
  }
  // Read the new row after every pick. A visible locomotive or an empty supply can end the turn early.
  for (let pick = 0; pick < 2; pick++) {
    const view = seat.state;
    const row = view.visibleTrainCards.filter(card => pick === 0 || card.type === "colored");
    const canDraw = view.trainDeck.drawCount + view.trainDeck.discardCount > 0;
    if (row.length && ((turn + pick) % 3 !== 0 || !canDraw)) {
      await play(player, { type: "purchaseTrainCard", cardId: row[(turn + pick) % row.length].id });
    } else {
      await play(player, { type: "drawTrainCard" });
    }
    if (seat.state.trainCardPicksRemaining !== 1) break;
  }
}

test.each([
  { scenario: "two seats decline station loans", players: ["Ana", "Ben"], hostId: "Ben", seed: 7, borrow: false, resumeTunnel: false },
  { scenario: "three seats resume a tunnel claim", players: ["Ana", "Ben", "Cy"], hostId: "Ben", seed: 10, borrow: true, resumeTunnel: true },
  { scenario: "five seats borrow opposing tracks", players: ["Ana", "Ben", "Cy", "Dee", "Eli"], hostId: "Cy", seed: 73, borrow: true, resumeTunnel: false },
])("full Europe game over WebRTC: $scenario", async ({ players, hostId, seed, borrow, resumeTunnel }) => {
  const relay = localRelay();
  const seats = new Map<string, Seat>();
  try {
    // Only the host constructs a game. All other seats join with their own invitation over loopback.
    const host = await hostGame({ players, hostId, relayUrl: relay.url, peerOptions: loopback,
      gameOptions: { map: europeMap, randomIndex: seededShuffle(seed) } });
    seats.set(hostId, host);
    for (const [id, invite] of host.invites) seats.set(id, await joinGame(invite, loopback));
    const moves = new Set<GameAction["type"]>();
    /** Drive every move through its seat and wait for the same committed revision on every peer. */
    const play: Play = async (player, action) => {
      const revision = host.state.revision + 1;
      const receipt = await seats.get(player)!.play(action);
      expect(receipt.revision).toBe(revision);
      await waitFor(() => [...seats.values()].every(seat => seat.state.revision === revision));
      checkViews([...seats.values()].map(seat => seat.state));
      moves.add(action.type);
      return receipt;
    };

    expect(host.state.phase).toBe("opening");
    expect(host.state.visibleTrainCards).toHaveLength(5);
    expect(host.state.players.map(player => player.trains)).toEqual(players.map(() => 45));
    for (const [index, id] of players.entries()) {
      const seat = seats.get(id)!;
      expect(seat.state.playerId).toBe(id);
      expect(seat.board.routes).toEqual(europeMap.routes);
      expect(seat.state.openingPlayerId).toBe(id);
      const dealt = seat.state.hand.objectives;
      expect(dealt).toHaveLength(4);
      expect(dealt.filter(ticket => [20, 21].includes(ticket.points))).toHaveLength(1);
      if (index > 0) await play(id, { type: "replaceObjectives", ids: ids(dealt.slice(0, index)) });
      await play(id, { type: "keepObjectives", ids: ids(seat.state.hand.objectives.slice(0, 2)) });
    }

    let turn = 0;
    if (resumeTunnel) {
      // This deal gives Ana two red cards and a locomotive. The revealed locomotive costs her one extra red.
      const guest = seats.get("Ana")!;
      const attempt = await play("Ana", { type: "buildRoute", routeId: "barcelona--pamplona", cardIds: ["locomotive-8", "red-3"] });
      expect(attempt.route).toMatchObject({ status: "payment-required", extraCost: 1 });
      const pending = guest.state;
      expect(pending.pendingUnderground?.revealed).toEqual(attempt.route!.revealed);
      for (const [id, seat] of seats) if (id !== "Ana") expect(seat.state.pendingUnderground).toBeUndefined();
      await guest.close();
      const resumed = await joinGame(host.invites.get("Ana")!, loopback);
      seats.set("Ana", resumed);
      expect(resumed.state).toEqual(pending);
      await expect(resumed.play({ type: "resolveUnderground", extraCardIds: [] })).rejects.toThrow(/exact/i);
      expect(host.state.revision).toBe(attempt.revision);
      const paid = await play("Ana", { type: "resolveUnderground", extraCardIds: ["red-2"] });
      expect(paid.route?.status).toBe("built");
      expect(resumed.state.claimedRoutes).toEqual([{ playerId: "Ana", routeId: "barcelona--pamplona" }]);
      turn++;
    }
    // The player reaching two trains starts the countdown and takes the very last playing turn.
    let trigger: string | undefined;
    const finalTurns: string[] = [];
    for (; turn < 600 && host.state.currentPlayerId !== undefined; turn++) {
      const before = host.state;
      const id = before.currentPlayerId!;
      expect(id).toBe(players[turn % players.length]);
      if (before.phase === "final-round") finalTurns.push(id);
      await playTurn(seats.get(id)!, turn, play);
      const after = host.state;
      const remaining = after.players.find(player => player.id === id)!.trains;
      if (!trigger && remaining <= 2) trigger = id;
      expect(after.finalTurnsRemaining).toBe(trigger ? players.length - finalTurns.length : undefined);
    }
    expect(trigger).toBeDefined();
    const next = players.findIndex(id => id === trigger) + 1;
    expect(finalTurns).toEqual([...players.slice(next), ...players.slice(0, next)]);
    expect(host.state.phase).toBe("scoring");
    expect(host.state.scores).toBeUndefined();

    // Each owner decides from their own options. Test both declining loans and borrowing an opposing track.
    const decisions = new Map<string, StationChoice[]>();
    for (const id of host.state.pendingStationPlayers) {
      const options = seats.get(id)!.state.stationOptions;
      expect(options.length).toBeGreaterThan(0);
      const choices = borrow ? [options[0]] : [];
      await play(id, { type: "chooseStationRoutes", choices });
      decisions.set(id, choices);
    }
    const final = host.state;
    expect(final.phase).toBe("finished");
    expect(final.currentPlayerId).toBeUndefined();
    expect(final.pendingStationPlayers).toEqual([]);
    expect(final.scores).toHaveLength(players.length);
    // Independently recompute tickets, longest trails, bonuses, and winners from the synchronized board and private hands.
    const routes = new Map(host.board.routes.map(route => [route.id, route]));
    checkEuropeScoreSheet({
      playerIds: players, stations: final.stations, scores: final.scores, result: final.result,
      claimedRoutes: final.claimedRoutes.map(({ playerId, routeId }) => ({ playerId, route: routes.get(routeId)! })),
      trainsRemaining: id => final.players.find(player => player.id === id)!.trains,
      hand: id => seats.get(id)!.state.hand,
    }, decisions);
    for (const required of ["replaceObjectives", "keepObjectives", "drawObjectives", "buildStation", "buildRoute",
      "drawTrainCard", "purchaseTrainCard", "chooseStationRoutes"] as const) expect(moves.has(required)).toBe(true);
    await expect(seats.get(players[0])!.play({ type: "drawTrainCard" })).rejects.toThrow();
    expect(host.state.revision).toBe(final.revision);
  } finally {
    await Promise.all([...seats.values()].map(seat => seat.close()));
    await relay.close();
  }
}, 60_000);
