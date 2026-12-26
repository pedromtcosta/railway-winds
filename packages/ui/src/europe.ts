import { geoConicConformal, geoTransform, type GeoStreamWrapper } from "d3-geo";
import { europeMap } from "@railway-winds/game-engine/maps";
import { cartogram } from "./cartogram";

/** Approximate city centers in degrees, ordered longitude then latitude. The engine owns the display names. */
export const coordinates: Readonly<Record<string, [number, number]>> = {
  Edinburgh: [-3.19, 55.95], London: [-0.13, 51.51], Amsterdam: [4.90, 52.37],
  Brussels: [4.35, 50.85], Brest: [-4.49, 48.39], Dieppe: [1.08, 49.92], Paris: [2.35, 48.86],
  Pamplona: [-1.64, 42.82], Madrid: [-3.70, 40.42], Lisbon: [-9.14, 38.72], Cadiz: [-6.29, 36.53],
  Barcelona: [2.17, 41.39], Marseille: [5.37, 43.30], Rome: [12.50, 41.90], Palermo: [13.36, 38.12],
  Brindisi: [17.94, 40.64], Athens: [23.73, 37.98], Smyrna: [27.14, 38.42], Ancora: [32.86, 39.93],
  Erzurum: [41.27, 39.90], Constantinople: [28.98, 41.01], Sofia: [23.32, 42.70], Venice: [12.34, 45.44],
  Zurich: [8.54, 47.38], Frankfurt: [8.68, 50.11], Munich: [11.58, 48.14], Essen: [7.01, 51.46],
  Vienna: [16.37, 48.21], Zagreb: [15.98, 45.81], Sarajevo: [18.41, 43.86], Budapest: [19.04, 47.50],
  Bucharest: [26.10, 44.43], Sevastopol: [33.53, 44.62], Sochi: [39.72, 43.59], Rostov: [39.70, 47.24],
  Kharkov: [36.23, 49.99], Kiev: [30.52, 50.45], Smolensk: [32.04, 54.78], Moscow: [37.62, 55.76],
  Petrograd: [30.32, 59.93], Stockholm: [18.07, 59.33], Copenhagen: [12.57, 55.68], Berlin: [13.40, 52.52],
  Danzig: [18.65, 54.35], Warsaw: [21.01, 52.23], Riga: [24.11, 56.95], Vilnius: [25.28, 54.69],
};

/** Board positions open up junctions and draw the outer stations into the playable area. */
const positions: Readonly<Record<string, [number, number]>> = {
  Edinburgh: [155, 58], London: [189, 212], Amsterdam: [375, 195], Brussels: [343, 300],
  Brest: [70, 367], Dieppe: [205, 323], Paris: [305, 408], Pamplona: [214, 504],
  Madrid: [181, 601], Lisbon: [45, 608], Cadiz: [150, 724], Barcelona: [315, 642],
  Marseille: [445, 621], Rome: [619, 612], Palermo: [635, 753], Brindisi: [742, 681],
  Athens: [912, 728], Smyrna: [1064, 713], Ancora: [1204, 681], Erzurum: [1390, 619],
  Constantinople: [1057, 597], Sofia: [913, 586], Venice: [598, 539], Zurich: [450, 493],
  Frankfurt: [507, 354], Munich: [611, 434], Essen: [510, 234], Vienna: [733, 415],
  Zagreb: [706, 525], Sarajevo: [801, 593], Budapest: [835, 444], Bucharest: [976, 484],
  Sevastopol: [1192, 482], Sochi: [1371, 496], Rostov: [1361, 352], Kharkov: [1216, 286],
  Kiev: [1063, 325], Smolensk: [1081, 152], Moscow: [1233, 96], Petrograd: [963, 40],
  Stockholm: [649, 54], Copenhagen: [508, 104], Berlin: [668, 265], Danzig: [772, 183],
  Warsaw: [838, 307], Riga: [841, 115], Vilnius: [934, 211],
};

/** Map units shared by the coastlines, station markers, labels and track geometry. */
export const extent = { width: 1440, height: 790 };
/** A conformal conic projection fitted to all the stations on this board. */
const geographic = geoConicConformal().parallels([42, 60]).rotate([-16, 0])
  .fitExtent([[73, 54], [extent.width - 73, extent.height - 52]], {
    type: "MultiPoint", coordinates: Object.values(coordinates),
  }).clipExtent([[-1200, -1200], [extent.width + 1200, extent.height + 1200]]);
/** A position in the projected board coordinate system. */
export interface Point { x: number; y: number }

// Anchor the outer sheet to keep the surroundings continuous when panning the board.
const frame: [number, number][] = [[-300,-250], [720,-250], [1740,-250], [1740,1040], [720,1040], [-300,1040]];
const warp = cartogram([
  ...frame.map(point => ({ source: point, target: point })),
  ...Object.entries(coordinates).map(([name, location]) => {
    if (!positions[name]) throw new Error(`Missing board position for ${name}.`);
    return { source: geographic(location)!, target: positions[name] };
  }),
]);
const boardTransform = geoTransform({
  point(x, y) { this.stream.point(...warp(x, y)); },
});
/** Warp the projected geographic paths using the same landmarks as the stations. */
export const projection: GeoStreamWrapper = { stream: output => geographic.stream(boardTransform.stream(output)) };

/** Project a longitude/latitude pair onto the board. */
export function project(lonLat: [number, number]): Point {
  const [x, y] = warp(...geographic(lonLat)!);
  return { x, y };
}

/** Read cities from route endpoints so station names and IDs stay in sync with the current board. */
export const cities = Array.from(new Set(europeMap.routes.flatMap(route => route.endpoints.map(city => city.name))))
  .map(name => {
    if (!coordinates[name]) throw new Error(`Missing UI coordinates for ${name}.`);
    return { name, coordinates: coordinates[name], ...project(coordinates[name]) };
  });
