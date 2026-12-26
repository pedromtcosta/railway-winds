import type { PlayerState } from "@railway-winds/connection";
import type { Route } from "@railway-winds/game-engine";
import { europeMap } from "@railway-winds/game-engine/maps";
import { available, esc, liveries, routeName, suggest, suitOf, suits, title, trainArt } from "./cards";
import { handCards } from "./card-display";
import { freshTicketView, objectiveHand, type TicketView } from "./ticket-hand";
import { scenes } from "./scenes";
import type { TableView } from "./session-types";

export interface Draft {
  task?: "route" | "station";
  target: string;
  payment: Set<string>;
  tickets: Set<string>;
  ticketView: TicketView;
  loans: Map<string, string>;
}
export const blank = (): Draft => ({ target: "", payment: new Set(), tickets: new Set(), ticketView: freshTicketView(), loans: new Map() });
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

/** Show the current ticket choice or collection before falling back to the train hand. */
export function hand(v: TableView, d: Draft) {
  const s = v.state;
  return objectiveHand(v, d) ?? handCards(s, d.payment, v.connected && (freshTurn(s) || !!s.pendingUnderground));
}

function paymentSummary(d: Draft, cost: number) {
  return `<p class="hint">Select suits in your hand to change the payment. <b>${d.payment.size} / ${cost} selected</b></p>`;
}
function routeLabel(r: Route) {
  const detail = r.type === "ferry" ? ` ferry · ${r.requiredLocomotives} loco min.` : r.type === "underground" ? " tunnel" : "";
  return `${routeName(r)} · ${r.length} ${r.color}${detail}${r.id.endsWith("#2") ? " · track 2" : ""}`;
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
  const pending = s.pendingUnderground;
  if (pending) return `<h3>Tunnel surcharge</h3><p>${esc(routeName(pending.route))} · Pay ${pending.extraCost} additional ${esc(pending.color)} or eligible wild card(s).</p>
    <div class="revealed">${pending.revealed.map(c => `<span style="--card:${suits[suitOf(c)]}">${title(suitOf(c))}</span>`).join("")}</div>
    ${paymentSummary(d, pending.extraCost)}<div class="action-row">${button("extra", "Pay & build", d.payment.size !== pending.extraCost, true)}${button("decline", "Decline claim")}</div>`;
  if (s.trainCardPicksRemaining === 1) return "<h3>Second train card</h3><p>Draw blind or take a visible colored card.</p>";
  return s.canPass ? button("pass", "Pass turn", false, true) : "";
}

/** Validate the selected physical payment before offering either construction action. */
function construction(v: TableView, d: Draft) {
  const s = v.state, active = v.connected && freshTurn(s);
  const track = d.task === "route" ? routeFor(d.target) : undefined;
  const city = d.task === "station" ? d.target : "";
  const rules = v.rules.stationRules, cost = stationCost(v);
  const paid = s.hand.trainCards.filter(c => d.payment.has(c.id));
  const colors = new Set(paid.flatMap(c => c.type === "colored" ? [c.color] : []));
  const validRoute = active && track && available(track, s, routes) && paid.length === track.length &&
    suggest(paid, track.length, track.color, track.type === "ferry" ? track.requiredLocomotives : 0).length === track.length;
  const validStation = active && city && cityNames.includes(city) && !s.stations.some(st => st.city.name === city) &&
    rules && paid.length === cost && (!rules.requireSameColor || colors.size <= 1) && (rules.allowLocomotives || paid.every(c => c.type === "colored"));
  const trackOptions = active ? routes.map(r => option(r.id, routeLabel(r), d.target)).join("") : "";
  const cityOptions = active ? cityNames.map(c => option(c, c, d.target)).join("") : "";
  return `<section class="construction"><label class="field">Map selection<select id="map-target" ${active ? "" : "disabled"}>
    <option value="">Select a track or city</option><optgroup label="Tracks">${trackOptions}</optgroup><optgroup label="Cities">${cityOptions}</optgroup></select></label>
    ${active && d.target ? paymentSummary(d, track?.length ?? cost ?? 0) : ""}
    <div class="build-actions">${button("claim", "Build connection", !validRoute, true)}${button("build-station", "Build station", !validStation, true)}</div></section>`;
}
function scores(s: PlayerState) {
  return `<h3>${esc(s.result?.playerIds.join(" & ") ?? "")} ${s.result?.status === "draw" ? "draw" : "wins"}</h3>
    ${[...(s.scores ?? [])].sort((a, b) => b.total - a.total).map(p => `<details class="score"><summary>${esc(p.playerId)} <b>${Number(p.total.toFixed(2))} pts</b></summary>
    <p>Connections ${p.routePoints} · Objectives ${p.objectivePoints} · Longest route ${p.longestRoutePoints.toFixed(1)} · Unbuilt stations ${p.unusedStationPoints}</p>
    ${p.objectives.map(t => `<p>${t.completed ? "✓" : "×"} ${esc(t.objective.endpoints.map(c => c.name).join(" – "))} · ${t.points}</p>`).join("")}</details>`).join("")}`;
}
/** Public seating order doubles as the private perspective picker in the playground. */
function roster(v: TableView) {
  const s = v.state, practice = v.mode === "playground";
  const active = s.openingPlayerId ?? s.currentPlayerId;
  return `<section class="players"><div class="section-heading"><h3>Players</h3>${practice ? "<span>Select to view as</span>" : ""}</div>
    ${s.players.map((p, i) => {
      const moving = p.id === active || s.pendingStationPlayers.includes(p.id);
      const row = `<i style="background:${liveries[i]}"></i><span><b>${esc(p.id)}</b>
        <small>${p.trains} trains · ${p.trainCards} cards · ${p.objectives} tickets</small></span>${moving ? '<em>Turn</em>' : ""}`;
      return practice ? `<button class="roster" data-view-seat="${esc(p.id)}" aria-pressed="${p.id === s.playerId}">${row}</button>` : `<div class="roster">${row}</div>`;
    }).join("")}</section>`;
}
/** Render the sidebar from the signed-in seat, using public counts for the other players. */
export function desk(v: TableView, d: Draft) {
  const s = v.state, me = s.players.find(p => p.id === s.playerId)!;
  const decision = turn(v, d);
  const practice = v.mode === "playground";
  const stationsLeft = (v.rules.stationRules?.costs.length ?? 0) - s.stations.filter(st => st.playerId === s.playerId).length;
  const routePoints = s.claimedRoutes.filter(c => c.playerId === s.playerId).reduce((points, c) => {
    const track = routeFor(c.routeId);
    return points + (track ? v.rules.endgame.routePoints[track.length] ?? 0 : 0);
  }, 0);
  return `${practice ? `<div class="scenario"><label>Practice scenario<select id="scene">${Object.entries(scenes).map(([k, name]) => option(k, name, v.scene!)).join("")}</select></label>${button("restart", "Reset")}</div>` : ""}
    <div class="seat-banner"><div><span>${phaseNames[s.phase]} ${s.finalTurnsRemaining ? " · " + s.finalTurnsRemaining + " turns left" : ""}</span>
    <h2><i style="background:${liveries[s.players.findIndex(p => p.id === s.playerId)]}"></i>${esc(s.playerId)}</h2></div><div class="pieces"><b>${me.trains}</b><span>trains left</span></div></div>
    <div class="seat-stats"><span>${routePoints} track points</span><span>${stationsLeft} stations left</span></div>
    ${roster(v)}${construction(v, d)}${decision ? `<section class="desk-body">${decision}</section>` : ""}
    <footer class="table-tools">${v.invites?.length ? `<h3>Seat invitations</h3>${v.invites.map(([id], i) => button("copy-" + i, "Copy invite for " + esc(id))).join(" ")}` : ""}
    ${button("leave", v.mode === "host" ? "End hosted game" : "Leave table")}</footer>`;
}
export function lobby() {
  return `<div class="lobby"><div class="lobby-art" aria-hidden="true">${trainArt}</div><h2>Take a seat</h2>
    <p>Host a game on your machine, or join a friend with a private invitation.</p>
    ${button("host", "Host a table", false, true)}${button("guest", "Join with an invite")}${button("solo", "Start a solo game")}
    <hr><h3>Playground</h3><p>Try both seats with prepared hands and replay any move from the start of a scenario.</p>
    <a href="/playground">Open playground ↗</a></div>`;
}
