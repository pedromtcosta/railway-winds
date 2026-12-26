import { europeMap } from "@railway-winds/game-engine/maps";

/** The host occupies the first seat and Europe supplies the table's upper limit. */
export const hostPlayerCounts = Array.from({ length: europeMap.maxPlayers! - 1 }, (_, i) => i + 2);

/** Optional relay choices for hosts who select automatic signaling. */
export const publicRelays = ["wss://relay.primal.net", "wss://nos.lol"] as const;
