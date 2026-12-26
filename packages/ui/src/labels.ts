import { extent, type Point } from "./europe";
import { pointOnCurve, slotFootprint, type Track } from "./tracks";

/** An axis-aligned rectangle in board units, including the clearance around its ink. */
interface Box extends Point { width: number; height: number }
interface Placement extends Box { guide?: { start: Point; end: Point } }

/** Bound a straight segment and the stroke on either side. */
function envelope(a: Point, b: Point, padding: number): Box {
  return { x: Math.min(a.x, b.x) - padding, y: Math.min(a.y, b.y) - padding,
    width: Math.abs(b.x - a.x) + 2 * padding, height: Math.abs(b.y - a.y) + 2 * padding };
}

/** Divide a stroke into short envelopes to leave space on both sides of diagonal lines. */
function strokeBoxes(length: number, at: (t: number) => Point, padding: number) {
  const boxes: Box[] = [];
  const count = Math.ceil(length / 3);
  let a = at(0);
  for (let i = 1; i <= count; i++) {
    const b = at(i / count);
    boxes.push(envelope(a, b, padding));
    a = b;
  }
  return boxes;
}

/** Envelopes along a straight guide or rail approach. */
function lineBoxes(a: Point, b: Point, padding: number) {
  return strokeBoxes(Math.hypot(b.x - a.x, b.y - a.y), t => ({
    x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t,
  }), padding);
}

/** Reserve the envelope of each slot, station and short piece of rail before placing any text. */
function obstacles(tracks: Track[], stations: Point[]) {
  const boxes: Box[] = stations.map(p => ({ x: p.x - 6.5, y: p.y - 6.5, width: 13, height: 13 }));
  for (const { route, from, start, control, end, to, spaces } of tracks) {
    const ink = slotFootprint(route.type);
    for (const space of spaces) {
      const radians = space.angle * Math.PI / 180;
      const c = Math.abs(Math.cos(radians)), s = Math.abs(Math.sin(radians));
      const width = c * ink.length + s * ink.width;
      const height = s * ink.length + c * ink.width;
      boxes.push({ x: space.x - width / 2, y: space.y - height / 2, width, height });
    }
    const upperLength = Math.hypot(start.x - control.x, start.y - control.y) + Math.hypot(end.x - control.x, end.y - control.y);
    boxes.push(...lineBoxes(from, start, 1), ...strokeBoxes(upperLength, t => pointOnCurve(start, control, end, t), 1),
      ...lineBoxes(end, to, 1));
  }
  return boxes;
}

/** Fit measured SVG labels into free board space, giving city names first choice. */
export function labelLayout(tracks: Track[], stations: Point[]) {
  const occupied = obstacles(tracks, stations);
  /** Check a label or guide segment against every reserved envelope. */
  function free({ x, y, width, height }: Box) {
    return !occupied.some(b => x < b.x + b.width && x + width > b.x && y < b.y + b.height && y + height > b.y);
  }
  /** Reserve the label and, for a distant city name, a clear sightline from its marker. */
  function reserve(x: number, y: number, width: number, height: number, marker?: Point): Placement | undefined {
    if (x < 3 || y < 3 || x + width > extent.width - 3 || y + height > extent.height - 3) return;
    const box: Placement = { x, y, width, height };
    if (!free(box)) return;
    if (marker) {
      const near = { x: Math.max(x, Math.min(marker.x, x + width)), y: Math.max(y, Math.min(marker.y, y + height)) };
      if (Math.hypot(near.x - marker.x, near.y - marker.y) > 15) {
        const ends = [near];
        for (const f of [.25, .5, .75]) {
          if (near.x !== marker.x) ends.push({ x: near.x, y: y + height * f });
          if (near.y !== marker.y) ends.push({ x: x + width * f, y: near.y });
        }
        for (const end of ends) {
          const dx = end.x - marker.x, dy = end.y - marker.y, length = Math.hypot(dx, dy);
          const start = { x: marker.x + dx * 10.5 / length, y: marker.y + dy * 10.5 / length };
          const pieces = lineBoxes(start, end, .65);
          if (pieces.every(free)) {
            occupied.push(...pieces);
            box.guide = { start, end };
            break;
          }
        }
        if (!box.guide) return;
      }
    }
    occupied.push(box);
    return box;
  }
  /** Scan the station's free angular sectors, keeping a name as close as its measured size allows. */
  function around(p: Point, width: number, height: number, withGuide: boolean) {
    const marker = withGuide ? p : undefined;
    const limit = withGuide ? 70 : extent.width;
    for (let gap = 7; gap <= limit; gap += 3) {
      for (const fraction of [.5, .25, .75, 0, 1]) {
        const box = reserve(p.x + gap, p.y - height * fraction, width, height, marker)
          ?? reserve(p.x - width - gap, p.y - height * fraction, width, height, marker)
          ?? reserve(p.x - width * fraction, p.y - height - gap, width, height, marker)
          ?? reserve(p.x - width * fraction, p.y + gap, width, height, marker);
        if (box) return box;
      }
      for (const degrees of [45, 30, 60, 15, 75, 22.5, 67.5, 7.5, 82.5, 37.5, 52.5]) {
        const dx = gap * Math.cos(degrees * Math.PI / 180), dy = gap * Math.sin(degrees * Math.PI / 180);
        for (const x of [p.x + dx, p.x - width - dx]) {
          for (const y of [p.y - height - dy, p.y + dy]) {
            const box = reserve(x, y, width, height, marker);
            if (box) return box;
          }
        }
      }
    }
  }
  return {
    /** City names take priority, including on systems with unusually wide fallback fonts. */
    city(p: Point, width: number, height: number) {
      return around(p, width, height, true) ?? around(p, width, height, false);
    },
    /** Omit a geographic caption if it cannot fit close to its actual geographic anchor. */
    region(p: Point, width: number, height: number) {
      for (const radius of [0, 10, 20, 30]) {
        for (let angle = 0; angle < 2 * Math.PI; angle += Math.PI / 4) {
          const box = reserve(p.x - width / 2 + radius * Math.cos(angle),
            p.y - height / 2 + radius * Math.sin(angle), width, height);
          if (box) return box;
        }
      }
    },
  };
}
