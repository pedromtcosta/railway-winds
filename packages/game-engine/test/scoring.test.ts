import { expect, test } from "bun:test";
import { GameMap, type Route } from "@railway-winds/game-engine";
import { europeMap } from "@railway-winds/game-engine/maps";
import { longestRouteLength, scoreGame, type ScoringPlayer } from "../src/scoring";

/** Make one track with fresh city objects so connectivity depends on names. */
function track(id: string, from: string, to: string, length: number): Route {
  return { id, endpoints: [{ name: from }, { name: to }], type: "grey", color: "grey", length };
}

/** Create a scoring seat with no objectives or station loans. */
function seat(playerId: string): ScoringPlayer {
  return { playerId, objectives: [], stationCities: [] };
}

test("a fork counts its two longest arms and a disconnected network competes separately", () => {
  // Joining the 4- and 6-space arms beats both the third arm and the isolated 8-space track.
  const routes = [track("ab", "A", "B", 4), track("bc", "B", "C", 1), track("bd", "D", "B", 6)];
  expect(longestRouteLength(routes)).toBe(10);
  expect(longestRouteLength([...routes, track("xy", "X", "Y", 8)])).toBe(10);
  expect(longestRouteLength([...routes, track("xy", "X", "Y", 8), track("yz", "Y", "Z", 4)])).toBe(12);
});

test("a trail can revisit its starting city and continue, but cannot retrace a branch", () => {
  // Walk a triangle (6), then another loop through A (5), between the two longest dead ends (4 and 3).
  const loops = [
    track("ab", "A", "B", 1), track("bc", "B", "C", 2), track("ca", "C", "A", 3),
    track("ad", "A", "D", 2), track("de", "D", "E", 2), track("ea", "E", "A", 1),
  ];
  expect(longestRouteLength(loops)).toBe(11);
  const arms = [track("xa", "X", "A", 4), track("ya", "Y", "A", 3), track("za", "Z", "A", 1)];
  expect(longestRouteLength([...loops, ...arms])).toBe(18);
  expect(longestRouteLength([...arms, ...loops].reverse())).toBe(18);
});

test("an empty network, a single track and distinct physical tracks between two cities", () => {
  // Crossing A–B and returning on a different physical track uses each track exactly once.
  const outward = track("first", "A", "B", 2);
  expect(longestRouteLength([])).toBe(0);
  expect(longestRouteLength([outward])).toBe(2);
  expect(longestRouteLength([outward, track("return", "B", "A", 3)])).toBe(5);
});

test("interconnected loops can all count between two dead ends", () => {
  // The nine junctions have 36 tracks between them. A trail can take all 36 plus two of the three spurs.
  const routes: Route[] = [];
  for (let a = 0; a < 9; a++) {
    for (let b = 0; b < a; b++) routes.push(track(`link-${a}-${b}`, String(a), String(b), 1));
  }
  for (const end of ["X", "Y", "Z"]) routes.push(track(end, "0", end, 2));
  expect(longestRouteLength(routes)).toBe(40);
});

test("the Europe length table scores all six lengths separately from the longest-route award", () => {
  // A chain using each priced length exactly once covers 24 spaces and earns 50 connection points.
  const lengths = [1, 2, 3, 4, 6, 8];
  const points = [1, 2, 4, 7, 15, 21];
  const claims = lengths.map((length, i) => ({ playerId: "ana", route: track(String(i), String(i), String(i + 1), length) }));
  for (const [i, claim] of claims.entries()) {
    expect(scoreGame(europeMap, [claim], [seat("ana")])[0].routePoints).toBe(points[i]);
  }
  expect(scoreGame(europeMap, claims, [seat("ana")])[0]).toMatchObject({
    routePoints: 50, longestRouteLength: 24, longestRoutePoints: 20, unusedStations: 3, unusedStationPoints: 12, total: 82,
  });
});

test("tied leaders split one bonus equally and a zero-length network earns no share", () => {
  // Three players own two spaces apiece, on either one or two tracks. A fourth owns one space.
  const map = new GameMap([]);
  const seats = ["a", "b", "c", "d"].map(seat);
  const scores = scoreGame(map, [
    { playerId: "a", route: track("ab", "A", "B", 2) },
    { playerId: "b", route: track("bc", "B", "C", 1) }, { playerId: "b", route: track("cd", "C", "D", 1) },
    { playerId: "c", route: track("de", "D", "E", 2) }, { playerId: "d", route: track("ef", "E", "F", 1) },
  ], seats);
  expect(scores.map(score => score.longestRoutePoints)).toEqual([20 / 3, 20 / 3, 20 / 3, 0]);
  expect(scoreGame(map, [], seats).map(score => score.total)).toEqual([0, 0, 0, 0]);
});

test("boards can set their own piece counts and awards, including zero", () => {
  // Give a five-space track a custom price and replace the default table. Later edits to the input have no effect.
  const routePoints = { 5: 19 };
  const map = new GameMap([], { endgame: {
    startingTrains: 12, finalRoundThreshold: 3, routePoints, longestRoutePoints: 0, unusedStationPoints: 0,
  } });
  routePoints[5] = 0;
  const scores = scoreGame(map, [
    { playerId: "ana", route: track("ab", "A", "B", 5) }, { playerId: "ana", route: track("bc", "B", "C", 1) },
  ], [seat("ana")]);
  expect(scores[0]).toMatchObject({ longestRouteLength: 6, routePoints: 19, longestRoutePoints: 0, total: 19 });
  expect(map.endgame).toMatchObject({ startingTrains: 12, finalRoundThreshold: 3, routePoints: { 5: 19 } });
  expect(europeMap.endgame).toMatchObject({ startingTrains: 45, finalRoundThreshold: 2, unusedStationPoints: 4 });
});

test.each([
  { value: 7, expectedTrack: "ab", completed: 1, points: 1 },
  { value: 6, expectedTrack: "ac", completed: 2, points: 0 },
])("stations maximize ticket points and break a points tie by completed tickets ($value)", scenario => {
  // A single station can reach B or C. The two tickets to C are worth six points together.
  const ab = track("ab", "A", "B", 1), ac = track("ac", "A", "C", 1);
  const objectives = [
    { id: "big", endpoints: ab.endpoints, points: scenario.value },
    { id: "small-1", endpoints: ac.endpoints, points: 2 }, { id: "small-2", endpoints: ac.endpoints, points: 4 },
  ];
  const [score] = scoreGame(europeMap, [ab, ac].map(route => ({ route, playerId: "ben" })), [
    { playerId: "ana", objectives, stationCities: ["A"] },
  ]);
  expect(score.stationChoices).toEqual([{ cityName: "A", routeId: scenario.expectedTrack }]);
  expect(score.objectivePoints).toBe(scenario.points);
  expect(score.objectives.filter(ticket => ticket.completed)).toHaveLength(scenario.completed);
});

test("a station cannot borrow a connecting track at a different city or an unclaimed track at its own", () => {
  // Ana owns A–B. A–X is free, and Ben's B–X meets her railway one city away from her station.
  const ab = track("ab", "A", "B", 1), ax = track("ax", "A", "X", 1), bx = track("bx", "B", "X", 1);
  const map = new GameMap([ab, ax, bx], { stationRules: europeMap.stationRules });
  const [score] = scoreGame(map, [{ playerId: "ana", route: ab }, { playerId: "ben", route: bx }], [{
    playerId: "ana", stationCities: ["A"], objectives: [{ id: "ticket", endpoints: ax.endpoints, points: 5 }],
  }]);
  expect(score).toMatchObject({ stationChoices: [], objectivePoints: -5 });
});

test("equally good paths use the fewest loans and choose a consistent physical track", () => {
  // A–B–C takes two loans. Either parallel A–C track alone completes the same ticket.
  const ab = track("ab", "A", "B", 1), bc = track("bc", "B", "C", 1);
  const ac = track("ac", "A", "C", 1), parallel = track("ac-2", "C", "A", 1);
  const claims = [ab, bc, parallel, ac].map(route => ({ route, playerId: route === parallel ? "cy" : "ben" }));
  const [score] = scoreGame(europeMap, claims, [{
    playerId: "ana", stationCities: ["A", "B", "C"], objectives: [{ id: "ticket", endpoints: ac.endpoints, points: 5 }],
  }]);
  expect(score.stationChoices).toEqual([{ cityName: "A", routeId: "ac-2" }]);
  expect(score).toMatchObject({ objectivePoints: 5, unusedStationPoints: 0, routePoints: 0, longestRouteLength: 0 });
});

test("invalid piece counts and scoring table entries fail when constructing the board", () => {
  // Reject fractional pieces, invalid lengths, and invalid awards before any player can start a game.
  for (const endgame of [
    { startingTrains: 1.5 }, { finalRoundThreshold: -1 }, { longestRoutePoints: Infinity },
    { unusedStationPoints: -2 }, { routePoints: { 0: 0 } }, { routePoints: { 1: -1 } },
  ]) expect(() => new GameMap([], { endgame })).toThrow(RangeError);
});
