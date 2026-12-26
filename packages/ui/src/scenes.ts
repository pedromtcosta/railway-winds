/** Repeatable desktop practice tables. Every move is applied by the ordinary game engine. */
export const scenes = {
  free: "Free play", opening: "Opening deal", market: "Locomotive market reset", recycle: "Discard reshuffle",
  station: "Station construction", ferry: "Ferry crossing", parallel: "Parallel tracks",
  tunnel: "Tunnel surcharge", failedTunnel: "Unaffordable tunnel", objectives: "Extra objectives", endgame: "Final round & station loan", blocked: "Forced pass",
} as const;
export type Scene = keyof typeof scenes;
