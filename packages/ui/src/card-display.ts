import { count, t } from "./i18n";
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
      aria-label="${t("Take {suit} train card", { suit: title(suit).toLowerCase() })}">${face(suit)}</button>`;
  }).join("");
  return `<h2>${t("Card market")}</h2><div class="market-stack">
    <button data-do="blind" class="deck-back" ${picking && left ? "" : "disabled"} aria-label="${t("Draw blind train card")}"><b>${t("Train deck")}</b><span>${!s.trainDeck.drawCount && s.trainDeck.discardCount ? t("Refill from discards") : count(s.trainDeck.drawCount, "1 card", "{n} cards")}</span></button>
    <div class="face-up-cards">${faces || `<span class="empty">${t("Market empty")}</span>`}</div>
    <button data-do="objectives" class="deck-back tickets-back" ${online && fresh && s.objectiveDeck.drawCount ? "" : "disabled"}><b>${t("Objectives")}</b><span>${count(s.objectiveDeck.drawCount, "1 ticket", "{n} tickets")}</span></button>
    <button data-do="discards" class="deck-back discard-back" aria-haspopup="dialog"><b>${t("Discard pile")}</b><span>${count(s.trainDeck.discardCount, "1 card", "{n} cards")} · ${t("View")}</span></button></div>`;
}

/** Show each physical discard once, from the top card down. */
export function discardContents(s: PlayerState) {
  if (!s.trainDeck.discardCount) return `<p>${t("The discard pile is empty.")}</p>`;
  if (!s.discardedTrainCards) return `<p>${t("This host shares the discard count only.")}</p>`;
  return `<p>${count(s.trainDeck.discardCount, "1 card", "{n} cards")} · ${t("Newest first")}</p><ol class="discard-cards">${[...s.discardedTrainCards].reverse().map(card => {
    const suit = suitOf(card);
    return `<li class="train-face" style="--card:${suits[suit]}">${face(suit)}</li>`;
  }).join("")}</ol>`;
}

/** Lay out owned train suits and the ticket wallet after the opening selection. */
export function handCards(s: PlayerState, payment: Set<string>, canSelect: boolean, unlimited = false) {
  const pending = s.pendingUnderground, reserved = new Set(pending?.baseCards.map(c => c.id));
  const grouped = (Object.keys(suits) as Suit[]).map(suit => {
    const cards = s.hand.trainCards.filter(c => suitOf(c) === suit);
    if (!cards.length) return "";
    const selected = cards.filter(c => payment.has(c.id) || reserved.has(c.id)).length;
    const eligible = canSelect && cards.some(c => !reserved.has(c.id)) && (!pending || suit === "locomotive" || suit === pending.color);
    const controls = selected && eligible ? `<button type="button" class="quantity minus" data-step="-1" data-color="${suit}" aria-label="${t("Remove one {suit}", { suit: title(suit).toLowerCase() })}">−</button>
      <button type="button" class="quantity plus" data-step="1" data-color="${suit}" aria-label="${t("Add one {suit}", { suit: title(suit).toLowerCase() })}" ${selected >= cards.length ? "disabled" : ""}>+</button>` : "";
    return `<div class="hand-suit"><button class="train-face hand-card" data-suit="${suit}" style="--card:${suits[suit]}" ${eligible ? "" : "disabled"}
      aria-pressed="${selected > 0}" aria-label="${title(suit)}, ${unlimited ? t("unlimited") : t("{n} owned", { n: cards.length })}, ${count(selected, "1 selected", "{n} selected")}">
      ${face(suit, `<b class="owned-count">${unlimited ? "∞" : "×" + cards.length}</b>`)}<span class="selected-count">${count(selected, "1 selected", "{n} selected")}</span></button>${controls}</div>`;
  }).join("");
  const ticketCount = s.hand.objectives.length;
  return `<div class="section-heading"><h2>${t("Your cards")}</h2><span>${unlimited ? t("Unlimited train cards") : count(s.hand.trainCards.length, "1 train card", "{n} train cards")}</span></div>
    <div class="hand-cards">${grouped}<button class="train-face hand-card ticket-wallet" data-do="view-tickets" aria-label="${t("View your tickets ({n})", { n: ticketCount })}" ${ticketCount ? "" : "disabled"}>
      <span class="face-title">${t("Tickets")}</span><b class="owned-count">×${ticketCount}</b>
      <svg viewBox="0 0 72 36" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5">
        <g transform="rotate(-8 36 18)"><rect x="13" y="5" width="42" height="24" rx="3" fill="#e7d8b4"/></g>
        <path d="M19 10h41v6a4 4 0 0 0 0 8v6H19v-6a4 4 0 0 0 0-8Z" fill="#f7edd2"/>
        <path d="M49 11v18" stroke-dasharray="2 2"/><circle cx="27" cy="23" r="2"/><circle cx="41" cy="17" r="2"/><path d="m29 22 10-4"/></svg>
      <span class="selected-count">${ticketCount ? t("View tickets") : t("None kept yet")}</span></button></div>`;
}
