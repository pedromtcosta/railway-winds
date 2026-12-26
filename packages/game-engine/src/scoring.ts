import type { ObjectiveCard } from "./game";
import type { GameMap, Route, RouteId } from "./game-map";
import type { RouteClaim } from "./route-claim";

/** A built station and the opposing track it borrows for ticket scoring. */
export interface StationChoice {
  /** City occupied by the player's station. */
  readonly cityName: string;
  /** Opposing track incident to that city, available for all of the player's tickets. */
  readonly routeId: RouteId;
}

/** End-of-game inputs from one player's hand and station placements. */
export interface ScoringPlayer {
  /** Seat being scored. */
  readonly playerId: string;
  /** All tickets kept by this player. */
  readonly objectives: readonly ObjectiveCard[];
  /** Cities where this player built a station, in placement order. */
  readonly stationCities: readonly string[];
}

/** How one kept ticket contributes to its owner's final score. */
export interface ScoredObjective {
  /** Ticket from the player's final hand. */
  readonly objective: ObjectiveCard;
  /** Whether owned tracks and chosen station loans connect the two cities. */
  readonly completed: boolean;
  /** Signed ticket value. */
  readonly points: number;
}

/** Point breakdown for one seat after the last turn. */
export interface PlayerScore {
  /** Owner of this score. */
  readonly playerId: string;
  /** Results for the player's tickets, in hand order. */
  readonly objectives: readonly ScoredObjective[];
  /** Sum of the signed ticket values. */
  readonly objectivePoints: number;
  /** Points for each physical track the player built. */
  readonly routePoints: number;
  /** Length in train pieces of the longest continuous trail of owned tracks. */
  readonly longestRouteLength: number;
  /** Player's share of the longest-route award. */
  readonly longestRoutePoints: number;
  /** Station loans used to evaluate the tickets. */
  readonly stationChoices: readonly StationChoice[];
  /** Number of station pieces still in the player's supply. */
  readonly unusedStations: number;
  /** Points earned by those unbuilt stations. */
  readonly unusedStationPoints: number;
  /** Sum of ticket, track, longest-route, and station points. */
  readonly total: number;
}

/** One direction of travel along a physical track. */
interface Step {
  /** Name of the city reached by taking this direction. */
  readonly to: string;
  /** Track used by the step, with the same ID in either direction. */
  readonly route: Route;
}

/** Index an undirected network by city name so separate instances of the same city connect. */
function network(routes: readonly Route[]): Map<string, Step[]> {
  const graph = new Map<string, Step[]>();
  for (const route of routes) {
    const [a, b] = route.endpoints;
    for (const [from, to] of [[a.name, b.name], [b.name, a.name]]) {
      const steps = graph.get(from);
      if (steps) steps.push({ to, route });
      else graph.set(from, [{ to, route }]);
    }
  }
  return graph;
}

/** Find one connection using the fewest physical tracks. The supplied track order breaks ties. */
export function connectingTracks(routes: readonly Route[], from: string, to: string): RouteId[] {
  const graph = network(routes);
  const queue = [from], seen = new Set(queue);
  const previous = new Map<string, { city: string; id: RouteId }>();
  for (const city of queue) {
    if (city === to) {
      const path: RouteId[] = [];
      for (let step = previous.get(to); step; step = previous.get(step.city)) path.push(step.id);
      return path.reverse();
    }
    for (const step of graph.get(city) ?? []) {
      if (seen.has(step.to)) continue;
      seen.add(step.to);
      previous.set(step.to, { city, id: step.route.id });
      queue.push(step.to);
    }
  }
  return [];
}

/** Group cities joined by a path in this network, visiting each component once. */
function components(graph: ReadonlyMap<string, Step[]>): Set<string>[] {
  const groups: Set<string>[] = [];
  const seen = new Set<string>();
  for (const city of graph.keys()) {
    if (seen.has(city)) continue;
    const group = new Set([city]);
    for (const member of group) {
      seen.add(member);
      for (const { to } of graph.get(member)!) group.add(to);
    }
    groups.push(group);
  }
  return groups;
}

/** Find the longest trail in train pieces. Cities may repeat, but a track may be traversed only once. */
export function longestRouteLength(routes: readonly Route[]): number {
  const graph = network(routes);
  const used = new Set<RouteId>();
  let best = 0;

  /** Extend a trail through reachable unused tracks, abandoning branches that cannot improve the best length. */
  function walk(city: string, length: number): void {
    let remaining = 0;
    let oddExits = 0;
    let leafWeight = 0;
    let heaviestLeaf = 0;
    let shortest = Infinity;
    const reachable = new Set([city]);
    for (const member of reachable) {
      let degree = 0;
      let incidentWeight = 0;
      for (const { to, route } of graph.get(member)!) {
        if (used.has(route.id)) continue;
        reachable.add(to);
        degree++;
        incidentWeight += route.length;
        shortest = Math.min(shortest, route.length);
      }
      remaining += incidentWeight;
      if (member === city) continue;
      oddExits += degree % 2;
      if (degree === 1) {
        leafWeight += incidentWeight;
        heaviestLeaf = Math.max(heaviestLeaf, incidentWeight);
      }
    }
    remaining /= 2; // Each reachable track was counted in both directions.
    if (oddExits <= 1) {
      // An Euler trail starting here can use the entire remaining component.
      best = Math.max(best, length + remaining);
      return;
    }
    // Only the far endpoint may be another odd city. One omitted edge can fix at most two others.
    // Likewise, a trail starting here can reach at most one other dead end.
    const omitted = Math.max(Math.ceil((oddExits - 1) / 2) * shortest, leafWeight - heaviestLeaf);
    const upperBound = length + remaining - omitted;
    for (const { to, route } of graph.get(city)!) {
      if (best >= upperBound) return;
      if (used.has(route.id)) continue;
      used.add(route.id);
      walk(to, length + route.length);
      used.delete(route.id);
    }
  }

  // Try dead ends first. This often finds the best complete trail before exploring the junctions.
  const starts = [...graph.keys()].sort((a, b) => graph.get(a)!.length - graph.get(b)!.length);
  for (const city of starts) walk(city, 0);
  return best;
}

/** Score all kept tickets using one shared network of owned and borrowed tracks. */
function scoreTickets(objectives: readonly ObjectiveCard[], tracks: readonly Route[]) {
  const groups = components(network(tracks));
  const tickets = objectives.map(objective => {
    const [a, b] = objective.endpoints;
    const completed = a.name === b.name || groups.some(group => group.has(a.name) && group.has(b.name));
    return Object.freeze({ objective, completed, points: completed ? objective.points : -objective.points });
  });
  return {
    tickets, points: tickets.reduce((sum, ticket) => sum + ticket.points, 0),
    completed: tickets.filter(ticket => ticket.completed).length,
  };
}

/**
 * Choose one joint assignment for the hand. Ties favor more completed tickets, fewer loans, then placement and claim order.
 * @param maxWork - Optional search budget for callers evaluating a board received from a peer.
 */
export function scoreStationTickets(player: ScoringPlayer, claims: readonly RouteClaim[], maxWork = Infinity) {
  const owned = claims.filter(claim => claim.playerId === player.playerId).map(claim => claim.route);
  const opposing = network(claims.filter(claim => claim.playerId !== player.playerId).map(claim => claim.route));
  const stations = player.stationCities.filter(city => opposing.has(city));
  const borrowed: Route[] = [];
  const choices: StationChoice[] = [];
  let best = scoreTickets(player.objectives, owned);
  let bestChoices: StationChoice[] = [];

  // The host scores its own board without a limit. Guests answering older hosts can bound remote work.
  const workPerAssignment = 1 + claims.length + player.objectives.length;
  let remainingWork = maxWork;
  /** Each station can skip or borrow one incident track. Evaluate even combinations with no single useful loan. */
  function visit(index: number): void {
    remainingWork -= workPerAssignment;
    if (remainingWork < 0) throw new Error("Station scoring exceeds the work limit.");
    if (index === stations.length) {
      if (!choices.length) return;
      const candidate = scoreTickets(player.objectives, [...owned, ...borrowed]);
      const improvement = candidate.points - best.points || candidate.completed - best.completed || bestChoices.length - choices.length;
      if (improvement > 0) {
        best = candidate;
        bestChoices = [...choices];
      }
      return;
    }
    const cityName = stations[index];
    for (const { route } of opposing.get(cityName)!) {
      if (borrowed.includes(route)) continue;
      borrowed.push(route);
      choices.push({ cityName, routeId: route.id });
      visit(index + 1);
      choices.pop();
      borrowed.pop();
    }
    visit(index + 1);
  }

  if (best.completed < player.objectives.length) visit(0);
  return {
    objectives: Object.freeze(best.tickets), objectivePoints: best.points,
    stationChoices: Object.freeze(bestChoices.map(choice => Object.freeze(choice))),
  };
}

/** Score the final board using the best station assignments and divide the longest-route award once. */
export function scoreGame(map: GameMap, claims: readonly RouteClaim[], players: readonly ScoringPlayer[]): readonly PlayerScore[] {
  const scores = players.map(player => {
    const { playerId, stationCities } = player;
    const owned = claims.filter(claim => claim.playerId === playerId).map(claim => claim.route);
    const unusedStations = (map.stationRules?.costs.length ?? 0) - stationCities.length;
    return {
      playerId, ...scoreStationTickets(player, claims),
      routePoints: owned.reduce((sum, route) => sum + (map.endgame.routePoints[route.length] ?? 0), 0),
      longestRouteLength: longestRouteLength(owned),
      unusedStations, unusedStationPoints: unusedStations * map.endgame.unusedStationPoints,
    };
  });
  const longest = scores.reduce((length, score) => Math.max(length, score.longestRouteLength), 0);
  const leaders = scores.filter(score => score.longestRouteLength === longest && longest > 0);
  return Object.freeze(scores.map(score => {
    const longestRoutePoints = leaders.includes(score) ? map.endgame.longestRoutePoints / leaders.length : 0;
    const total = score.objectivePoints + score.routePoints + score.unusedStationPoints + longestRoutePoints;
    return Object.freeze({ ...score, longestRoutePoints, total });
  }));
}

/** Final outcome after breaking a points tie by the number of completed tickets. */
export interface GameResult {
  /** A sole winner or a draw between all remaining leaders. */
  readonly status: "winner" | "draw";
  /** Winning or tied player IDs, in the original seating order. */
  readonly playerIds: readonly string[];
}

/** Order the final standings by points, then completed tickets. Equal results share a rank. */
export function standings(scores: readonly PlayerScore[]) {
  const rows = scores.map(score => ({ score, completed: score.objectives.filter(ticket => ticket.completed).length, rank: 0 }));
  rows.sort((a, b) => b.score.total - a.score.total || b.completed - a.completed);
  for (const [index, row] of rows.entries()) {
    const prior = rows[index - 1];
    row.rank = prior?.score.total === row.score.total && prior.completed === row.completed ? prior.rank : index + 1;
  }
  return rows;
}

/** Seats sharing first place share the draw. */
export function determineResult(scores: readonly PlayerScore[]): GameResult {
  const playerIds = standings(scores).filter(row => row.rank === 1).map(row => row.score.playerId);
  return Object.freeze({ status: playerIds.length === 1 ? "winner" : "draw", playerIds: Object.freeze(playerIds) });
}
