import { expect, test } from "bun:test";
import { europeMap } from "@railway-winds/game-engine/maps";
import { cities, coordinates, extent, project, type Point } from "../src/europe";
import { layTracks, slot } from "../src/tracks";
import { cartogram, type Anchor } from "../src/cartogram";
import { spaceSymbol } from "../src/board";

const tracks = layTracks(europeMap.routes);

test("every engine city has a distinct geographic position within the Europe board", () => {
  // A missing or stale coordinate makes the map diverge from the game.
  const names = new Set(europeMap.routes.flatMap(route => route.endpoints.map(city => city.name)));
  expect(new Set(Object.keys(coordinates))).toEqual(names);
  expect(new Set(cities.map(city => city.name))).toEqual(names);
  expect(new Set(cities.map(city => [city.x, city.y].join(","))).size).toBe(names.size);
  for (const city of cities) {
    expect(project(city.coordinates)).toEqual({ x: city.x, y: city.y });
    expect(city.x).toBeWithin(0, extent.width);
    expect(city.y).toBeWithin(0, extent.height);
  }
});

test("the engine supplies the track IDs and space counts, and every space has identical dimensions", () => {
  // Check the actual SVG glyph, including the different treatments for ferries and underground tracks.
  expect(new Set(tracks.map(track => track.route.id))).toEqual(new Set(europeMap.routes.map(route => route.id)));
  for (const { route, spaces } of tracks) {
    expect(spaces).toHaveLength(route.length);
    const rect = spaceSymbol(route.type, route.color).match(/<rect[^>]*>/)![0];
    expect(rect).toContain(`width="${slot.length}"`);
    expect(rect).toContain(`height="${slot.width}"`);
  }
});

/** Independently integrate the SVG quadratic's speed up to t with the midpoint rule. */
function arc(start: Point, control: Point, end: Point, t: number) {
  const steps = 512;
  let length = 0;
  for (let i = 0; i < steps; i++) {
    const position = t * (i + 0.5) / steps;
    length += Math.hypot(
      (1 - position) * (control.x - start.x) + position * (end.x - control.x),
      (1 - position) * (control.y - start.y) + position * (end.y - control.y),
    );
  }
  return 2 * t * length / steps;
}

test("spaces follow the curve at equal distance intervals, with equal clearance at both stations", () => {
  for (const { start, control, end, spaces } of tracks) {
    // The control lies on the chord's perpendicular bisector, so projecting each center onto the chord recovers t.
    const dx = end.x - start.x, dy = end.y - start.y;
    const centers = spaces.map(space => {
      const t = ((space.x - start.x) * dx + (space.y - start.y) * dy) / (dx * dx + dy * dy);
      const u = 1 - t;
      expect(space.x).toBeCloseTo(u * u * start.x + 2 * u * t * control.x + t * t * end.x, 5);
      expect(space.y).toBeCloseTo(u * u * start.y + 2 * u * t * control.y + t * t * end.y, 5);
      const angle = Math.atan2((1-t)*(control.y-start.y) + t*(end.y-control.y),
        (1-t)*(control.x-start.x) + t*(end.x-control.x)) * 180 / Math.PI;
      expect(space.angle).toBeCloseTo(angle, 5);
      return arc(start, control, end, t);
    });
    const clearStart = centers[0] - slot.length/2;
    const clearEnd = arc(start, control, end, 1) - centers.at(-1)! - slot.length/2;
    expect(clearStart).toBeGreaterThan(4);
    expect(Math.abs(clearStart - clearEnd)).toBeLessThan(0.02);
    const gaps = centers.slice(1).map((center, i) => center - centers[i] - slot.length);
    for (const gap of gaps) {
      expect(gap).toBeGreaterThan(1);
      expect(Math.abs(gap - gaps[0])).toBeLessThan(0.02);
    }
  }
});

test("parallel connections occupy separate lanes even when their endpoint order is reversed", () => {
  // Flip the second route before layout. Its spaces must clear the matching spaces in the first lane.
  const first = europeMap.routes[0];
  const [a, b] = first.endpoints;
  const [left, right] = layTracks([first, { ...first, id: "reverse", endpoints: [b, a] }]);
  for (const [index, space] of left.spaces.entries()) {
    const other = right.spaces[index];
    expect(Math.hypot(other.x - space.x, other.y - space.y)).toBeGreaterThan(slot.width);
  }
});

test("the atlas moves coastlines with their nearby stations and rejects a folded triangle", () => {
  // Move one corner of a triangle. A coastline halfway along its edge must follow it halfway.
  const anchors: Anchor[] = [
    { source: [0, 0], target: [0, 0] }, { source: [10, 0], target: [16, 2] }, { source: [0, 10], target: [0, 10] },
  ];
  const project = cartogram(anchors);
  expect(project(5, 0)).toEqual([8, 1]);
  expect(project(5, 5)).toEqual([8, 6]);
  expect(project(20, 20)).toEqual([20, 20]);
  expect(() => cartogram([...anchors.slice(0, 2), { source: [0, 10], target: [0, -10] }])).toThrow("fold");
});
