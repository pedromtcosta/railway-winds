import type { TableView } from "./session-types";
import { routeName } from "./cards";
import { revealCards, revealFor, tunnelDecision } from "./turn-events";

const tunnel = document.querySelector<HTMLDialogElement>("#tunnel")!;
const draws = document.querySelector<HTMLOListElement>("#tunnel-draws")!;
const decision = document.querySelector<HTMLElement>("#tunnel-decision")!;
const error = document.querySelector<HTMLElement>("#tunnel-error")!;
const finalRound = document.querySelector<HTMLElement>("#final-round")!;
let finalTimer: ReturnType<typeof setTimeout>;
let extraCost = 0;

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
  tunnel.close();
  clearTimeout(finalTimer);
  finalRound.hidePopover();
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
}
