import { count, placeName, playerName, t } from "./i18n";
import type { PlayerState } from "@railway-winds/connection";
import type { Route } from "@railway-winds/game-engine";
import { europeMap } from "@railway-winds/game-engine/maps";
import { available, esc, liveries, routeName, suggest, title, trainArt } from "./cards";
import { handCards } from "./card-display";
import { freshTicketView, objectiveHand, type TicketView } from "./ticket-hand";
import { scenes } from "./scenes";
import type { TableView } from "./session-types";

export interface Draft {
  task?: "route" | "station";
  target: string;
  payment: Set<string>;
  manualPayment?: boolean;
  tickets: Set<string>;
  ticketView: TicketView;
  loans: Map<string, string>;
  /** Clicked track awaiting a choice between stations at its two endpoints. */
  loanTrack?: string;
}
export const blank = (): Draft => ({ target: "", payment: new Set(), tickets: new Set(), ticketView: freshTicketView(), loans: new Map() });
export const routes = europeMap.routes;
export const cityNames = [...new Set(routes.flatMap(r => r.endpoints.map(c => c.name)))].sort();
export const freshTurn = (s: PlayerState) => s.playerId === s.currentPlayerId && s.trainCardPicksRemaining === 2 &&
  !s.hand.offeredObjectives.length && !s.pendingUnderground;
export const routeFor = (id: string) => routes.find(r => r.id === id);
const phaseNames = { opening: "Opening deal", turns: "In play", "final-round": "Final round", scoring: "Station choices", finished: "Final scores" } as const;
const button = (action: string, label: string, off = false, primary = false) =>
  `<button type="button" class="${primary ? "primary" : "action"}" data-do="${action}" ${off ? "disabled" : ""}>${label}</button>`;
const option = (id: string, label: string, current: string) => `<option value="${esc(id)}" ${id === current ? "selected" : ""}>${esc(label)}</option>`;
export const stationCost = (v: TableView) => v.rules.stationRules?.costs[v.state.stations.filter(s => s.playerId === v.state.playerId).length];

/** Show the current ticket choice or collection before falling back to the train hand. */
export function hand(v: TableView, d: Draft) {
  const s = v.state;
  return objectiveHand(v, d) ?? handCards(s, d.payment, v.connected && freshTurn(s), v.unlimitedCards);
}

function paymentSummary(d: Draft, cost: number) {
  return `<p class="hint">${t("Select suits in your hand to change the payment.")} <b>${t("{selected} / {cost} selected", { selected: d.payment.size, cost })}</b></p>`;
}
function routeLabel(r: Route) {
  const detail = r.type === "ferry" ? " " + t("ferry · {n} loco min.", { n: r.requiredLocomotives }) : r.type === "underground" ? " " + t("tunnel") : "";
  return `${routeName(r)} · ${r.length} ${title(r.color).toLowerCase()}${detail}${r.id.endsWith("#2") ? " · " + t("track 2") : ""}`;
}
/** Pending and full-turn decisions share the same personalized state in all modes. */
function turn(v: TableView, d: Draft) {
  const s = v.state;
  if (!v.connected) return `<h3>${t("Connection lost")}</h3>${v.manual ? button("guest", t("Paste a fresh invitation")) : button("rejoin", t("Rejoin table"))}`;
  if (s.phase === "finished") return button("standings", t("View final standings"));
  if (s.phase === "scoring") {
    if (!s.pendingStationPlayers.includes(s.playerId)) return `<h3>${t("Waiting for station choices")}</h3>`;
    const cities = [...new Set(s.stationOptions.map(o => o.cityName))];
    const route = d.loanTrack && routeFor(d.loanTrack);
    const chooseEnd = route ? `<fieldset class="loan-stations"><legend>${esc(t("Which station should borrow {route}?", { route: routeName(route) }))}</legend>
      ${s.stationOptions.filter(o => o.routeId === route.id).map(o =>
        `<button class="action" data-loan-city="${esc(o.cityName)}">${esc(placeName(o.cityName))}</button>`).join(" ")} ${button("cancel-loan-track", t("Cancel"))}</fieldset>` : "";
    return `<h3>${t("Use your stations")}</h3><p>${t("Click a highlighted connection to borrow it, then confirm your choices.")}</p>${chooseEnd}${cities.map(city =>
      `<label class="field">${esc(placeName(city))}<select data-loan="${esc(city)}"><option value="">${t("Skip this station")}</option>${s.stationOptions.filter(o => o.cityName === city).map(o => {
        const owner = s.claimedRoutes.find(claim => claim.routeId === o.routeId)!.playerId;
        return option(o.routeId, routeName(routeFor(o.routeId)!) + " · " + playerName(owner, v), d.loans.get(city) ?? "");
      }).join("")}</select></label>`).join("")}${button("loans", t("Confirm station choices"), !!route, true)}`;
  }
  const active = s.openingPlayerId ?? s.currentPlayerId;
  if (active !== s.playerId) return `<h3>${esc(t("Waiting for {player}", { player: active ? playerName(active, v) : t("the table") }))}</h3><p>${t("You can inspect your tickets and the board.")}</p>`;
  if (s.pendingUnderground) return button("inspect-tunnel", t("Review tunnel payment"), false, true);
  if (s.trainCardPicksRemaining === 1) return `<h3>${t("Second train card")}</h3><p>${t("Draw blind or take a visible colored card.")}</p>`;
  return s.canPass ? button("pass", t("Pass turn"), false, true) : "";
}

/** Validate the selected physical payment before offering either construction action. */
function construction(v: TableView, d: Draft) {
  const s = v.state, active = v.connected && freshTurn(s);
  const track = d.task === "route" ? routeFor(d.target) : undefined;
  const city = d.task === "station" ? d.target : "";
  const rules = v.rules.stationRules, cost = stationCost(v);
  const paid = s.hand.trainCards.filter(c => d.payment.has(c.id));
  const colors = new Set(paid.flatMap(c => c.type === "colored" ? [c.color] : []));
  const exactSelection = paid.length === d.payment.size;
  const validRoute = active && exactSelection && track && available(track, s, routes) && paid.length === track.length &&
    suggest(paid, track.length, track.color, track.type === "ferry" ? track.requiredLocomotives : 0).length === track.length;
  const validStation = active && exactSelection && city && cityNames.includes(city) && !s.stations.some(st => st.city.name === city) &&
    rules && paid.length === cost && (!rules.requireSameColor || colors.size <= 1) && (rules.allowLocomotives || paid.every(c => c.type === "colored"));
  const trackOptions = active ? routes.map(r => option(r.id, routeLabel(r), d.target)).join("") : "";
  const cityOptions = active ? cityNames.map(c => option(c, placeName(c), d.target)).join("") : "";
  return `<section class="construction"><label class="field">${t("Map selection")}<select id="map-target" ${active ? "" : "disabled"}>
    <option value="">${t("Select a track or city")}</option><optgroup label="${t("Tracks")}">${trackOptions}</optgroup><optgroup label="${t("Cities")}">${cityOptions}</optgroup></select></label>
    ${active && d.target ? paymentSummary(d, track?.length ?? cost ?? 0) : ""}
    <div class="build-actions">${button("claim", t("Build connection"), !validRoute, true)}${button("build-station", t("Build station"), !validStation, true)}</div></section>`;
}
/** Public seating order doubles as the private perspective picker in the playground. */
function roster(v: TableView) {
  const s = v.state, practice = v.mode === "playground";
  const active = s.openingPlayerId ?? s.currentPlayerId;
  return `<section class="players"><div class="section-heading"><h3>${t("Players")}</h3>${practice ? `<span>${t("Select to view as")}</span>` : ""}</div>
    ${s.players.map((p, i) => {
      const moving = p.id === active || s.pendingStationPlayers.includes(p.id);
      const member = v.mode !== "solo" && v.room?.members.find(m => m.id === p.id);
      const presence = member ? t(member.connected ? "In room" : member.joins ? "Disconnected" : "Waiting to join") : "";
      const row = `<i style="background:${liveries[i]}"></i><span><b>${esc(playerName(p.id, v))}</b>${presence ? `<small class="room-presence">${presence}</small>` : ""}
        <small>${count(p.trains, "1 train", "{n} trains")} · ${count(v.unlimitedCards ? "∞" : p.trainCards, "1 card", "{n} cards")} · ${count(p.objectives, "1 ticket", "{n} tickets")}</small></span>${moving ? `<em>${t("Turn")}</em>` : ""}`;
      return practice ? `<button class="roster" data-view-seat="${esc(p.id)}" aria-pressed="${p.id === s.playerId}">${row}</button>` : `<div class="roster">${row}</div>`;
    }).join("")}</section>`;
}
function seatInvitations(v: TableView) {
  if (v.mode !== "host") return "";
  const buttons: string[] = [];
  v.state.players.forEach((seat, index) => {
    if (seat.id === v.state.playerId) return;
    const name = { player: playerName(seat.id, v) };
    if (v.manual) buttons.push(button("exchange-" + index, esc(t("Invite {player}", name))));
    const invite = v.invites?.findIndex(([id]) => id === seat.id) ?? -1;
    if (invite >= 0) buttons.push(button("copy-" + invite, esc(t("Copy invite for {player}", name))));
    else buttons.push(button("reinvite-" + index, esc(t("Replace invite for {player}", name))));
  });
  return buttons.length ? `<h3>${t("Seat invitations")}</h3>${buttons.join(" ")}` : "";
}

/** The banner and its supply counts follow the public turn, including the opening deal. */
function turnBanner(v: TableView) {
  const s = v.state;
  const phase = t(phaseNames[s.phase]);
  const activeId = s.openingPlayerId ?? s.currentPlayerId;
  const index = s.players.findIndex(p => p.id === activeId);
  const active = s.players[index];
  if (!active) return `<div class="seat-banner"><h2>${phase}</h2></div>`;

  const stationsLeft = (v.rules.stationRules?.costs.length ?? 0) - s.stations.filter(st => st.playerId === active.id).length;
  const routePoints = s.claimedRoutes.filter(c => c.playerId === active.id).reduce((points, c) => {
    const track = routeFor(c.routeId);
    return points + (track ? v.rules.endgame.routePoints[track.length] ?? 0 : 0);
  }, 0);
  return `<div class="seat-banner" style="--livery:${liveries[index]}"><div><span>${phase}${s.finalTurnsRemaining ? " · " + count(s.finalTurnsRemaining, "1 turn left", "{n} turns left") : ""}</span>
    <h2><i></i>${esc(playerName(active.id, v))}</h2></div><div class="pieces"><b>${esc(active.trains)}</b><span>${t("trains left")}</span></div></div>
    <div class="seat-stats"><span>${count(routePoints, "1 track point", "{n} track points")}</span><span>${count(stationsLeft, "1 station left", "{n} stations left")}</span></div>`;
}

/** Render the sidebar from the signed-in seat, using public counts for the other players. */
export function desk(v: TableView, d: Draft) {
  const s = v.state;
  const decision = turn(v, d);
  const practice = v.mode === "playground";
  return `${practice ? `<div class="scenario"><label>${t("Practice scenario")}<select id="scene">${Object.entries(scenes).map(([k, name]) => option(k, t(name), v.scene!)).join("")}</select></label>${button("restart", t("Reset"))}
    <label class="practice-supply"><input type="checkbox" id="unlimited-cards" ${v.unlimitedCards ? "checked" : ""}
      ${s.tunnelReveal?.status === "payment-required" ? "disabled" : ""}>${t("Unlimited cards of all colors")}</label></div>` : ""}
    ${turnBanner(v)}
    ${roster(v)}${construction(v, d)}${decision ? `<section class="desk-body">${decision}</section>` : ""}
    <footer class="table-tools">${seatInvitations(v)}
    ${button("leave", v.mode === "host" ? t("End hosted game") : t("Leave table"))}</footer>`;
}
export function lobby(canRejoin = false) {
  return `<div class="lobby"><div class="lobby-art" aria-hidden="true">${trainArt}</div><h2>${t("Take a seat")}</h2>
    <p>${t("Host a game on your machine, or join a friend with a private invitation.")}</p>
    ${button("host", t("Host a table"), false, true)}${button("guest", t("Join with an invite"))}${canRejoin ? button("rejoin", t("Rejoin table")) : ""}${button("solo", t("Start a solo game"))}
    <hr><h3>${t("Playground")}</h3><p>${t("Try both seats with prepared hands and replay any move from the start of a scenario.")}</p>
    <a href="/playground">${t("Open playground ↗")}</a></div>`;
}
