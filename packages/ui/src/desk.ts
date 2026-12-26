import type { PlayerState } from "@railway-winds/connection";
import type { ObjectiveCard, Route } from "@railway-winds/game-engine";
import { europeMap } from "@railway-winds/game-engine/maps";
import { available, esc, liveries, routeName, suitOf, suits, title, trainArt } from "./cards";
import { scenes } from "./scenes";
import type { TableView } from "./session-types";

export interface Draft {
  tab: "turn" | "tickets" | "table";
  task?: "route" | "station";
  target: string;
  payment: Set<string>;
  tickets: Set<string>;
  previewTicket?: string;
  loans: Map<string, string>;
}
export const blank = (): Draft => ({ tab: "turn", target: "", payment: new Set(), tickets: new Set(), loans: new Map() });
export const routes = europeMap.routes;
export const cityNames = [...new Set(routes.flatMap(r => r.endpoints.map(c => c.name)))].sort();
export const freshTurn = (s: PlayerState) => s.playerId === s.currentPlayerId && s.trainCardPicksRemaining === 2 &&
  !s.hand.offeredObjectives.length && !s.pendingUnderground;
export const routeFor = (id: string) => routes.find(r => r.id === id);
const phaseNames = { opening: "Opening deal", turns: "In play", "final-round": "Final round", scoring: "Station choices", finished: "Final scores" };
const button = (action: string, label: string, off = false, primary = false) =>
  `<button type="button" class="${primary ? "primary" : "action"}" data-do="${action}" ${off ? "disabled" : ""}>${label}</button>`;
const option = (id: string, label: string, current: string) => `<option value="${esc(id)}" ${id === current ? "selected" : ""}>${esc(label)}</option>`;
export const stationCost = (v: TableView) => v.rules.stationRules?.costs[v.state.stations.filter(s => s.playerId === v.state.playerId).length];

/** The offer order keeps each checkbox and map ink paired as other tickets are toggled. */
const inks = ["#ce2870", "#007cc9", "#cf5900", "#008571"];
const ticketInk = (index: number) => inks[index % inks.length];
const offerFor = (s: PlayerState) => s.phase === "opening" && s.openingPlayerId === s.playerId ? s.hand.objectives : s.hand.offeredObjectives;

/** A pending choice can show several tickets. An owned-ticket preview always shows one. */
export function highlightedTickets(s: PlayerState, d: Draft) {
  const offer = offerFor(s);
  const choosing = d.tab === "turn" && offer.length > 0;
  return (choosing ? offer : s.hand.objectives).flatMap((card, index) =>
    (choosing ? d.tickets.has(card.id) : d.previewTicket === card.id) ? [{ card, ink: ticketInk(index) }] : []);
}

/** Pair each map highlight with the ink on its ticket control. */
function ticket(card: ObjectiveCard, index: number, checked: boolean, owned = false) {
  const text = `<span class="ticket-stops">${esc(card.endpoints[0].name)} <i>—</i> ${esc(card.endpoints[1].name)}</span>
    <strong>${card.points}<small> pts</small></strong>`;
  return `<label class="ticket" style="--ticket-ink:${ticketInk(index)}"><input type="checkbox" ${owned ? "data-preview" : "data-ticket"}="${esc(card.id)}"
    ${checked ? "checked" : ""}>${text}</label>`;
}
/** Source decks and the five live market slots, with engine turn limits reflected in the controls. */
export function market(s: PlayerState, online: boolean) {
  const picking = online && s.currentPlayerId === s.playerId && s.trainCardPicksRemaining > 0;
  const left = s.trainDeck.drawCount + s.trainDeck.discardCount;
  const faces = s.visibleTrainCards.map(card => {
    const suit = suitOf(card), disabled = !picking || (suit === "locomotive" && s.trainCardPicksRemaining < 2);
    return `<button class="market-card" data-buy="${esc(card.id)}" style="--card:${suits[suit]}" ${disabled ? "disabled" : ""}
      aria-label="Take ${suit} train card"><span>${title(suit)}</span>${trainArt}</button>`;
  }).join("");
  return `<div class="section-heading"><h2>Card market</h2><span>${s.trainDeck.discardCount} discarded</span></div>
    <div class="market-row"><button data-do="blind" class="deck-back" ${picking && left ? "" : "disabled"} aria-label="Draw blind train card"><b>Train deck</b><span>${s.trainDeck.drawCount === 0 && s.trainDeck.discardCount ? "Refill from discards" : s.trainDeck.drawCount + " cards"}</span></button>
    <div class="market-faces">${faces || '<span class="empty">Market empty</span>'}</div>
    <button data-do="objectives" class="deck-back tickets-back" ${online && freshTurn(s) && s.objectiveDeck.drawCount ? "" : "disabled"}><b>Objectives</b><span>${s.objectiveDeck.drawCount} tickets</span></button></div>`;
}
/** Group physical train cards by suit while allowing the player to allocate exact payment counts. */
function hand(v: TableView, d: Draft) {
  const s = v.state, reserved = new Set(s.pendingUnderground?.baseCards.map(c => c.id));
  const grouped = Object.entries(suits).map(([suit, color]) => {
    const all = s.hand.trainCards.filter(c => suitOf(c) === suit);
    if (!all.length) return "";
    const selected = all.filter(c => d.payment.has(c.id)).length;
    const eligible = all.some(c => !reserved.has(c.id) && (!s.pendingUnderground || suit === "locomotive" || suit === s.pendingUnderground.color));
    const enabled = v.connected && (d.task || s.pendingUnderground) && eligible;
    const label = `<span class="swatch" style="--swatch:${color}"></span><span>${title(suit)}</span><b>${selected ? `${selected}/` : ""}${all.length}</b>`;
    return enabled ? `<button data-suit="${suit}" aria-label="Select ${suit} payment cards" aria-pressed="${selected > 0}">${label}</button>` : `<span>${label}</span>`;
  }).join("");
  return `<section class="hand" id="hand"><div class="section-heading"><h3>Your train cards</h3><span>${s.hand.trainCards.length} in hand</span></div>
    <div class="suits">${grouped || '<span class="empty">Your hand is empty.</span>'}</div></section>`;
}
function paymentSummary(d: Draft, cost: number) {
  return `<p class="hint">Select suits in your hand to change the payment. <b>${d.payment.size} / ${cost} selected</b></p>`;
}
function routeLabel(r: Route) {
  return `${routeName(r)} · ${r.length} ${r.color}${r.type === "ferry" ? " ferry" : r.type === "underground" ? " tunnel" : ""}${r.id.endsWith("#2") ? " · track 2" : ""}`;
}
/** Pending and full-turn decisions share the same personalized state in all modes. */
function turn(v: TableView, d: Draft) {
  const s = v.state;
  if (!v.connected) return '<h3>Connection lost</h3><p>Leave this seat and rejoin with your private invitation.</p>';
  if (s.phase === "finished") return scores(s);
  if (s.phase === "scoring") {
    if (!s.pendingStationPlayers.includes(s.playerId)) return "<h3>Waiting for station choices</h3>";
    const cities = [...new Set(s.stationOptions.map(o => o.cityName))];
    return `<h3>Use your stations</h3><p>Borrow one adjacent track per station for your objectives.</p>${cities.map(city =>
      `<label class="field">${esc(city)}<select data-loan="${esc(city)}"><option value="">Skip this station</option>${s.stationOptions.filter(o => o.cityName === city).map(o => option(o.routeId, routeName(routeFor(o.routeId)!), d.loans.get(city) ?? "")).join("")}</select></label>`).join("")}${button("loans", "Confirm station choices", false, true)}`;
  }
  const active = s.openingPlayerId ?? s.currentPlayerId;
  if (active !== s.playerId) return `<h3>Waiting for ${esc(active ?? "the table")}</h3><p>You can inspect your tickets and the board.</p>`;
  const opening = s.phase === "opening";
  if (opening || s.hand.offeredObjectives.length) {
    const offer = offerFor(s), min = opening ? 2 : 1;
    return `<h3>${opening ? "Opening objectives" : "Choose objectives"}</h3><p>Keep at least ${min}.${opening && s.hand.opening === "dealt" ? " You may exchange selected tickets once before keeping." : ""}</p>
      <div class="ticket-list">${offer.map((t, i) => ticket(t, i, d.tickets.has(t.id))).join("")}</div><div class="action-row">${button("keep", `Keep ${d.tickets.size} selected`, d.tickets.size < min, true)}
      ${opening && s.hand.opening === "dealt" ? button("exchange", "Exchange selected", !d.tickets.size || d.tickets.size > s.objectiveDeck.drawCount) : ""}</div>`;
  }
  const pending = s.pendingUnderground;
  if (pending) return `<h3>Tunnel surcharge</h3><p>${esc(routeName(pending.route))} · Pay ${pending.extraCost} additional ${esc(pending.color)} or eligible wild card(s).</p>
    <div class="revealed">${pending.revealed.map(c => `<span style="--card:${suits[suitOf(c)]}">${title(suitOf(c))}</span>`).join("")}</div>
    ${paymentSummary(d, pending.extraCost)}<div class="action-row">${button("extra", "Pay & build", d.payment.size !== pending.extraCost, true)}${button("decline", "Decline claim")}</div>`;
  if (d.task === "route" && freshTurn(s)) {
    const choices = routes.filter(r => available(r, s, routes)), route = routeFor(d.target);
    return `<div class="section-heading"><h3>Build a connection</h3>${button("back", "Back")}</div><label class="field">Track<select id="target"><option value="">Choose a track on the map</option>${choices.map(r => option(r.id, routeLabel(r), d.target)).join("")}</select></label>
      ${route ? `<p>${route.length} spaces · ${title(route.type)} · ${route.color === "grey" ? "One matching color" : title(route.color)}${route.type === "ferry" ? ` · ${route.requiredLocomotives} locomotive(s) required` : ""}.</p>${paymentSummary(d, route.length)}${button("claim", "Build connection", d.payment.size !== route.length, true)}` : ""}`;
  }
  if (d.task === "station" && freshTurn(s)) {
    const cost = stationCost(v);
    return `<div class="section-heading"><h3>Build a station</h3>${button("back", "Back")}</div>
      <label class="field">City<select id="target"><option value="">Choose a city on the map</option>${cityNames.filter(c => !s.stations.some(st => st.city.name === c)).map(c => option(c, c, d.target)).join("")}</select></label>
      ${cost !== undefined ? `${paymentSummary(d, cost)}${button("build-station", "Build station", !d.target || d.payment.size !== cost, true)}` : ""}`;
  }
  return `<h3>${s.trainCardPicksRemaining === 1 ? "Second train card" : "Choose your move"}</h3><p>${s.trainCardPicksRemaining === 1 ?
    "Draw blind or take a visible colored card." : "Draw from the market below the map, or spend matching cards to build."}</p>
    ${freshTurn(s) ? `<div class="move-list">${button("route", "Build a connection <i>↗</i>")}${button("station", "Build a station <i>⌂</i>", stationCost(v) === undefined)}
      ${button("objectives", "Draw objectives <i>＋</i>", !s.objectiveDeck.drawCount)}${s.canPass ? button("pass", "Pass turn", false, true) : ""}</div>` : ""}`;
}
function scores(s: PlayerState) {
  return `<h3>${esc(s.result?.playerIds.join(" & ") ?? "")} ${s.result?.status === "draw" ? "draw" : "wins"}</h3>
    ${[...(s.scores ?? [])].sort((a, b) => b.total - a.total).map(p => `<details class="score"><summary>${esc(p.playerId)} <b>${Number(p.total.toFixed(2))} pts</b></summary>
    <p>Connections ${p.routePoints} · Objectives ${p.objectivePoints} · Longest route ${p.longestRoutePoints.toFixed(1)} · Unbuilt stations ${p.unusedStationPoints}</p>
    ${p.objectives.map(t => `<p>${t.completed ? "✓" : "×"} ${esc(t.objective.endpoints.map(c => c.name).join(" – "))} · ${t.points}</p>`).join("")}</details>`).join("")}`;
}
function roster(v: TableView) {
  const s = v.state;
  return `<h3>Seating order</h3>${s.players.map((p, i) => `<div class="roster"><i style="background:${liveries[i]}"></i><b>${esc(p.id)}</b><span>${p.trains} trains · ${p.trainCards} cards · ${p.objectives} tickets</span></div>`).join("")}
    ${v.invites?.length ? `<h3>Private seat invitations</h3><p>Share each invitation only with its player.</p>${v.invites.map(([id], i) => button("copy-" + i, "Copy invite for " + esc(id))).join(" ")}` : ""}
    ${button("leave", v.mode === "host" ? "End hosted game" : "Leave table")}`;
}
/** Render the sidebar from the signed-in seat, using public counts for the other players. */
export function desk(v: TableView, d: Draft) {
  const s = v.state, me = s.players.find(p => p.id === s.playerId)!;
  const active = s.openingPlayerId ?? s.currentPlayerId ?? s.pendingStationPlayers[0];
  const practice = v.mode === "playground";
  const stationsLeft = (v.rules.stationRules?.costs.length ?? 0) - s.stations.filter(st => st.playerId === s.playerId).length;
  const routePoints = s.claimedRoutes.filter(c => c.playerId === s.playerId).reduce((points, c) => {
    const track = routeFor(c.routeId);
    return points + (track ? v.rules.endgame.routePoints[track.length] ?? 0 : 0);
  }, 0);
  return `${practice ? `<div class="scenario"><label>Practice scenario<select id="scene">${Object.entries(scenes).map(([k, name]) => option(k, name, v.scene!)).join("")}</select></label>${button("restart", "Reset")}</div>
    <div class="seat-picker" role="group" aria-label="View as player"><span>View as</span>${s.players.map(p =>
      `<button type="button" data-view-seat="${esc(p.id)}" aria-pressed="${p.id === s.playerId}">${esc(p.id)}</button>`).join("")}</div>` : ""}
    <div class="seat-banner"><div><span>${phaseNames[s.phase]} ${s.finalTurnsRemaining ? " · " + s.finalTurnsRemaining + " turns left" : ""}</span>
    <h2><i style="background:${liveries[s.players.findIndex(p => p.id === s.playerId)]}"></i>${esc(s.playerId)}</h2></div><div class="pieces"><b>${me.trains}</b><span>trains left</span></div></div>
    <div class="seat-stats"><span>${routePoints} track points</span><span>${stationsLeft} stations left</span></div>
    <div class="desk-tabs" role="group" aria-label="Player desk views">${(["turn", "tickets", "table"] as const).map(t => `<button data-tab="${t}" aria-pressed="${t === d.tab}">${t === "turn" ? (s.phase === "finished" ? "Scores" : "Turn") : t === "tickets" ? "Tickets · " + s.hand.objectives.length : "Table"}</button>`).join("")}</div>
    <div class="desk-body">${d.tab === "turn" ? turn(v, d) : d.tab === "table" ? roster(v) : `<h3>Your objectives</h3><p>Select a ticket to show its cities on the map.</p><div class="ticket-list">${s.hand.objectives.map((c, i) => ticket(c, i, d.previewTicket === c.id, true)).join("")}</div>`}</div>
    ${hand(v, d)}<div class="turn-order" aria-label="Seating order">${s.players.map((p, i) => `<span data-seat="${esc(p.id)}" class="${p.id === active ? "active" : ""}"><i style="background:${liveries[i]}"></i>${esc(p.id)}</span>`).join("")}</div>`;
}
export function lobby() {
  return `<div class="lobby"><div class="lobby-art" aria-hidden="true">${trainArt}</div><h2>Take a seat</h2>
    <p>Host a game on your machine, or join a friend with a private invitation.</p>
    ${button("host", "Host a table", false, true)}${button("guest", "Join with an invite")}${button("solo", "Start a solo game")}
    <hr><h3>Playground</h3><p>Try both seats with prepared hands and replay any move from the start of a scenario.</p>
    <a href="/playground">Open playground ↗</a></div>`;
}
