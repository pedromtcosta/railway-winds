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
  return { playerId, objectives: [], stationsBuilt: 0, stationChoices: [] };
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

test("invalid piece counts and scoring table entries fail when constructing the board", () => {
  // Reject fractional pieces, invalid lengths, and invalid awards before any player can start a game.
  for (const endgame of [
    { startingTrains: 1.5 }, { finalRoundThreshold: -1 }, { longestRoutePoints: Infinity },
    { unusedStationPoints: -2 }, { routePoints: { 0: 0 } }, { routePoints: { 1: -1 } },
  ]) expect(() => new GameMap([], { endgame })).toThrow(RangeError);
});
