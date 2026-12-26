import type { Route, RouteType } from "@railway-winds/game-engine";
import { europeMap } from "@railway-winds/game-engine/maps";
import { cities, type Point } from "./europe";

/** Dimensions of the common train space and its regular outline. */
export const slot = { length: 22, width: 10, stroke: 1.1 };
/** Stroke centered on the underground slot perimeter. Its outer half forms the masonry border. */
export const tunnelBorderStroke = 5.6;
/** Full painted envelope in local slot coordinates, including the outer stroke. */
export function slotFootprint(type: RouteType) {
  const stroke = type === "underground" ? tunnelBorderStroke : slot.stroke;
  return { length: slot.length + stroke, width: slot.width + stroke };
}
const stationMargin = 12;
const minimumGap = 3.5;
const steps = 128;
const stations = new Map(cities.map(city => [city.name, city]));

/** Cartographic bends relative to the line from the alphabetically first city to the second. */
const bends: Record<string, number> = {
  "Berlin/Danzig": -15, "Edinburgh/London": -16, "Amsterdam/London": 26, "Palermo/Smyrna": 76, "Brindisi/Palermo": -10,
  "Marseille/Rome": 28, "Copenhagen/Essen": -40, "Petrograd/Stockholm": -22,
  "Brest/Pamplona": -30, "Erzurum/Sevastopol": 24, "Palermo/Rome": 14, "Petrograd/Riga": -23,
  "Paris/Zurich": -10, "Budapest/Kiev": -9, "Bucharest/Budapest": -18, "Barcelona/Pamplona": 22,
};

/** A train slot's center and tangent direction in degrees. */
export interface Space extends Point { angle: number }

/** A railway lane, its station connectors, curve and individual train spaces. */
export type Track = ReturnType<typeof layTracks>[number];

/** Position on a quadratic Bézier at parameter t. */
export function pointOnCurve(start: Point, control: Point, end: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
    y: u * u * start.y + 2 * u * t * control.y + t * t * end.y,
  };
}

/** Measure the quadratic curve as short chords, then interpolate by travelled distance along them. */
function measure(start: Point, control: Point, end: Point) {
  const samples = [0];
  let previous = start;
  for (let i = 1; i <= steps; i++) {
    const point = pointOnCurve(start, control, end, i / steps);
    samples.push(samples[i - 1] + Math.hypot(point.x - previous.x, point.y - previous.y));
    previous = point;
  }
  return {
    length: samples[steps],
    /** Place a space at a measured distance and orient it along the exact tangent. */
    spaceAt(distance: number): Space {
      const i = samples.findIndex(length => length >= distance);
      const fraction = (distance - samples[i - 1]) / (samples[i] - samples[i - 1]);
      const t = (i - 1 + fraction) / steps;
      const dx = (1 - t) * (control.x - start.x) + t * (end.x - control.x);
      const dy = (1 - t) * (control.y - start.y) + t * (end.y - control.y);
      return { ...pointOnCurve(start, control, end, t), angle: Math.atan2(dy, dx) * 180 / Math.PI };
    },
  };
}

/** Lay separate lanes between identical endpoints and divide the free length into equal gaps on each lane. */
export function layTracks(routes: readonly Route[]) {
  const groups = new Map<string, Route[]>();
  for (const route of routes) {
    const key = route.endpoints.map(city => city.name).sort().join("/");
    const group = groups.get(key) ?? [];
    group.push(route);
    groups.set(key, group);
  }
  return [...groups].flatMap(([key, group]) => {
    const [a, b] = key.split("/").map(name => stations.get(name)!);
    const dx = b.x - a.x, dy = b.y - a.y;
    const chord = Math.hypot(dx, dy);
    const normal = { x: -dy / chord, y: dx / chord };
    /** Offset a point perpendicular to the line joining the cities. */
    const offset = (p: Point, n: number) => ({ x: p.x + normal.x * n, y: p.y + normal.y * n });
    // Parallel lanes fan out from each marker before the first train space.
    const lead = group.length > 1 ? 10 : 0;
    const first = { x: a.x + lead * dx / chord, y: a.y + lead * dy / chord };
    const last = { x: b.x - lead * dx / chord, y: b.y - lead * dy / chord };
    const margin = stationMargin - lead;
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    let bend = bends[key] ?? chord * 0.045;
    let control = offset(middle, bend);
    let curve = measure(first, control, last);
    // Tight geographic pairs need a longer arc to fit their printed number of spaces.
    // Gaps already allow for the shared fine outline. Only a wider rim needs extra run along the track.
    const lanes = group.map(route => ({ route, length: slotFootprint(route.type).length - slot.stroke }));
    const needed = 2 * margin + Math.max(...lanes.map(({ route, length }) =>
      route.length * length + (route.length + 1) * minimumGap));
    while (curve.length < needed) {
      bend += Math.sign(bend || 1) * 4;
      control = offset(middle, bend);
      curve = measure(first, control, last);
    }
    // Keep a clear gap between the outer edges of parallel lanes.
    const lanePitch = Math.max(...group.map(route => slotFootprint(route.type).width)) + 4;
    return lanes.map(({ route, length }, index) => {
      const lane = (index - (group.length - 1) / 2) * lanePitch;
      const start = offset(first, lane), mid = offset(control, lane), end = offset(last, lane);
      const gap = (curve.length - 2 * margin - route.length * length) / (route.length + 1);
      const spaces = Array.from({ length: route.length }, (_, i) => {
        const space = curve.spaceAt(margin + gap + length / 2 + i * (length + gap));
        return { ...space, ...offset(space, lane) };
      });
      const path = `M${a.x},${a.y} L${start.x},${start.y} Q${mid.x},${mid.y} ${end.x},${end.y} L${b.x},${b.y}`;
      return { route, from: a, start, control: mid, end, to: b, spaces, path };
    });
  });
}

/** Shared board geometry, including the exact curve of each parallel lane. */
export const europeTracks = layTracks(europeMap.routes);
