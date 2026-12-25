import { expect } from "bun:test";
import {
  type Game, type ObjectiveCard, type Route, type StationChoice, type TrainCard, type TrainCardColor,
} from "@railway-winds/game-engine";
import { europeMap } from "@railway-winds/game-engine/maps";

/** A repeatable source of shuffle indices for games using the ordinary Europe decks. */
export function seededShuffle(seed: number) {
  return (upper: number) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor(seed / 0x100000000 * upper);
  };
}

/** Return a hand selection in the format accepted by the public game actions. */
export function ids(cards: readonly { readonly id: string }[]): string[] {
  return cards.map(card => card.id);
}

/** Check every exposed physical card and account for both hidden piles after a turn. */
export function checkSupplies(game: Game): void {
  const hands = game.playerIds.map(id => game.hand(id));
  const trains = [...game.visibleTrainCards, ...hands.flatMap(hand => hand.trainCards)];
  const tickets = hands.flatMap(hand => [...hand.objectives, ...hand.offeredObjectives]);
  expect(new Set(ids(trains)).size).toBe(trains.length);
  expect(new Set(ids(tickets)).size).toBe(tickets.length);
  expect(trains.length + game.trainDeck.drawCount + game.trainDeck.discardCount).toBe(110);
  expect(tickets.length + game.objectiveDeck.drawCount + game.objectiveDeck.discardCount).toBe(46);
  expect(game.visibleTrainCards.length).toBeLessThanOrEqual(5);
  expect(game.visibleTrainCards.filter(card => card.type === "locomotive").length).toBeLessThan(3);
}

/** Read the ticket connection directly from the final tracks, following city names in either direction. */
function ticketConnected(ticket: ObjectiveCard, tracks: readonly Route[]): boolean {
  const [from, to] = ticket.endpoints;
  const seen = new Set([from.name]);
  for (const city of seen) {
    for (const { endpoints: [a, b] } of tracks) {
      if (a.name === city) seen.add(b.name);
      if (b.name === city) seen.add(a.name);
    }
  }
  return seen.has(to.name);
}

/** Independently count trail spaces by trying each owned track in both directions as the first step. */
function longestTrail(tracks: readonly Route[]): number {
  /** Continue from the last city using only tracks still in the list. */
  function extend(city: string, remaining: readonly Route[]): number {
    let longest = 0;
    for (const route of remaining) {
      const [a, b] = route.endpoints;
      if (a.name !== city && b.name !== city) continue;
      const other = a.name === city ? b.name : a.name;
      longest = Math.max(longest, route.length + extend(other, remaining.filter(track => track !== route)));
    }
    return longest;
  }
  return Math.max(0, ...tracks.map(route => {
    const rest = tracks.filter(track => track !== route);
    const [a, b] = route.endpoints;
    return route.length + Math.max(extend(a.name, rest), extend(b.name, rest));
  }));
}

/** Check the published score sheet against the final pieces, tickets, and the players' actual station decisions. */
export function checkFinalScores(game: Game, choices: ReadonlyMap<string, readonly StationChoice[]> = new Map()): void {
  expect(game.map).toBe(europeMap);
  expect(game.phase).toBe("finished");
  expect(game.finalTurnsRemaining).toBe(0);
  expect(game.currentPlayerId).toBeUndefined();
  expect(game.pendingStationPlayers).toEqual([]);
  checkSupplies(game);
  checkEuropeScoreSheet(game, choices);
  expect(() => game.drawTrainCard(game.playerIds[0])).toThrow();
}

/** Recompute each score from the final tracks, hands, and station decisions, including on networked tables. */
export function checkEuropeScoreSheet(
  game: Pick<Game, "playerIds" | "claimedRoutes" | "stations" | "scores" | "hand" | "trainsRemaining" | "result">,
  choices: ReadonlyMap<string, readonly StationChoice[]>,
): void {
  const trackIds = game.claimedRoutes.map(claim => claim.route.id);
  expect(new Set(trackIds).size).toBe(trackIds.length);
  expect(new Set(game.stations.map(station => station.city.name)).size).toBe(game.stations.length);
  const scores = game.scores!;
  expect(scores.map(score => score.playerId)).toEqual([...game.playerIds]);
  const owned = game.playerIds.map(id => game.claimedRoutes.filter(claim => claim.playerId === id).map(claim => claim.route));
  const lengths = owned.map(longestTrail);
  const longest = Math.max(...lengths);
  const tied = lengths.filter(length => length === longest).length;
  const pointsByLength: Record<number, number> = { 1: 1, 2: 2, 3: 4, 4: 7, 6: 15, 8: 21 };
  for (const [index, player] of game.playerIds.entries()) {
    const loans = choices.get(player) ?? [];
    const borrowed = loans.map(loan => {
      const claim = game.claimedRoutes.find(claim => claim.route.id === loan.routeId)!;
      expect(claim.playerId).not.toBe(player);
      expect(claim.route.endpoints.map(city => city.name)).toContain(loan.cityName);
      expect(game.stations.some(station => station.playerId === player && station.city.name === loan.cityName)).toBe(true);
      return claim.route;
    });
    const network = [...owned[index], ...borrowed];
    const tickets = game.hand(player).objectives.map(objective => {
      const completed = ticketConnected(objective, network);
      return { objective, completed, points: completed ? objective.points : -objective.points };
    });
    const unused = 3 - game.stations.filter(station => station.playerId === player).length;
    const objectivePoints = tickets.reduce((sum, ticket) => sum + ticket.points, 0);
    const routePoints = owned[index].reduce((sum, route) => sum + pointsByLength[route.length], 0);
    const bonus = longest > 0 && lengths[index] === longest ? 20 / tied : 0;
    expect(game.trainsRemaining(player)).toBe(45 - owned[index].reduce((sum, route) => sum + route.length, 0));
    expect(scores[index]).toEqual({
      playerId: player, objectives: tickets, objectivePoints, routePoints, stationChoices: loans,
      longestRouteLength: lengths[index], longestRoutePoints: bonus,
      unusedStations: unused, unusedStationPoints: unused * 4, total: routePoints + objectivePoints + unused * 4 + bonus,
    });
  }
  const high = Math.max(...scores.map(score => score.total));
  const tiedScores = scores.filter(score => score.total === high);
  const ticketCounts = tiedScores.map(score => score.objectives.filter(ticket => ticket.completed).length);
  const finalists = tiedScores.filter((_, index) => ticketCounts[index] === Math.max(...ticketCounts)).map(score => score.playerId);
  expect(game.result).toEqual({ status: finalists.length === 1 ? "winner" : "draw", playerIds: finalists });
}

/** Pick the most plentiful suit for a grey track and reserve the compulsory locomotives on a ferry. */
export function payment(hand: readonly TrainCard[], route: Route): TrainCard[] | undefined {
  const suits = new Map<TrainCardColor, TrainCard[]>();
  const wild = hand.filter(card => card.type === "locomotive");
  for (const card of hand) {
    if (card.type !== "colored") continue;
    const suit = suits.get(card.color);
    if (suit) suit.push(card);
    else suits.set(card.color, [card]);
  }
  const required = route.type === "ferry" ? route.requiredLocomotives : 0;
  if (wild.length < required) return;
  const suit = route.color === "grey"
    ? [...suits.values()].sort((a, b) => b.length - a.length)[0] ?? []
    : suits.get(route.color) ?? [];
  const base = suit.slice(0, route.length - required).concat(wild).slice(0, route.length);
  if (base.length === route.length) return base;
}

/** Buy face-up cards or draw blind. Re-read the row after the first pick so a replacement can be chosen. */
function takeTrains(game: Game, player: string, turn: number): void {
  for (let pick = 0; pick < 2; pick++) {
    const row = game.visibleTrainCards.filter(card => pick === 0 || card.type === "colored");
    const canDraw = game.trainDeck.drawCount + game.trainDeck.discardCount > 0;
    if (row.length > 0 && (!canDraw || (turn + pick) % 3 !== 0)) {
      game.purchaseTrainCard(player, row[(turn + pick) % row.length].id);
    } else {
      game.drawTrainCard(player);
    }
    if (game.trainCardPicksRemaining !== 1) break;
  }
}

/** Play one seat's planned action, preferring tracks it can actually pay for. */
function playTurn(game: Game, player: string, turn: number): void {
  if (game.canPass(player)) {
    game.passTurn(player);
    return;
  }
  const hand = game.hand(player).trainCards;
  const claims = game.claimedRoutes;
  if (turn % 17 === 6 && game.objectiveDeck.drawCount) {
    const offer = game.drawObjectives(player);
    game.keepObjectives(player, [offer[0].id]);
    return;
  }
  const stationCost = 1 + game.stations.filter(s => s.playerId === player).length;
  if (turn % 9 === 3 && stationCost <= 3) {
    const city = claims.filter(claim => claim.playerId !== player).flatMap(claim => claim.route.endpoints)
      .find(city => !game.stations.some(station => station.city.name === city.name));
    const stationCards = hand.filter(card => card.type === "locomotive" ||
      (hand[0]?.type === "colored" && card.color === hand[0].color));
    if (city && stationCards.length >= stationCost) {
      game.buildStation(player, city.name, ids(stationCards.slice(0, stationCost)));
      return;
    }
  }
  if (hand.length >= 6 || game.phase === "final-round") {
    const routes = game.map.routes;
    const pieces = game.trainsRemaining(player);
    const offset = turn * 17 % routes.length;
    const candidates = [...routes.slice(offset), ...routes.slice(0, offset)].sort((a, b) => b.length - a.length);
    for (const route of candidates) {
      if (route.length > pieces || claims.some(claim => claim.route.id === route.id ||
        (claim.playerId === player && claim.route.endpoints.every(city => route.endpoints.includes(city))))) continue;
      const base = payment(hand, route);
      if (!base) continue;
      const attempt = game.buildRoute(player, route.id, ids(base));
      if (attempt.status === "payment-required") {
        const extra = hand.filter(card => !base.includes(card) && (card.type === "locomotive" || card.color === attempt.color));
        game.resolveUnderground(player, turn % 5 === 0 ? null : ids(extra.slice(0, attempt.extraCost)));
      }
      return;
    }
  }
  takeTrains(game, player, turn);
}

/** Finish a game from its current turn, optionally skipping station loans to compare final ticket outcomes. */
export function playToCompletion(game: Game, useStation = (_player: string, _choice: StationChoice) => true): void {
  expect(game.map).toBe(europeMap);
  expect(game.phase).toBe("turns");
  let trigger: string | undefined;
  const lastTurns: string[] = [];
  for (let turn = 0; turn < 600 && game.currentPlayerId !== undefined; turn++) {
    const player = game.currentPlayerId;
    const next = game.playerIds[(game.playerIds.indexOf(player) + 1) % game.playerIds.length];
    if (trigger !== undefined) lastTurns.push(player);
    playTurn(game, player, turn);
    if (trigger === undefined && game.trainsRemaining(player) <= 2) trigger = player;
    if (trigger !== undefined) expect(game.finalTurnsRemaining).toBe(game.playerIds.length - lastTurns.length);
    else expect(game.phase).toBe("turns");
    if (game.currentPlayerId !== undefined) expect(game.currentPlayerId).toBe(next);
    checkSupplies(game);
  }
  expect(trigger).toBeDefined();
  const start = game.playerIds.indexOf(trigger!) + 1;
  expect(lastTurns).toEqual([...game.playerIds.slice(start), ...game.playerIds.slice(0, start)]);
  const decisions = new Map<string, StationChoice[]>();
  for (const player of game.pendingStationPlayers) {
    const selected = new Map<string, StationChoice>();
    for (const option of game.stationRouteOptions(player)) selected.set(option.cityName, option);
    const loans = [...selected.values()].filter(choice => useStation(player, choice));
    decisions.set(player, loans);
    game.chooseStationRoutes(player, loans);
  }
  checkFinalScores(game, decisions);
}
