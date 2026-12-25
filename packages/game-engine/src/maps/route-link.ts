import type { City, Route } from "../game-map";

/**
 * Create a route builder for one map. Each city pair has its own counter for parallel tracks.
 * @returns A function that takes two city keys and a length and returns the track's ID, endpoints, and length.
 */
export function createRouteLink<Key extends string>(cities: Record<Key, City>) {
  const tracksPerPair = new Map<string, number>();

  return (from: Key, to: Key, length: number): Pick<Route, "id" | "endpoints" | "length"> => {
    const pair = [from, to].sort().join("--");
    const track = (tracksPerPair.get(pair) ?? 0) + 1;
    tracksPerPair.set(pair, track);
    return {
      id: track === 1 ? pair : `${pair}#${track}`,
      endpoints: [cities[from], cities[to]],
      length,
    };
  };
}
