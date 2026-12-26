import { playerName, t } from "./i18n";
import type { TableView } from "./session-types";

/** Compare arrival counts so repeated polls and renames stay quiet, even if a disconnect fell between polls. */
export function arrivals(next: TableView, previous?: TableView) {
  const previousRoom = previous?.room;
  if (!previousRoom || !next.room) return [];
  return next.room.members.filter(m => m.id !== next.state.playerId &&
    m.joins > (previousRoom.members.find(p => p.id === m.id)?.joins ?? 0));
}

/** Each arrival stays visible independently of other arrivals and ordinary move feedback. */
export function announceArrivals(next: TableView, previous?: TableView) {
  const notices = document.querySelector<HTMLElement>("#room-notices")!;
  if (!previous) clearArrivals();
  for (const member of arrivals(next, previous)) {
    const line = document.createElement("div");
    line.dataset.player = playerName(member.id, next);
    line.dataset.arrival = member.joins > 1 ? "return" : "join";
    notices.append(line);
    notices.showPopover();
    setTimeout(() => {
      line.remove();
      if (!notices.childElementCount) notices.hidePopover();
    }, 5500);
  }
  labelArrivals();
}

/** Drop the previous table's notices when leaving a seat. */
export function clearArrivals() {
  const notices = document.querySelector<HTMLElement>("#room-notices")!;
  notices.replaceChildren();
  notices.hidePopover();
}

/** Keep visible notifications in the reader's current language. */
export function labelArrivals() {
  for (const line of document.querySelectorAll<HTMLElement>("#room-notices [data-player]")) {
    const text = t(line.dataset.arrival === "return" ? "{player} rejoined the room." : "{player} joined the room.",
      { player: line.dataset.player! });
    if (line.textContent !== text) line.textContent = text;
  }
}
