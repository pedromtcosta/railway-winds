import type { TableView } from "./session-types";
import { routeName } from "./cards";
import { revealCards, revealFor, tunnelDecision } from "./turn-events";
import { scoreSheet } from "./score-sheet";

const tunnel = document.querySelector<HTMLDialogElement>("#tunnel")!;
const draws = document.querySelector<HTMLOListElement>("#tunnel-draws")!;
const decision = document.querySelector<HTMLElement>("#tunnel-decision")!;
const error = document.querySelector<HTMLElement>("#tunnel-error")!;
const finalRound = document.querySelector<HTMLElement>("#final-round")!;
const scores = document.querySelector<HTMLDialogElement>("#standings")!;
let finalTimer: ReturnType<typeof setTimeout>;
let extraCost = 0;
let finishedTable: TableView | undefined;
tunnel.addEventListener("close", () => {
  if (finishedTable) showStandings(finishedTable);
  finishedTable = undefined;
});

/** Read the exact physical cards checked by the claimant. */
export function extraPayment() {
  return [...decision.querySelectorAll<HTMLInputElement>("input:checked")].map(input => input.value);
}
decision.addEventListener("change", () => {
  const pay = decision.querySelector<HTMLButtonElement>('[data-do="extra"]');
  if (pay) pay.disabled = extraPayment().length !== extraCost;
});

/** Keep a rejected payment visible inside the modal so the claimant can retry. */
export function tunnelError(message: string) {
  if (tunnel.open) error.textContent = message;
}

/** Deal each revealed card once. Updating the decision alone preserves the cards already on the table. */
export function inspectTunnel(v: TableView, animate = true) {
  const reveal = revealFor(v.state);
  if (!reveal) return;
  extraCost = reveal.extraCost;
  error.textContent = "";
  document.querySelector("#tunnel-route")!.textContent = routeName(reveal.route);
  if (!tunnel.open || animate) {
    draws.classList.toggle("drawing", animate);
    draws.innerHTML = revealCards(reveal);
  }
  decision.innerHTML = tunnelDecision(v, reveal);
  if (!tunnel.open) tunnel.showModal();
  // Wait for the last flip before the player can commit an extra payment.
  const animations = draws.getAnimations({ subtree: true });
  decision.inert = animations.length > 0;
  if (decision.inert) void Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
    if (!draws.getAnimations({ subtree: true }).some(animation => animation.playState === "running")) decision.inert = false;
  });
}

/** Release the previous table's dialogs and timers when leaving or replacing a session. */
export function clearOverlays() {
  finishedTable = undefined;
  tunnel.close();
  scores.close();
  clearTimeout(finalTimer);
  finalRound.hidePopover();
}

/** Open the score sheet once all final station decisions have been committed. */
export function showStandings(v: TableView) {
  if (v.state.phase !== "finished" || !v.state.scores || !v.state.result) return;
  scores.querySelector("#score-sheet")!.innerHTML = scoreSheet(v.state.scores, v.state.result, v);
  if (!scores.open) scores.showModal();
}

/** Refresh names in visible results and spectator decisions while preserving the reader's selections. */
export function refreshOverlayNames(v: TableView) {
  if (finishedTable) finishedTable = v;
  if (scores.open) {
    const expanded = [...scores.querySelectorAll("details")].map(row => row.open);
    showStandings(v);
    scores.querySelectorAll("details").forEach((row, i) => { row.open = expanded[i]; });
  }
  const reveal = revealFor(v.state);
  if (tunnel.open && reveal && !v.state.pendingUnderground) decision.innerHTML = tunnelDecision(v, reveal);
}

/** Respond to committed state transitions, keeping ordinary renders and duplicate snapshots quiet. */
export function updateOverlays(v: TableView, before?: TableView) {
  if (!before) clearOverlays();
  const reveal = revealFor(v.state), prior = before && revealFor(before.state);
  const switched = before && before.state.playerId !== v.state.playerId;
  if (switched || !reveal) tunnel.close();
  if (reveal && ((before && !switched && reveal.revision !== prior?.revision) ||
      ((!before || switched) && v.state.pendingUnderground))) {
    inspectTunnel(v);
  } else if (tunnel.open && reveal && (reveal.status !== prior?.status || v.connected !== before?.connected)) {
    inspectTunnel(v, false);
  }
  if (v.state.phase === "final-round" && before?.state.phase !== "final-round") {
    finalRound.showPopover();
    clearTimeout(finalTimer);
    finalTimer = setTimeout(() => finalRound.hidePopover(), 3000);
  }
  if (v.state.phase === "finished" && before?.state.phase !== "finished") {
    finalRound.hidePopover();
    if (tunnel.open) finishedTable = v;
    else showStandings(v);
  }
}
