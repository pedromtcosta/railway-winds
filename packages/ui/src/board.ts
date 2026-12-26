import { count, placeName, t } from "./i18n";
import { routeName } from "./cards";
import { geoGraticule, geoPath } from "d3-geo";
import { feature, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import atlas from "world-atlas/countries-50m.json";
import type { RouteColor, RouteType } from "@railway-winds/game-engine";
import { cities, project, projection } from "./europe";
import { labelLayout } from "./labels";
import { europeTracks as tracks, slot, tunnelBorderStroke, type Track } from "./tracks";

const world = atlas as unknown as Topology<{ countries: GeometryCollection<{ name: string }>; land: GeometryCollection }>;
const palette: Record<RouteColor, [string, string]> = {
  black: ["#777c78", "#474d49"], blue: ["#a5bdcd", "#587c92"], green: ["#a0b799", "#5c7d60"],
  grey: ["#cbc7b8", "#848578"], orange: ["#e4b283", "#a27751"], pink: ["#d1acc2", "#99758b"],
  red: ["#db9b89", "#a76b5d"], white: ["#fffbed", "#939386"], yellow: ["#ead28d", "#a49156"],
};
const landColors = ["#eae8d1", "#e3e7cc", "#f1e5cc", "#e1e6d5", "#efe5d6", "#e5e7ce"];
const coloredCountries: Record<string, string> = {
  France: "#e8e7ca", Spain: "#f2dfc5", Germany: "#e4e7d3", Italy: "#eee1c9",
  Ukraine: "#eeead4", Russia: "#e4e6d6", Turkey: "#eedfcb", Poland: "#ece2cf",
  Sweden: "#e3e6d0", Norway: "#dce4d0", "United Kingdom": "#e4e7d1", Ireland: "#d7dfc7",
};

/** Project the source geography and coastline into exactly the same coordinate system as the cities. */
function geography() {
  const path = geoPath(projection);
  const countries = feature(world, world.objects.countries).features.map((country, i) => {
    const d = path(country);
    if (!d) return "";
    const fill = coloredCountries[country.properties.name] ?? landColors[i % landColors.length];
    return `<path d="${d}" fill="${fill}" stroke="${fill}" stroke-width="0.6"/>`;
  }).join("");
  const coast = path(mesh(world, world.objects.countries, (a, b) => a === b));
  const borders = path(mesh(world, world.objects.countries, (a, b) => a !== b));
  const grid = geoGraticule().extent([[-42, 14], [75, 77]]).step([10, 10]);
  return `<rect x="-1000" y="-1500" width="4000" height="4000" fill="#c1d7d6"/>
    <rect x="-1000" y="-1500" width="4000" height="4000" fill="url(#water)"/>
    <path d="${coast}" fill="none" stroke="#b0cac9" stroke-width="7"/>
    <path d="${coast}" fill="none" stroke="#ecefdc" stroke-width="3.6"/>
    ${countries}
    <path d="${borders}" fill="none" stroke="#bcbcac" stroke-width="0.85" stroke-linejoin="round"/>
    <path d="${coast}" fill="none" stroke="#9eaf9e" stroke-width="0.85"/>
    <path d="${path(grid())}" fill="none" stroke="#688d8a" opacity=".23" stroke-width=".85" stroke-dasharray="2 4"/>`;
}

/** Background labels are placed in open land or water, beneath the route network. */
function regions() {
  const labels: [string, number, number, "sea" | "country"][] = [
    ["Atlantic Ocean", -9.5, 48.2, "sea"], ["North Sea", 4.1, 57.5, "sea"],
    ["Baltic Sea", 19, 57.2, "sea"], ["Mediterranean Sea", 4.1, 37.2, "sea"],
    ["Black Sea", 33, 43.1, "sea"], ["Norway", 7.1, 60.9, "country"],
    ["Sweden", 14.5, 59.8, "country"], ["Finland", 24, 61.25, "country"],
    ["Ireland", -8.1, 53.5, "country"], ["France", 0, 47, "country"],
    ["Spain", -3.3, 38.7, "country"], ["Germany", 11.1, 50.1, "country"],
    ["Poland", 18.2, 52.9, "country"], ["Italy", 13.5, 43.2, "country"],
    ["Ukraine", 31.2, 48.4, "country"], ["Russia", 42.8, 55.6, "country"],
    ["Türkiye", 35.5, 38.5, "country"], ["Romania", 24.9, 46.0, "country"],
  ];
  return labels.map(([label, lon, lat, style]) => {
    const { x, y } = project([lon, lat]);
    return `<text class="${style}" data-region data-x="${x}" data-y="${y}">${placeName(label)}</text>`;
  }).join("");
}

/** Draw the underground masonry around the colored face and any ferry marking inside it. */
export function spaceSymbol(type: RouteType, color: RouteColor, angle = 0) {
  const [fill, edge] = palette[color];
  const outline = `x="${-slot.length / 2}" y="${-slot.width / 2}" width="${slot.length}" height="${slot.width}" rx="1.6"`;
  const border = type === "underground" ? `<g class="tunnel-border" fill="none">
    <rect ${outline} stroke="#525f58" stroke-width="${tunnelBorderStroke}"/>
    <rect ${outline} stroke="#d5cbb5" stroke-width="${tunnelBorderStroke - 1.4}"
      pathLength="60" stroke-dasharray="4.6 1.4"/></g>` : "";
  let detail = "";
  if (type === "ferry") {
    const upright = Math.abs(angle) > 90 ? ' transform="rotate(180)"' : "";
    detail = `<g class="ferry-ship"${upright} fill="#344f54" stroke="none">
      <path d="M-8 .4H4.3L8-1 5.2 2.8Q4.5 3.5 3.2 3.5H-4.4Q-6 3.5-6.9 2.2Z"/>
      <path d="M-5-.3v-2.4h2.8v-1.4H0v1.4h2.4L4-.3Z"/>
      <path d="M-3.9-1.4h1.5m1.1 0H.2" fill="none" stroke="#f7f3de" stroke-width=".8"/></g>`;
  }
  return `<g stroke="${edge}" fill="none">${border}<rect class="slot-face" ${outline} fill="${fill}" stroke-width="${slot.stroke}"/>
    <path d="M-8 -3h16" stroke="#fffaf0" opacity=".55" stroke-width=".8"/>${detail}</g>`;
}

/** Render one lane, marking one space per locomotive in this ferry's minimum payment. */
export function trackSpaces({ route, spaces }: Track) {
  const minimum = route.type === "ferry" ? route.requiredLocomotives : 0;
  const cost = minimum ? " · " + count(minimum, "1 locomotive required", "{n} locomotives required") : "";
  const types = { regular: "Regular", grey: "Grey", ferry: "Ferry", underground: "Underground" } as const;
  const title = `${routeName(route)} · ${t(types[route.type]).toLowerCase()} · ${count(route.length, "1 space", "{n} spaces")}${cost}`;
  const marks = spaces.map((p, i) => {
    const type = route.type === "ferry" && i >= minimum ? "grey" : route.type;
    return `<g class="space" transform="translate(${p.x} ${p.y}) rotate(${p.angle})">${spaceSymbol(type, route.color, p.angle)}</g>`;
  });
  return `<g data-route="${route.id}"><title>${title}</title>${marks.join("")}</g>`;
}

/** Render the engine's tracks behind the station labels. */
function railways() {
  const lines = tracks.map(({ route, path }) =>
    `<path data-track-line="${route.id}" class="track-line ${route.type}" d="${path}"/>`).join("");
  return lines + tracks.map(trackSpaces).join("");
}

/** Draw each marker at its engine city's board position. */
function stations() {
  return cities.map(city => `<g class="station" data-city="${city.name}">
    <circle cx="${city.x}" cy="${city.y}" r="4.9"/><circle class="station-core" cx="${city.x}" cy="${city.y}" r="1.8"/>
    <text class="city-label" data-x="${city.x}" data-y="${city.y}">${placeName(city.name)}</text></g>`).join("");
}

/** Measure the rendered font, including italics and tracking, before choosing a clear label position. */
function placeNames(svg: SVGSVGElement) {
  const layout = labelLayout(tracks, cities);
  const names = Array.from(svg.querySelectorAll<SVGTextElement>(".city-label"));
  names.sort((a, b) => b.getComputedTextLength() - a.getComputedTextLength());
  for (const text of [...names, ...svg.querySelectorAll<SVGTextElement>("[data-region]")]) {
    const ink = text.getBBox();
    const p = { x: Number(text.dataset.x), y: Number(text.dataset.y) };
    const place = text.hasAttribute("data-region") ? layout.region : layout.city;
    const padding = 3;
    const box = place(p, ink.width + 2 * padding, ink.height + 2 * padding);
    if (!box) {
      text.remove();
      continue;
    }
    text.setAttribute("transform", `translate(${box.x + padding - ink.x} ${box.y + padding - ink.y})`);
    if (box.guide) {
      const { start, end } = box.guide;
      text.insertAdjacentHTML("beforebegin",
        `<path class="label-guide" d="M${start.x},${start.y} L${end.x},${end.y}"/>`);
    }
  }
}

/** Build the locally bundled atlas with labels in the active language. Navigation only changes the SVG viewBox. */
export function drawBoard(svg: SVGSVGElement) {
  svg.innerHTML = `<title id="map-title">${t("Europe railway board")}</title>
    <desc id="map-description">${t("{cities} cities and {routes} routes. Each rectangle represents one empty train space.", { cities: cities.length, routes: tracks.length })}</desc>
    <defs><pattern id="water" width="12" height="8" patternUnits="userSpaceOnUse">
      <path d="M1 4h3 M8 0h2" stroke="#f0f5ea" opacity=".32" stroke-width=".85"/></pattern></defs>
    <g aria-hidden="true">${geography()}${regions()}</g>${railways()}${stations()}`;
  placeNames(svg);
}
