import { count, localizeError, placeName, playerName, t } from "./i18n";
import type { GameAction, ManualOffer, ManualReply, Receipt } from "@railway-winds/connection";
import { profileName } from "@railway-winds/connection/room";
import type { TrainCard } from "@railway-winds/game-engine";
import { available, esc, routeName, suggest, suitOf, suits, title, trainArt } from "./cards";
import { blank, desk, freshTurn, hand, lobby, routeFor, routes, stationCost, type Draft } from "./desk";
import { highlightedTickets, offerFor } from "./ticket-hand";
import { market, discardContents } from "./card-display";
import { hostPlayerCounts, publicRelays } from "./hosting";
import { paintObjectives } from "./objective-overlay";
import { announceActivity, clearActivity, labelActivity } from "./room-notices";
import { flyCard, paintPieces, signalTable, soundControl } from "./table-motion";
import { clearOverlays, extraPayment, inspectTunnel, refreshOverlayNames, showStandings, tunnelError, updateOverlays } from "./table-overlays";
import { newRouteClaims, turnCue } from "./turn-events";
import { paintStationLoans, pickStationTrack } from "./station-loans";
import type { TableView } from "./session-types";
import type { Scene } from "./scenes";

const panel = document.querySelector<HTMLElement>("#desk")!, shelf = document.querySelector<HTMLElement>("#market")!;
const rack = document.querySelector<HTMLElement>("#hand")!;
const discardView = document.querySelector<HTMLDialogElement>("#discard-view")!;
const discardList = document.querySelector<HTMLElement>("#discard-contents")!;
const notice = document.querySelector<HTMLElement>("#notice")!, board = document.querySelector<SVGSVGElement>("#board")!;
const dialog = document.querySelector<HTMLDialogElement>("#setup")!, form = document.querySelector<HTMLFormElement>("#setup-form")!;
const training = location.pathname === "/playground", storage = "railway-session-" + (training ? "practice" : "game");
let key = sessionStorage.getItem(storage) ?? "";
const waitingStorage = storage + "-manual";
let waitingKey = sessionStorage.getItem(waitingStorage) ?? "";
const profileKey = "railway-display-name";
let view: TableView | undefined;
let draft = blank();
const practiceDrafts = new Map<string, { revision: number; draft: Draft }>();
let busy = false;
let polling = false;
let noticeText = () => "";
const lastGuestSeat = "railway-last-guest-seat";
const gameLobby = () => lobby(Boolean(sessionStorage.getItem(lastGuestSeat)));
let idleDesk = gameLobby;
let noticeTimer: ReturnType<typeof setTimeout>;

/** Announce move results and validation feedback without interrupting the table. */
function tell(message = () => "", error = false) {
  clearTimeout(noticeTimer);
  noticeText = message;
  notice.textContent = message();
  notice.classList.toggle("error", error);
  notice.classList.toggle("visible", Boolean(notice.textContent));
  noticeTimer = setTimeout(() => notice.classList.remove("visible"), error ? 9000 : 5500);
}
/** Call the loopback service with the capability for this browser tab. */
async function request<T>(path: string, body?: unknown, token = key): Promise<T> {
  const res = await fetch("/api/" + path, {
    method: body === undefined ? "GET" : "POST", cache: "no-store",
    headers: { "Authorization": "Bearer " + token, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.error ?? "Could not reach the local table."), { status: res.status });
  return data;
}
/** Restore game pieces, selections and the current notice after relabeling the board. */
export function refreshTableLanguage() {
  soundControl();
  paintPieces(view);
  render();
  notice.textContent = noticeText();
  labelActivity(view);
}

/** Paint the current private draft without submitting a move. */
function render() {
  panel.innerHTML = view ? desk(view, draft) : idleDesk();
  shelf.hidden = rack.hidden = !view;
  shelf.innerHTML = view ? market(view.state, view.connected, freshTurn(view.state)) : "";
  rack.innerHTML = view ? hand(view, draft) : "";
  if (discardView.open) {
    if (view) discardList.innerHTML = discardContents(view.state);
    else discardView.close();
  }
  paintObjectives(board, view ? highlightedTickets(view.state, draft) : []);
  paintStationLoans(board, view, draft);
  board.querySelectorAll(".targeted").forEach(el => el.classList.remove("targeted"));
  if (draft.target) board.querySelector(`[data-${draft.task === "route" ? "route" : "city"}="${CSS.escape(draft.target)}"]`)?.classList.add("targeted");
  board.classList.toggle("playable", Boolean(view?.connected && freshTurn(view.state)));
}
/** Open the selected city or physical track and offer a legal payment from this hand. */
function selectBuild(task: "route" | "station", target: string) {
  if (!view?.connected || !freshTurn(view.state)) return;
  const s = view.state;
  const route = task === "route" ? routeFor(target) : undefined;
  const sameTarget = draft.task === task && draft.target === target;
  draft.task = target ? task : undefined;
  draft.target = target;
  if (target) draft.ticketView.open = false;
  const stationUnavailable = task === "station" && (stationCost(view) === undefined || s.stations.some(st => st.city.name === target));
  if (!target || stationUnavailable || (route && !available(route, s, routes))) {
    draft.payment.clear();
    draft.manualPayment = false;
    if (target) tell(() => t(stationUnavailable ? "This city has no available station placement." : "This track is unavailable to your seat."), true);
  } else if (!draft.manualPayment && !sameTarget) {
    const cost = route?.length ?? stationCost(view) ?? 0;
    draft.payment = new Set(suggest(s.hand.trainCards, cost, route?.color ?? "grey", route?.type === "ferry" ? route.requiredLocomotives : 0));
  }
  render();
}
/** Update the private desk and animate only newly committed pieces and market replacements. */
function update(next: TableView, previous?: TableView, restored?: Draft) {
  const s = next.state;
  const sameSeat = previous?.state.playerId === s.playerId;
  const builds = newRouteClaims(s, previous?.state);
  announceActivity(next, previous, builds);
  const local = restored ?? (sameSeat ? draft : undefined);
  view = next;
  if (sameSeat && !restored && previous.state.revision === s.revision && previous.connected === next.connected) {
    // A name or presence change can arrive while a player is choosing payment cards.
    panel.innerHTML = desk(next, draft);
    paintPieces(next);
    refreshOverlayNames(next);
    return;
  }
  draft = restored ?? blank();
  if (local) {
    draft.ticketView = local.ticketView;
    draft.tickets = new Set(offerFor(s).filter(c => local.tickets.has(c.id)).map(c => c.id));
    if (s.phase === "scoring" && s.pendingStationPlayers.includes(s.playerId)) {
      // Other seats can confirm independently while this seat is still choosing.
      draft.loans = new Map(s.stationOptions.filter(o => local.loans.get(o.cityName) === o.routeId).map(o => [o.cityName, o.routeId]));
      draft.loanTrack = s.stationOptions.some(o => o.routeId === local.loanTrack) ? local.loanTrack : undefined;
    }
  }
  if (sameSeat && !previous.state.hand.offeredObjectives.length && s.hand.offeredObjectives.length) draft.ticketView.open = false;
  paintPieces(next, previous?.state, builds);
  render();
  updateOverlays(next, previous);
  signalTable(turnCue(next), builds.length, !previous);
  if (previous && !sameSeat) return;
  const previousOffer = previous?.state.hand;
  const oldTickets = new Set([...(previousOffer?.objectives ?? []), ...(previousOffer?.offeredObjectives ?? [])].map(c => c.id));
  rack.querySelectorAll<HTMLInputElement>("[data-ticket]").forEach((input, i) => {
    if (oldTickets.has(input.dataset.ticket!)) return;
    const ticket = input.closest<HTMLElement>(".objective-card")!;
    ticket.style.animationDelay = i * 55 + "ms";
    ticket.classList.add("deal-in");
  });
  if (previous) {
    const old = new Set(previous.state.visibleTrainCards.map(c => c.id));
    shelf.querySelectorAll<HTMLElement>("[data-buy]").forEach(el => { if (!old.has(el.dataset.buy!)) el.classList.add("deal-in"); });
  }
}
/** Change the private perspective on the same game, keeping unfinished selections local to each seat. */
async function switchSeat(playerId: string) {
  if (view?.mode !== "playground" || view.state.playerId === playerId) return;
  const before = view;
  const next = await request<TableView>("seat", { playerId });
  practiceDrafts.set(before.state.playerId, { revision: before.state.revision, draft });
  const saved = practiceDrafts.get(playerId);
  let restored = saved?.draft;
  if (saved && saved.revision !== next.state.revision) {
    restored = { ...blank(), ticketView: saved.draft.ticketView, tickets: saved.draft.tickets,
      loans: saved.draft.loans, loanTrack: saved.draft.loanTrack };
  }
  tell();
  document.querySelectorAll(".card-flight").forEach(card => card.remove());
  update(next, before, restored);
  panel.querySelector<HTMLButtonElement>('[data-view-seat][aria-pressed="true"]')?.focus();
}
/** Remove this tab’s local reference after leaving or losing its session. */
function forget() {
  clearOverlays();
  clearActivity();
  signalTable(undefined, 0, true);
  key = "";
  view = undefined;
  draft = blank();
  practiceDrafts.clear();
  sessionStorage.removeItem(storage);
  paintPieces();
  render();
}
/** Create the new session before releasing an existing practice table. */
async function open(input: Record<string, unknown>) {
  const old = key;
  const result = await request<{ key: string; view: TableView; }>("open", { ...input, displayName: localStorage.getItem(profileKey) ?? "" });
  key = result.key;
  sessionStorage.setItem(storage, key);
  practiceDrafts.clear();
  tell();
  paintPieces();
  update(result.view);
  if (old) await request("close", {}, old).catch(() => { });
  if (dialog.open) dialog.close();
  const scene = view?.scene;
  if (scene === "station") selectBuild("station", "Paris");
  if (scene === "parallel") selectBuild("route", "dieppe--london#2");
  if (scene === "recycle") tell(() => t("Draw blind twice to use the last card and reshuffle the discards."));
  if (scene === "tunnel" || scene === "failedTunnel") selectBuild("route", "venice--zurich");
  if (scene === "ferry") selectBuild("route", "dieppe--london");
  if (scene === "market") tell(() => t("Take a colored card to trigger a three-locomotive market reset."));
  if (scene === "endgame") tell(() => t("Play the two final turns, then decide which track to borrow at Paris."));
  if (view?.mode === "guest") tell(() => t("You joined the room."));
  if (view?.mode === "host") {
    tell(() => t(result.view.manual ? "Your table is open. Choose a seat to invite a player." : "Your table is open. Copy each private invitation below."));
  }
}
function cardMessage(card?: TrainCard) { return card ? title(suitOf(card)) : t("Train card"); }
/** Submit one command at the revision on screen. Only accepted moves trigger audiovisual feedback. */
async function play(action: GameAction, source?: HTMLElement) {
  if (!view) return;
  const before = view, geometry = source?.getBoundingClientRect();
  const { view: next, receipt } = await request<{ view: TableView; receipt: Receipt; }>("play", {
    id: crypto.randomUUID(), revision: before.state.revision, playerId: before.state.playerId, action,
  });
  update(next, before);
  const outcome = receipt.route;
  if (outcome) {
    if (outcome.status === "built" && !outcome.revealed.length) return;
    const status = { built: "Connection built", unaffordable: "Cannot pay surcharge · turn ended", declined: "Claim declined", "payment-required": "Extra payment required" } as const;
    tell(() => {
      const cards = outcome.revealed.map(c => title(suitOf(c))).join(", ");
      return [t(status[outcome.status]), routeName(outcome.route), cards && t("Revealed {cards}", { cards })].filter(Boolean).join(" · ");
    });
  } else if (geometry && ["drawTrainCard", "purchaseTrainCard", "drawObjectives"].includes(action.type)) {
    const old = new Set(before.state.hand.trainCards.map(c => c.id));
    const card = action.type === "purchaseTrainCard" ? before.state.visibleTrainCards.find(c => c.id === action.cardId) :
      next.state.hand.trainCards.find(c => !old.has(c.id));
    const tickets = action.type === "drawObjectives";
    const target = tickets ? rack.querySelector(".objective-cards") : rack.querySelector(`[data-suit="${card && suitOf(card)}"]`) ?? rack;
    if (target) flyCard(geometry, target, tickets ? t("Objectives") : `<b>${cardMessage(card)}</b>${trainArt}`, card ? suits[suitOf(card)] : "#d6dec9", action.type === "drawTrainCard" && !!card);
    const recycled = next.state.trainDeck.discardCount < before.state.trainDeck.discardCount;
    tell(() => {
      if (tickets) return t("Choose which objectives to keep.");
      const drawn = !card ? t("a train card") : card.type === "locomotive" ? t("a locomotive") :
        t("a {suit} train card", { suit: title(card.color).toLowerCase() });
      const move = t("{player} drew {card}.", { player: playerName(before.state.playerId, before), card: drawn });
      return recycled ? t("Discards reshuffled.") + " " + move : move;
    });
  } else if (action.type === "buildStation") tell(() => t("Station built in {city}.", { city: placeName(action.cityName) }));
  else if (action.type === "replaceObjectives") tell(() => t("Exchange complete. Choose at least two objectives to keep."));
  else if (action.type === "keepObjectives") tell(() => count(action.ids.length, "1 objective kept.", "{n} objectives kept."));
  else if (action.type === "passTurn") tell(() => t("Turn passed."));
}
/** Prevent duplicate submissions and restore a newer host snapshot after a stale move. */
async function run(work: () => Promise<void>) {
  if (busy) return;
  busy = true;
  document.body.classList.add("working");
  panel.setAttribute("aria-busy", "true");
  try { await work(); } catch (error) {
    if (key) try {
      const latest = await request<TableView>("state");
      if (!view || latest.state.playerId !== view.state.playerId || latest.state.revision !== view.state.revision || latest.connected !== view.connected) update(latest, view);
    } catch { }
    const message = error instanceof Error ? error.message : "Could not complete this move.";
    const connecting = dialog.open && (form.dataset.mode === "host" || form.dataset.mode === "guest");
    const feedbackText = () => localizeError(message, connecting);
    tunnelError(feedbackText());
    if (dialog.open) {
      const feedback = form.querySelector("[role=alert]");
      if (feedback) feedback.textContent = feedbackText();
    }
    tell(feedbackText, true);
  } finally {
    busy = false;
    document.body.classList.remove("working");
    panel.removeAttribute("aria-busy");
  }
}
/** Keep the accepting browser's independent credential across retries and local server restarts. */
async function reconnectSecret(invite: unknown) {
  if (!invite || typeof invite !== "object" || !("hostPublicKey" in invite) || typeof invite.hostPublicKey !== "string" ||
    !/^[a-f0-9]{64}$/.test(invite.hostPublicKey)) throw new Error("Invalid seat invite.");
  const manual = "type" in invite && invite.type === "railway-offer-v1";
  const seat = manual && "seatId" in invite ? invite.seatId : "seatSecret" in invite ? invite.seatSecret : undefined;
  if (typeof seat !== "string" || !/^[a-f0-9]{64}$/.test(seat)) throw new Error("Invalid seat invite.");
  const scope = (manual ? "manual:" : "") + invite.hostPublicKey + seat;
  const fingerprint = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(scope));
  const hex = (bytes: Uint8Array) => Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
  const key = "railway-reconnect-" + hex(new Uint8Array(fingerprint));
  return navigator.locks.request(key, () => {
    const saved = localStorage.getItem(key);
    if (saved) return saved;
    if (manual && "returning" in invite && invite.returning) {
      throw new Error("Use the browser that accepted this seat or ask the host to replace its invitation.");
    }
    const secret = hex(crypto.getRandomValues(new Uint8Array(32)));
    localStorage.setItem(key, secret);
    return secret;
  });
}
function showExchange(title: string, instructions: string, value: unknown, playerId?: string) {
  form.dataset.mode = playerId === undefined ? "waiting" : "reply";
  form.dataset.player = playerId ?? "";
  form.innerHTML = `<h2 id="setup-heading">${esc(title)}</h2><p>${esc(instructions)}</p>
    <label class="field">${playerId === undefined ? t("Your reply") : t("Private seat invitation")}<textarea name="outgoing" rows="3" readonly></textarea></label>
    <button type="button" class="action" data-do="copy-exchange">${t("Copy")}</button>
    ${playerId === undefined ? "" : `<label class="field">${t("Reply from your guest")}<textarea name="reply" maxlength="120000" rows="3" required></textarea></label>`}
    <p role="alert"></p><div class="action-row">${playerId === undefined ? "" : `<button class="primary" type="submit">${t("Connect guest")}</button>`}
    <button class="action" type="button" data-do="cancel">${playerId === undefined ? t("Cancel") : t("Close")}</button></div>`;
  form.querySelector<HTMLTextAreaElement>('[name="outgoing"]')!.value = JSON.stringify(value);
  if (!dialog.open) dialog.showModal();
}

function showWaiting(reply: ManualReply) {
  showExchange(t("Send your reply"), t("Send this reply privately to your host. Keep the table open while they paste it."), reply);
}

function clearWaiting() {
  waitingKey = "";
  sessionStorage.removeItem(waitingStorage);
}

async function checkWaiting() {
  const token = waitingKey;
  try {
    const result = await request<{ reply: ManualReply } | { view: TableView }>("manual-status", undefined, token);
    if (token !== waitingKey || busy) return;
    if ("reply" in result) {
      if (!dialog.open) showWaiting(result.reply);
      return;
    }
    const old = key;
    key = token;
    sessionStorage.setItem(storage, key);
    clearWaiting();
    sessionStorage.removeItem(lastGuestSeat);
    if (dialog.open) dialog.close();
    update(result.view);
    tell(() => t("You joined the room."));
    if (old && old !== key) await request("close", {}, old).catch(() => {});
  } catch (error) {
    if (token !== waitingKey || busy || (error as { status?: number }).status !== 404) return;
    clearWaiting();
    if (dialog.open) dialog.close();
    tell(() => t("The exchange ended. Ask the host for a fresh invitation."), true);
  }
}

/** Ask for the seats and relay, a private invitation, or confirmation before closing a table. */
function showSetup(mode: "host" | "guest" | "leave" | "profile") {
  form.dataset.mode = mode;
  if (mode === "profile") {
    form.innerHTML = `<h2 id="setup-heading">${t("Profile")}</h2>
      <label class="field">${t("Display name")}<input name="displayName" autocomplete="nickname" maxlength="32" aria-describedby="profile-hint"></label>
      <p id="profile-hint">${t("Your name is saved in this browser. Leave it blank to use your seat label.")}</p>
      <p role="alert"></p><div class="action-row"><button class="primary" type="submit">${t("Save profile")}</button>
      <button class="action" type="button" data-do="cancel">${t("Cancel")}</button></div>`;
    form.querySelector("input")!.value = localStorage.getItem(profileKey) ?? "";
    dialog.showModal();
    return;
  }
  const fields = mode === "host" ? `<label class="field">${t("Players, including you")}<select name="playerCount">
      ${hostPlayerCounts.map(n => `<option>${n}</option>`).join("")}</select></label>
    <p>${t("You take seat #1. Send one private invitation to each friend in turn order.")}</p>
    <label class="field">${t("Signaling")}<select name="relay"><option value="manual">${t("Manual exchange")}</option>
      ${publicRelays.map(url => `<option>${url}</option>`).join("")}<option value="custom">${t("Custom relay…")}</option></select></label>
    <label class="field" hidden>${t("Relay address")}<input name="customRelay" type="url" required disabled placeholder="wss://relay.example"></label>
    <p data-relay-hint hidden>${t("The relay helps guests connect. Its address is included in every invitation.")}
      <a href="https://nostr.watch/" target="_blank" rel="noopener noreferrer">${t("Find a relay on nostr.watch")}</a></p>` :
    mode === "guest" ? `<label class="field">${t("Private seat invitation")}<textarea name="invite" required maxlength="120000" rows="5" placeholder="${t("Paste the invitation from your host")}"></textarea></label>` :
      `<p>${view?.mode === "host" ? t("Ending this game disconnects the invited players.") : t("This closes the table on this machine.")}</p>`;
  const label = t(mode === "host" ? "Host a table" : mode === "guest" ? "Join a table" : view?.mode === "host" ? "End hosted game" : "Leave table");
  form.innerHTML = `<h2 id="setup-heading">${label}</h2>${fields}<p role="alert"></p><div class="action-row"><button class="primary" type="submit">${mode === "guest" ? t("Accept invitation") : label}</button><button type="button" class="action" data-do="cancel">${t("Cancel")}</button></div>`;
  dialog.showModal();
}
dialog.addEventListener("cancel", event => {
  if (busy || waitingKey) {
    event.preventDefault();
    if (!busy) void run(() => command("cancel", form));
  }
});
form.addEventListener("change", event => {
  const picker = event.target;
  if (!(picker instanceof HTMLSelectElement) || picker.name !== "relay") return;
  const input = form.querySelector<HTMLInputElement>('[name="customRelay"]')!;
  form.querySelector<HTMLElement>("[data-relay-hint]")!.hidden = picker.value === "manual";
  input.disabled = picker.value !== "custom";
  input.closest("label")!.hidden = input.disabled;
  if (!input.disabled) input.focus();
});
// Native required-field messages otherwise follow the browser chrome's language.
form.addEventListener("invalid", event => {
  const field = event.target;
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
  if (field.name === "customRelay") field.setCustomValidity(t("Enter a WebSocket relay URL."));
  else if (field.name === "reply") field.setCustomValidity(t("Paste the complete reply from your guest."));
  else if (field.validity.valueMissing) field.setCustomValidity(t("Paste your invitation."));
}, true);
form.addEventListener("input", event => {
  const field = event.target;
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.setCustomValidity("");
});
form.onsubmit = e => {
  e.preventDefault();
  void run(async () => {
    const data = new FormData(form), mode = form.dataset.mode;
    if (mode === "profile") {
      const name = profileName(data.get("displayName"));
      localStorage.setItem(profileKey, name);
      if (view?.room && view.connected) {
        try {
          const next = await request<TableView>("profile", { displayName: name });
          update(next, view);
        } catch {
          dialog.close();
          tell(() => t("Profile saved in this browser. Rejoin the table to share the change."), true);
          return;
        }
      }
      dialog.close();
      tell(() => t("Profile saved."));
      return;
    }
    const feedback = form.querySelector<HTMLElement>("[role=alert]")!;
    if (mode === "waiting") return;
    if (mode === "reply") {
      let reply;
      try { reply = JSON.parse(String(data.get("reply"))); } catch { throw new Error("Paste the complete reply from your guest."); }
      await request("manual-reply", { playerId: form.dataset.player, reply });
      dialog.close();
      tell(() => t("Reply accepted. Connecting to the guest…"));
      return;
    }
    if (mode === "leave") {
      await request("close", {});
      forget();
      dialog.close();
      return;
    }
    if (mode === "host") {
      const relay = data.get("relay");
      const relayUrl = relay === "custom" ? String(data.get("customRelay")).trim() : relay;
      feedback.textContent = relay === "manual" ? t("Opening table…") : t("Connecting to the signaling relay…");
      await open({ mode, playerCount: Number(data.get("playerCount")), relayUrl: relay === "manual" ? undefined : relayUrl });
    } else {
      let invite;
      try { invite = JSON.parse(String(data.get("invite"))); } catch { throw new Error("Paste the complete JSON invitation from your host."); }
      const secret = await reconnectSecret(invite);
      if (invite.type === "railway-offer-v1") {
        feedback.textContent = t("Preparing your reply…");
        const result = await request<{ key: string; reply: ManualReply }>("manual-accept", {
          invite, reconnectSecret: secret, displayName: localStorage.getItem(profileKey) ?? "",
        });
        waitingKey = result.key;
        sessionStorage.setItem(waitingStorage, waitingKey);
        showWaiting(result.reply);
        return;
      }
      feedback.textContent = t("Connecting to the signaling relay…");
      await open({ mode: "guest", invite, reconnectSecret: secret });
      sessionStorage.setItem(lastGuestSeat, JSON.stringify({
        relayUrl: invite.relayUrl, hostPublicKey: invite.hostPublicKey, reconnectSecret: secret,
      }));
    }
  });
};
/** Map UI commands to the connection layer's typed actions. */
async function command(name: string, el: HTMLElement) {
  if (name === "copy-exchange") {
    const box = form.querySelector<HTMLTextAreaElement>('[name="outgoing"]')!;
    try { await navigator.clipboard.writeText(box.value); form.querySelector("[role=alert]")!.textContent = t("Copied."); }
    catch { box.focus(); box.select(); }
    return;
  }
  if (name === "cancel") {
    if (waitingKey) {
      await request("close", {}, waitingKey).catch(error => { if (error.status !== 404) throw error; });
      clearWaiting();
    }
    dialog.close();
    return;
  }
  if (name === "rejoin") {
    const saved = sessionStorage.getItem(lastGuestSeat);
    if (saved) await open({ mode: "guest", reconnect: JSON.parse(saved) });
    return;
  }
  if (name === "solo") {
    await open({ mode: "solo" });
    return;
  }
  if (name === "host" || name === "guest" || name === "leave" || name === "profile") {
    showSetup(name);
    return;
  }
  if (!view) return;
  const s = view.state;
  if (name === "view-tickets" || name === "back-to-cards") {
    draft.ticketView.open = name === "view-tickets";
    render();
    const next = draft.ticketView.open ? "back-to-cards" : "view-tickets";
    rack.querySelector<HTMLButtonElement>(`[data-do="${next}"]`)?.focus({ preventScroll: true });
    return;
  }
  if (name === "discards") {
    discardList.innerHTML = discardContents(s);
    discardView.showModal();
    return;
  }
  if (name === "restart") {
    await open({ mode: "playground", scene: view.scene, unlimitedCards: view.unlimitedCards });
    return;
  }
  if (name.startsWith("exchange-") && view.manual && view.mode === "host") {
    const player = s.players[Number(name.slice("exchange-".length))];
    const offer = await request<ManualOffer>("manual-offer", { playerId: player.id });
    const time = new Date(offer.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    showExchange(t("Invite {player}", { player: playerName(player.id, view) }), offer.returning
      ? t("Send this invitation to the returning player. Paste their reply below by {time}.", { time })
      : t("Send this invitation privately to this player. Paste their reply below by {time}.", { time }), offer, player.id);
    return;
  }
  if (name.startsWith("reinvite-") && view.mode === "host") {
    const player = s.players[Number(name.slice(9))];
    if (player && confirm(t("Disconnect {player} and issue a new invitation?", { player: playerName(player.id, view) }))) {
      update(await request<TableView>("reinvite", { playerId: player.id, roomRevision: view.room?.revision }), view);
    }
    return;
  }
  if (name.startsWith("copy-")) {
    const invite = view.invites?.[Number(name.slice(5))];
    if (invite) {
      const value = JSON.stringify(invite[1]);
      try {
        await navigator.clipboard.writeText(value);
        tell(() => t("Private invitation copied for {player}.", { player: playerName(invite[0], view) }));
      }
      catch {
        form.innerHTML = `<h2 id="setup-heading">${t("Copy private invitation")}</h2><textarea readonly rows="5"></textarea><button class="action" type="button" data-do="cancel">${t("Done")}</button>`;
        form.querySelector("textarea")!.value = value;
        dialog.showModal();
        form.querySelector("textarea")!.select();
      }
    }
    return;
  }
  switch (name) {
    case "blind": return play({ type: "drawTrainCard" }, el);
    case "buy": return play({ type: "purchaseTrainCard", cardId: el.dataset.buy! }, el);
    case "objectives": return play({ type: "drawObjectives" }, shelf.querySelector<HTMLElement>(".tickets-back") ?? el);
    case "keep": return play({ type: "keepObjectives", ids: [...draft.tickets] });
    case "exchange": return play({ type: "replaceObjectives", ids: [...draft.tickets] });
    case "claim": return play({ type: "buildRoute", routeId: draft.target, cardIds: [...draft.payment] });
    case "build-station": return play({ type: "buildStation", cityName: draft.target, cardIds: [...draft.payment] });
    case "inspect-tunnel": return inspectTunnel(view, false);
    case "cancel-loan-track": draft.loanTrack = undefined; return render();
    case "standings": return showStandings(view);
    case "extra": case "decline": return play({ type: "resolveUnderground", extraCardIds: name === "extra" ? extraPayment() : null });
    case "pass": if (s.canPass) return play({ type: "passTurn" }); break;
    case "loans": return play({ type: "chooseStationRoutes", choices: [...draft.loans].filter(([, id]) => id).map(([cityName, routeId]) => ({ cityName, routeId })) });
  }
}
document.addEventListener("click", e => {
  const el = (e.target as Element).closest<HTMLElement>("button,[data-route],[data-city],[data-track-line]");
  if (!el || busy || el.matches(":disabled")) return;
  if (el.dataset.do || el.dataset.buy) {
    void run(() => command(el.dataset.do ?? "buy", el));
    return;
  }
  if (!view) return;
  if (el.dataset.viewSeat) {
    void run(() => switchSeat(el.dataset.viewSeat!));
    return;
  }
  if (view.state.phase === "scoring") {
    const city = el.dataset.loanCity ?? el.dataset.city;
    const track = el.dataset.route ?? el.dataset.trackLine ?? (city && draft.loanTrack);
    if (track) {
      pickStationTrack(view, draft, track, city);
      render();
      if (el.dataset.loanCity) panel.querySelector<HTMLElement>(`[data-loan="${CSS.escape(city!)}"]`)?.focus({ preventScroll: true });
    }
    return;
  }
  const suit = el.dataset.suit ?? el.dataset.color;
  if (suit && view.connected && freshTurn(view.state)) {
    const cards = view.state.hand.trainCards.filter(c => suitOf(c) === suit);
    if (el.dataset.step === "-1") {
      const last = cards.findLast(c => draft.payment.has(c.id));
      if (last) draft.payment.delete(last.id);
    } else {
      const next = cards.find(c => !draft.payment.has(c.id));
      if (next) draft.payment.add(next.id);
    }
    draft.manualPayment = true;
    render();
    const step = el.dataset.step && rack.querySelector<HTMLButtonElement>(`[data-color="${suit}"][data-step="${el.dataset.step}"]:enabled`);
    (step || rack.querySelector<HTMLButtonElement>(`[data-suit="${suit}"]`))?.focus({ preventScroll: true });
    return;
  }
  if (el.dataset.route || el.dataset.trackLine) selectBuild("route", el.dataset.route ?? el.dataset.trackLine!);
  else if (el.dataset.city) selectBuild("station", el.dataset.city);
});
document.addEventListener("change", e => {
  if (busy) return;
  const el = e.target as HTMLInputElement;
  if (el.id === "scene") {
    void run(() => open({ mode: "playground", scene: el.value as Scene, unlimitedCards: view?.unlimitedCards }));
    return;
  }
  if (el.id === "unlimited-cards" && view?.mode === "playground") {
    const before = view;
    void run(async () => {
      try {
        const next = await request<TableView>("practice-cards", { enabled: el.checked, revision: before.state.revision });
        update(next, before);
      } catch (error) {
        el.checked = Boolean(before.unlimitedCards);
        throw error;
      }
      panel.querySelector<HTMLElement>("#unlimited-cards")?.focus({ preventScroll: true });
    });
    return;
  }
  if (el.id === "map-target") {
    selectBuild(routeFor(el.value) ? "route" : "station", el.value);
    panel.querySelector<HTMLSelectElement>("#map-target")?.focus({ preventScroll: true });
  }
  if (el.dataset.preview || el.dataset.ticket) {
    const selected = el.dataset.preview ? draft.ticketView.selected : draft.tickets;
    const id = el.dataset.preview ?? el.dataset.ticket!;
    if (el.checked) selected.add(id); else selected.delete(id);
    render();
    const attr = el.dataset.preview ? "data-preview" : "data-ticket";
    document.querySelector<HTMLInputElement>(`[${attr}="${CSS.escape(el.getAttribute(attr)!)}"]`)?.focus();
  }
  if (el.dataset.loan && view) {
    if (el.value) pickStationTrack(view, draft, el.value, el.dataset.loan);
    else {
      draft.loans.delete(el.dataset.loan);
      draft.loanTrack = undefined;
    }
    render();
    panel.querySelector<HTMLElement>(`[data-loan="${CSS.escape(el.dataset.loan)}"]`)?.focus({ preventScroll: true });
  }
});
discardView.addEventListener("close", () => {
  discardList.replaceChildren();
  shelf.querySelector<HTMLButtonElement>('[data-do="discards"]')?.focus({ preventScroll: true });
});
/** Restore this tab's seat after refresh; network guests receive only their own periodic snapshots. */
export async function startTable() {
  soundControl();
  document.querySelector(`.mode-nav a[href="${training ? "/playground" : "/"}"]`)?.setAttribute("aria-current", "page");
  idleDesk = () => `<p class="loading">${t("Opening table…")}</p>`;
  panel.innerHTML = idleDesk();
  if (key) try { update(await request<TableView>("state")); } catch (error) {
    if ((error as { status?: number; }).status === 404) forget();
    else {
      tell(() => localizeError("Could not reach the local table. Refresh to reconnect."), true);
      return;
    }
  }
  idleDesk = gameLobby;
  if (!view) {
    if (training) {
      await run(() => open({ mode: "playground", scene: "free" }));
      if (!view) {
        idleDesk = () => `<div class="lobby"><h2>${t("Playground unavailable")}</h2><p>${t("Check that the local Bun server is running.")}</p><a href="/playground">${t("Retry playground")}</a></div>`;
        render();
      }
    } else render();
  }
  if (waitingKey) await checkWaiting();
  setInterval(async () => {
    if (polling || busy) return;
    if (waitingKey) {
      polling = true;
      try { await checkWaiting(); } finally { polling = false; }
      return;
    }
    if (!view || !["host", "guest"].includes(view.mode)) return;
    polling = true;
    const token = key;
    try {
      const next = await request<TableView>("state", undefined, token);
      if (!busy && token === key && view && next.state.revision >= view.state.revision &&
        (next.room?.revision ?? 0) >= (view.room?.revision ?? 0) &&
        (next.state.revision > view.state.revision || next.room?.revision !== view.room?.revision || next.connected !== view.connected)) {
        update(next, view);
      }
    } catch (error) {
      if (token === key && !busy && (error as { status?: number; }).status === 404) {
        forget();
        tell(() => localizeError("The local table has ended."), true);
      }
    }
    finally { polling = false; }
  }, 850);
}
