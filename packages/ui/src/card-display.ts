import type { PlayerState } from "@railway-winds/connection";
import { esc, suitOf, suits, title, trainArt, type Suit } from "./cards";

/** The market, hand and discard viewer use the same face for a given suit. */
function face(suit: Suit, count = "") {
  return `<span class="face-title">${title(suit)}</span>${count}${trainArt}`;
}

/** The face-down deck, visible cards, objectives and public discard pile in table order. */
export function market(s: PlayerState, online: boolean, fresh: boolean) {
  const picking = online && s.currentPlayerId === s.playerId && s.trainCardPicksRemaining > 0;
  const left = s.trainDeck.drawCount + s.trainDeck.discardCount;
  const faces = s.visibleTrainCards.map(card => {
    const suit = suitOf(card), disabled = !picking || (suit === "locomotive" && s.trainCardPicksRemaining < 2);
    return `<button class="train-face market-face" data-buy="${esc(card.id)}" style="--card:${suits[suit]}" ${disabled ? "disabled" : ""}
      aria-label="Take ${suit} train card">${face(suit)}</button>`;
  }).join("");
  return `<h2>Card market</h2><div class="market-stack">
    <button data-do="blind" class="deck-back" ${picking && left ? "" : "disabled"} aria-label="Draw blind train card"><b>Train deck</b><span>${!s.trainDeck.drawCount && s.trainDeck.discardCount ? "Refill from discards" : s.trainDeck.drawCount + " cards"}</span></button>
    <div class="face-up-cards">${faces || '<span class="empty">Market empty</span>'}</div>
    <button data-do="objectives" class="deck-back tickets-back" ${online && fresh && s.objectiveDeck.drawCount ? "" : "disabled"}><b>Objectives</b><span>${s.objectiveDeck.drawCount} tickets</span></button>
    <button data-do="discards" class="deck-back discard-back" aria-haspopup="dialog"><b>Discard pile</b><span>${s.trainDeck.discardCount} cards · View</span></button></div>`;
}

/** Show each physical discard once, from the top card down. */
export function discardContents(s: PlayerState) {
  if (!s.trainDeck.discardCount) return "<p>The discard pile is empty.</p>";
  if (!s.discardedTrainCards) return "<p>This host shares the discard count only.</p>";
  return `<p>${s.trainDeck.discardCount} cards · Newest first</p><ol class="discard-cards">${[...s.discardedTrainCards].reverse().map(card => {
    const suit = suitOf(card);
    return `<li class="train-face" style="--card:${suits[suit]}">${face(suit)}</li>`;
  }).join("")}</ol>`;
}

/** Show one illustrated card per owned suit, including cards reserved by a pending tunnel. */
export function handCards(s: PlayerState, payment: Set<string>, canSelect: boolean) {
  const pending = s.pendingUnderground, reserved = new Set(pending?.baseCards.map(c => c.id));
  const grouped = (Object.keys(suits) as Suit[]).map(suit => {
    const cards = s.hand.trainCards.filter(c => suitOf(c) === suit);
    if (!cards.length) return "";
    const selected = cards.filter(c => payment.has(c.id) || reserved.has(c.id)).length;
    const eligible = canSelect && cards.some(c => !reserved.has(c.id)) && (!pending || suit === "locomotive" || suit === pending.color);
    return `<button class="train-face hand-card" data-suit="${suit}" style="--card:${suits[suit]}" ${eligible ? "" : "disabled"}
      aria-pressed="${selected > 0}" aria-label="${title(suit)}, ${cards.length} owned, ${selected} selected">
      ${face(suit, `<b class="owned-count">×${cards.length}</b>`)}<span class="selected-count">${selected} selected</span></button>`;
  }).join("");
  return `<div class="section-heading"><h2>Your train cards</h2><span>${s.hand.trainCards.length} in hand</span></div>
    <div class="hand-cards">${grouped || '<span class="empty">Your hand is empty.</span>'}</div>`;
}
