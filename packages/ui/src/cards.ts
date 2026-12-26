import { placeName, t, type Message } from "./i18n";
import type { Route, TrainCard, TrainCardColor } from "@railway-winds/game-engine";
import type { PlayerState } from "@railway-winds/connection";

export type Suit = TrainCardColor | "locomotive";
/** Display colors pair with written suit names on every interactive card. */
const trainColors: Record<TrainCardColor, string> = {
  black: "#959991", blue: "#a4cadb", green: "#b5ccaa", orange: "#e9b88e", pink: "#dfb9cc",
  red: "#dfaaa1", white: "#f3efdd", yellow: "#ebd398",
};
const bands = Object.values(trainColors);
/** A locomotive carries one equal-width stripe in every playable train color. */
export const suits: Record<Suit, string> = {
  ...trainColors,
  locomotive: `linear-gradient(115deg, ${bands.map((color, i) =>
    `${color} ${100 * i / bands.length}% ${100 * (i + 1) / bands.length}%`).join(", ")})`,
};
export const liveries = ["#477d70", "#ae614f", "#6975a1", "#ad8444", "#825e87"];
export const suitOf = (card: TrainCard): Suit => card.type === "locomotive" ? "locomotive" : card.color;
const suitNames = { black: "Black", blue: "Blue", green: "Green", orange: "Orange", pink: "Pink",
  red: "Red", white: "White", yellow: "Yellow", grey: "Grey", locomotive: "Locomotive" } as const satisfies Record<Suit | "grey", Message>;
export const title = (suit: keyof typeof suitNames) => t(suitNames[suit]);
export const routeName = (route: Route) => route.endpoints.map(c => placeName(c.name)).join(" – ");
/** Escape all names and public or private IDs before inserting them in markup. */
export function esc(value: string | number) {
  return String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
/** Select an economical legal suggestion. Players can change every card before paying. */
export function suggest(cards: readonly TrainCard[], cost: number, color: string, wildMinimum = 0): string[] {
  const wild = cards.filter(c => c.type === "locomotive");
  if (wild.length < wildMinimum) return [];
  const groups = Object.keys(suits).filter(s => s !== "locomotive" && (color === "grey" || s === color))
    .map(s => cards.filter(c => suitOf(c) === s)).sort((a, b) => b.length - a.length);
  const chosen = [...(groups[0] ?? []).slice(0, cost - wildMinimum), ...wild].slice(0, cost);
  return chosen.length === cost ? chosen.map(c => c.id) : [];
}
/** A route must have an available physical track, an independent owner and enough train pieces. */
export function available(route: Route, state: PlayerState, routes: readonly Route[]) {
  const me = state.players.find(p => p.id === state.playerId)!;
  return route.length <= me.trains && !state.claimedRoutes.some(c => c.routeId === route.id ||
    (c.playerId === me.id && routes.find(r => r.id === c.routeId)?.endpoints.every(
      city => route.endpoints.some(p => p.name === city.name))));
}
/** Line engraving used on the market and on cards in flight. */
export const trainArt = `<svg viewBox="0 0 88 38" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7"
  stroke-linecap="round" stroke-linejoin="round"><path d="M6 29h77M12 24V12h17v13m-19-14h21M29 16h26l6 6v3H29m17-9V8h6v8m-8-9h10M15 15h7v6h-7zM11 25h53l6 4M32 19h11"/>
  <circle cx="20" cy="26" r="3.1"/><circle cx="38" cy="26" r="3.6"/><circle cx="53" cy="26" r="3.6"/><path d="M37 26h16M56 10h9m-5-4h12M7 33h66"/></svg>`;
