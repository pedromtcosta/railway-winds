import type { ObjectiveCard } from "@railway-winds/game-engine";
import { cities } from "./europe";
import { europeTracks } from "./tracks";

const cityPositions = new Map(cities.map(city => [city.name, city]));
const lanes = new Map(europeTracks.map(track => [track.route.id, track.path]));
type Highlight = { card: ObjectiveCard; ink: string; path?: readonly string[] };

/** Connect the actual station centers and leave room for every color at a shared endpoint. */
export function objectiveOverlay(tickets: readonly Highlight[]) {
  const ringCounts = new Map<string, number>();
  const trackInks = new Map<string, string[]>();
  const lines: string[] = [], rings: string[] = [];
  for (const { card, ink, path } of tickets) {
    const [a, b] = card.endpoints.map(city => cityPositions.get(city.name)!);
    const segment = `x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"`;
    if (path?.length) {
      for (const id of path) {
        const inks = trackInks.get(id) ?? [];
        inks.push(ink);
        trackInks.set(id, inks);
      }
    } else lines.push(`<line ${segment} stroke="#fff9eb" stroke-width="7"/><line ${segment} stroke="${ink}" stroke-width="4"/>`);
    for (const city of [a, b]) {
      const count = ringCounts.get(city.name) ?? 0;
      const circle = `cx="${city.x}" cy="${city.y}" r="${9 + count * 4.5}"`;
      rings.push(`<circle ${circle} stroke="#fff9eb" stroke-width="6"/><circle ${circle} stroke="${ink}" stroke-width="3.5"/>`);
      ringCounts.set(city.name, count + 1);
    }
  }
  for (const [id, inks] of trackInks) {
    const d = lanes.get(id)!;
    lines.push(`<path d="${d}" stroke="#fff9eb" stroke-width="7"/>`);
    inks.forEach((ink, index) => {
      const stripe = inks.length > 1 ? ` stroke-dasharray="8 ${8 * (inks.length - 1)}" stroke-dashoffset="${-8 * index}"` : "";
      lines.push(`<path data-ticket-track="${id}" d="${d}" stroke="${ink}" stroke-width="4"${stripe}/>`);
    });
  }
  return lines.join("") + rings.join("");
}

/** Place the non-interactive ticket ink over tracks and below station markers and labels. */
export function paintObjectives(board: SVGSVGElement, tickets: readonly Highlight[]) {
  let layer = board.querySelector<SVGGElement>("#objective-overlay");
  if (!layer) {
    layer = document.createElementNS("http://www.w3.org/2000/svg", "g");
    layer.id = "objective-overlay";
    layer.setAttribute("aria-hidden", "true");
    layer.setAttribute("pointer-events", "none");
    layer.setAttribute("fill", "none");
    board.querySelector(".station")!.before(layer);
  }
  layer.innerHTML = objectiveOverlay(tickets);
}
