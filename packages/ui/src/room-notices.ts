import { placeName, playerName, t } from "./i18n";
import { liveries } from "./cards";
import { europeMap } from "@railway-winds/game-engine/maps";
import type { PlayerState } from "@railway-winds/connection";
import type { TableView } from "./session-types";

/** Compare arrival counts so repeated polls and renames stay quiet, even if a disconnect fell between polls. */
export function arrivals(next: TableView, previous?: TableView) {
  const previousRoom = previous?.room;
  if (!previousRoom || !next.room) return [];
  return next.room.members.filter(m => m.id !== next.state.playerId &&
    m.joins > (previousRoom.members.find(p => p.id === m.id)?.joins ?? 0));
}

/** Keep public table activity visible while the viewer is looking elsewhere on the map. */
export function announceActivity(next: TableView, previous: TableView | undefined, builds: PlayerState["claimedRoutes"]) {
  const notices = document.querySelector<HTMLElement>("#room-notices")!;
  if (!previous) clearActivity();
  function show(line: HTMLElement) {
    notices.append(line);
    notices.showPopover();
    setTimeout(() => {
      line.remove();
      if (!notices.childElementCount) notices.hidePopover();
    }, 5500);
  }
  for (const member of arrivals(next, previous)) {
    const line = document.createElement("div");
    line.dataset.player = member.id;
    line.dataset.arrival = member.joins > 1 ? "return" : "join";
    show(line);
  }
  for (const { routeId, playerId } of builds) {
    const route = europeMap.routes.find(r => r.id === routeId);
    if (!route) continue;
    const line = document.createElement("div");
    line.dataset.player = playerId;
    line.dataset.from = route.endpoints[0].name;
    line.dataset.to = route.endpoints[1].name;
    line.style.setProperty("--livery", liveries[next.state.players.findIndex(p => p.id === playerId)]);
    show(line);
  }
  labelActivity(next);
}

export function clearActivity() {
  const notices = document.querySelector<HTMLElement>("#room-notices")!;
  notices.replaceChildren();
  notices.hidePopover();
}

/** Keep visible notifications in the reader's current language. */
export function labelActivity(view?: TableView) {
  for (const line of document.querySelectorAll<HTMLElement>("#room-notices [data-player]")) {
    const player = playerName(line.dataset.player!, view);
    const { from, to } = line.dataset;
    const text = from && to ? t("{player} built {from} – {to}.", { player, from: placeName(from), to: placeName(to) }) :
      t(line.dataset.arrival === "return" ? "{player} rejoined the room." : "{player} joined the room.", { player });
    if (line.textContent !== text) line.textContent = text;
  }
}
