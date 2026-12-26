import { expect, test } from "bun:test";
import { europeMap } from "@railway-winds/game-engine/maps";
import { cities, extent, type Point } from "../src/europe";
import { labelLayout } from "../src/labels";
import { layTracks, slotFootprint } from "../src/tracks";

const tracks = layTracks(europeMap.routes);

/** Build an oriented rectangle with unit axes for independent separating-axis checks. */
function rectangle(center: Point, width: number, height: number, degrees = 0) {
  const angle = degrees * Math.PI / 180;
  return { center, halfWidth: width / 2, halfHeight: height / 2,
    x: { x: Math.cos(angle), y: Math.sin(angle) }, y: { x: -Math.sin(angle), y: Math.cos(angle) } };
}
type Rectangle = ReturnType<typeof rectangle>;

/** Length of the projection of a vector onto an axis, disregarding sign. */
function projection(vector: Point, axis: Point) {
  return Math.abs(vector.x * axis.x + vector.y * axis.y);
}

/** Half the projected width of a rotated rectangle along the given axis. */
function radius(box: Rectangle, axis: Point) {
  return box.halfWidth * projection(box.x, axis) + box.halfHeight * projection(box.y, axis);
}

/** Two ink envelopes are disjoint if any edge normal separates them. */
function touches(a: Rectangle, b: Rectangle) {
  const delta = { x: a.center.x - b.center.x, y: a.center.y - b.center.y };
  return [a.x, a.y, b.x, b.y].every(axis => projection(delta, axis) <= radius(a, axis) + radius(b, axis));
}

const spaces = tracks.flatMap(({ route, spaces }) => {
  const ink = slotFootprint(route.type);
  return spaces.map((p, i) => ({
    id: route.id, name: `${route.id} space ${i + 1}`, box: rectangle(p, ink.length, ink.width, p.angle),
  }));
});
const stations = cities.map(p => ({ name: p.name, box: rectangle(p, 11.6, 11.6) }));

test("all train spaces clear the board edge, stations and other train spaces", () => {
  // Include the outlines and the spaces on the same curve, where a tight bend can pinch the inside corners.
  const failures: string[] = [];
  for (const [i, { name, box }] of spaces.entries()) {
    const dx = radius(box, { x: 1, y: 0 }), dy = radius(box, { x: 0, y: 1 });
    if (box.center.x - dx < 0 || box.center.x + dx > extent.width ||
        box.center.y - dy < 0 || box.center.y + dy > extent.height) failures.push(name + " clips the frame");
    for (const other of [...stations, ...spaces.slice(0, i)]) {
      if (touches(box, other.box)) failures.push(`${name} touches ${other.name}`);
    }
  }
  expect(failures).toEqual([]);
});

/** Sample each rail including the tapered approaches at the ends of parallel lanes. */
function railPoints({ from, start, control, end, to }: (typeof tracks)[number]) {
  const points: Point[] = [];
  for (const [a, mid, b] of [[from, from, start], [start, control, end], [end, to, to]]) {
    const steps = Math.max(1, Math.ceil(2 * Math.max(Math.hypot(mid.x - a.x, mid.y - a.y), Math.hypot(b.x - mid.x, b.y - mid.y))));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, u = 1 - t;
      points.push({ x: u*u*a.x + 2*u*t*mid.x + t*t*b.x, y: u*u*a.y + 2*u*t*mid.y + t*t*b.y });
    }
  }
  return points;
}
const rails = tracks.map(track => ({ track, points: railPoints(track) }));

/** Include the line weight and the distance between samples in the rail clearance. */
function railTouches(points: Point[], box: Rectangle) {
  return points.some(p => {
    const delta = { x: p.x - box.center.x, y: p.y - box.center.y };
    return projection(delta, box.x) < box.halfWidth + 1 && projection(delta, box.y) < box.halfHeight + 1;
  });
}

test("each railway clears other routes' train spaces and unrelated stations", () => {
  // A line entering another route's slot can make that slot look claimable from the wrong city.
  const failures: string[] = [];
  for (const { track, points } of rails) {
    const others = [...spaces.filter(s => s.id !== track.route.id),
      ...stations.filter(s => s.name !== track.from.name && s.name !== track.to.name)];
    for (const other of others) {
      if (railTouches(points, other.box)) failures.push(`${track.route.id} enters ${other.name}`);
    }
  }
  expect(failures).toEqual([]);
});

test("city names stay clear of other names, stations, slots and rails at different text widths", () => {
  // Model two font metrics. In the browser the layout receives each label's measured SVG bounds.
  for (const averageWidth of [7.5, 10]) {
    const layout = labelLayout(tracks, cities);
    const occupied = [...spaces, ...stations].map(item => item.box);
    const ordered = [...cities].sort((a, b) => b.name.length - a.name.length);
    for (const city of ordered) {
      const placed = layout.city(city, city.name.length * averageWidth + 6, 23);
      expect(placed, city.name).toBeDefined();
      const { x, y, width, height } = placed!;
      const box = rectangle({ x: x + width/2, y: y + height/2 }, width, height);
      expect(occupied.some(other => touches(box, other)), city.name).toBe(false);
      expect(rails.some(({ points }) => railTouches(points, box)), city.name).toBe(false);
      occupied.push(box);
    }
  }
});

test("a geographic caption yields when a city name occupies its only available area", () => {
  // The caption fits on a blank board. Once this city is labelled, every nearby position would cover its name.
  const layout = labelLayout([], []);
  const label = layout.city({ x: 250, y: 250 }, 110, 24)!;
  const anchor = { x: label.x + label.width / 2, y: label.y + label.height / 2 };
  expect(labelLayout([], []).region(anchor, 100, 80)).toBeDefined();
  expect(layout.region(anchor, 100, 80)).toBeUndefined();
});
