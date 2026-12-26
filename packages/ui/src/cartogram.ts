import Delaunator from "delaunator";

/** An atlas control point and its location on the railway board. */
export interface Anchor {
  source: [number, number];
  target: [number, number];
}

/** Interpolate inside geographic triangles so a station, its coastline and its border move together. */
export function cartogram(anchors: Anchor[]) {
  const { triangles } = Delaunator.from(anchors, a => a.source[0], a => a.source[1]);
  const cells = Array.from({ length: triangles.length / 3 }, (_, index) => {
    const i = index * 3;
    const [a, b, c] = [anchors[triangles[i]], anchors[triangles[i + 1]], anchors[triangles[i + 2]]];
    const [ax, ay] = a.source;
    const bx = b.source[0] - ax, by = b.source[1] - ay;
    const cx = c.source[0] - ax, cy = c.source[1] - ay;
    const determinant = bx * cy - by * cx;
    const targetArea = (b.target[0] - a.target[0]) * (c.target[1] - a.target[1])
      - (b.target[1] - a.target[1]) * (c.target[0] - a.target[0]);
    if (determinant * targetArea <= 0) throw new Error(`Board positions fold the atlas near ${a.target}.`);
    return {
      ax, ay, bx, by, cx, cy, determinant, a: a.target, b: b.target, c: c.target,
      left: Math.min(ax, ax + bx, ax + cx), right: Math.max(ax, ax + bx, ax + cx),
      top: Math.min(ay, ay + by, ay + cy), bottom: Math.max(ay, ay + by, ay + cy),
    };
  });
  /** Apply the same barycentric weights in the corresponding board triangle. */
  return (x: number, y: number): [number, number] => {
    for (const cell of cells) {
      if (x < cell.left || x > cell.right || y < cell.top || y > cell.bottom) continue;
      const dx = x - cell.ax, dy = y - cell.ay;
      const u = (dx * cell.cy - dy * cell.cx) / cell.determinant;
      const v = (cell.bx * dy - cell.by * dx) / cell.determinant;
      if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) continue;
      return [
        cell.a[0] + u * (cell.b[0] - cell.a[0]) + v * (cell.c[0] - cell.a[0]),
        cell.a[1] + u * (cell.b[1] - cell.a[1]) + v * (cell.c[1] - cell.a[1]),
      ];
    }
    return [x, y];
  };
}
