import type { PlayerState } from "@railway-winds/connection";
import { esc, suitOf, suits, title, trainArt } from "./cards";
import type { TableView } from "./session-types";

/** Each opening selection and each full game turn has one cue for the active local seat. */
export function turnCue(view: TableView) {
  const s = view.state;
  if (!view.connected || (s.openingPlayerId ?? s.currentPlayerId) !== s.playerId) return;
  return JSON.stringify([s.playerId, s.phase === "opening" ? "opening" : s.turnNumber ?? "turn"]);
}

/** Older hosts expose a pending reveal only to its claimant. */
export function revealFor(s: PlayerState) {
  if (s.tunnelReveal) return s.tunnelReveal;
  if (s.pendingUnderground) return { ...s.pendingUnderground, revision: s.revision, status: "payment-required" as const };
}

/** Render the actual draws, with each surcharge match identified by text as well as color. */
export function revealCards(reveal: NonNullable<ReturnType<typeof revealFor>>) {
  return reveal.revealed.map((card, index) => {
    const suit = suitOf(card), match = suit === "locomotive" || suit === reveal.color;
    return `<li class="tunnel-card" style="--delay:${index * 240}ms;--card:${suits[suit]}">
      <div class="tunnel-back deck-back" aria-hidden="true">Train deck</div>
      <div class="train-face"><b class="face-title">${title(suit)}</b>${trainArt}
      <span>${match ? "+1 extra card" : "No match"}</span></div></li>`;
  }).join("");
}

/** Offer physical cards from the hand, excluding the reserved base payment and surplus copies of each suit. */
export function tunnelDecision(v: TableView, reveal: NonNullable<ReturnType<typeof revealFor>>) {
  const p = v.state.pendingUnderground;
  if (reveal.status !== "payment-required") {
    const text = { built: reveal.extraCost ? "Payment accepted. Connection built." : "No extra cards needed. Connection built.",
      declined: "Claim declined. The turn has ended.", unaffordable: "Too few matching cards. The player keeps their hand and the turn ends." };
    return `<p>${text[reveal.status]}</p>`;
  }
  if (!p || !v.connected) return `<p>Waiting for ${esc(reveal.playerId)} to decide.</p>`;
  const reserved = new Set(p.baseCards.map(c => c.id));
  const eligible = v.state.hand.trainCards.filter(c => !reserved.has(c.id) && (c.type === "locomotive" || suitOf(c) === p.color));
  const choices = [...new Set(eligible.map(suitOf))].map(suit => {
    const cards = eligible.filter(c => suitOf(c) === suit).slice(0, p.extraCost);
    return cards.map((card, index) => `<label class="tunnel-choice" style="--card:${suits[suit]}"><input type="checkbox"
      data-tunnel-card value="${esc(card.id)}">${title(suit)}${cards.length > 1 ? " " + (index + 1) : ""}</label>`).join("");
  }).join("");
  return `<fieldset><legend>Choose ${p.extraCost} extra ${p.extraCost === 1 ? "card" : "cards"} to build</legend>
    <div class="tunnel-choices">${choices}</div></fieldset><div class="action-row">
    <button class="primary" data-do="extra" disabled>Pay &amp; build</button>
    <button class="action" data-do="decline">Decline &amp; end turn</button></div>`;
}
