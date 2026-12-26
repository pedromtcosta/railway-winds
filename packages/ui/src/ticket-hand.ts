import { placeName, t } from "./i18n";
import type { PlayerState } from "@railway-winds/connection";
import type { ObjectiveCard } from "@railway-winds/game-engine";
import { connectingTracks } from "@railway-winds/game-engine/scoring";
import { europeMap } from "@railway-winds/game-engine/maps";
import { esc } from "./cards";
import type { Draft } from "./desk";
import type { TableView } from "./session-types";

/** Private viewing preferences and printed ticket colors for one seat at one table. */
export interface TicketView {
  open: boolean;
  selected: Set<string>;
  colors: Map<string, string>;
}

/** Start a private hand with its train cards visible. */
export const freshTicketView = (): TicketView => ({ open: false, selected: new Set(), colors: new Map() });

/** During setup the engine holds the opening deal separately from later offers. */
export const offerFor = (s: PlayerState) => s.hand.opening === "ready" ? s.hand.offeredObjectives : s.hand.objectives;

/** Give each physical ticket its own ink. Space successive hues apart and retain them after an exchange or keep. */
function ticketInk(card: ObjectiveCard, view: TicketView) {
  const assigned = view.colors.get(card.id);
  if (assigned) return assigned;
  const index = view.colors.size;
  const hue = (334 + index * 137.508) % 360;
  const lightness = [42, 34, 47][Math.floor(index / 5) % 3];
  const ink = `hsl(${hue.toFixed(3)} 82% ${lightness}%)`;
  view.colors.set(card.id, ink);
  return ink;
}

/** Combine private map pins with checked offer cards. Only offer checks go to the engine. */
export function highlightedTickets(s: PlayerState, d: Draft) {
  const owned = s.hand.opening === "ready" ? s.hand.objectives.filter(c => d.ticketView.selected.has(c.id)) : [];
  const offered = offerFor(s).filter(c => d.tickets.has(c.id));
  const selected = [...owned, ...offered];
  if (!selected.length) return [];
  const usable = new Set(s.claimedRoutes.filter(c => c.playerId === s.playerId).map(c => c.routeId));
  const scored = s.scores?.find(score => score.playerId === s.playerId);
  for (const loan of scored?.stationChoices ?? []) usable.add(loan.routeId);
  const tracks = europeMap.routes.filter(route => usable.has(route.id));
  return selected.map(card => ({ card, ink: ticketInk(card, d.ticketView),
    path: connectingTracks(tracks, card.endpoints[0].name, card.endpoints[1].name) }));
}

/** Print both stops and the points stub on a selectable ticket. */
function ticket(card: ObjectiveCard, d: Draft, owned: boolean) {
  const selected = owned ? d.ticketView.selected : d.tickets;
  const [from, to] = card.endpoints;
  return `<label class="objective-card" style="--ticket-ink:${ticketInk(card, d.ticketView)}">
    <span class="ticket-stops"><span>${esc(placeName(from.name))}</span><span>${esc(placeName(to.name))}</span></span>
    <span class="ticket-stub"><input type="checkbox" ${owned ? "data-preview" : "data-ticket"}="${esc(card.id)}"
      aria-label="${esc(t("{from} to {to}, {n} points", { from: placeName(from.name), to: placeName(to.name), n: card.points }))}" ${selected.has(card.id) ? "checked" : ""}>
      <strong>${esc(card.points)}<small>pts</small></strong></span></label>`;
}

/** Render ticket choices and their actions together, or show the player's ticket collection. */
export function objectiveHand(v: TableView, d: Draft) {
  const s = v.state, opening = s.hand.opening !== "ready", offer = offerFor(s);
  if (d.ticketView.open && !opening) {
    return `<div class="section-heading"><h2>${t("Your tickets")}</h2>
      <button class="action" data-do="back-to-cards">${offer.length ? t("Back to offer") : t("Back to cards")}</button></div>
      <div class="objective-cards">${s.hand.objectives.map(c => ticket(c, d, true)).join("")}</div>`;
  }
  if (!offer.length) return;
  const minimum = opening ? 2 : 1;
  const canChoose = v.connected && (opening ? s.openingPlayerId : s.currentPlayerId) === s.playerId;
  const canExchange = canChoose && d.tickets.size > 0 && d.tickets.size <= s.objectiveDeck.drawCount;
  return `<section class="ticket-offer" aria-labelledby="offer-title"><div class="section-heading">
    <h2 id="offer-title">${opening ? t("Opening objectives") : t("Choose objectives")}</h2>
    ${opening ? "" : `<button class="action" data-do="view-tickets">${t("Your tickets")} (${s.hand.objectives.length})</button>`}</div>
    <p class="offer-hint">${t("Keep at least {n}.", { n: minimum })}${opening && s.hand.opening === "dealt" ? " " + t("You may exchange selected tickets once.") : ""}</p>
    <div class="objective-cards">${offer.map(c => ticket(c, d, false)).join("")}</div>
    <div class="action-row"><button class="primary" data-do="keep" ${canChoose && d.tickets.size >= minimum ? "" : "disabled"}>${t("Keep {n} selected", { n: d.tickets.size })}</button>
    ${opening && s.hand.opening === "dealt" ? `<button class="action" data-do="exchange" ${canExchange ? "" : "disabled"}>${t("Exchange selected")}</button>` : ""}</div></section>`;
}
