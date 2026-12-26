import type { Board, PlayerState, SeatInvite } from "@railway-winds/connection";
import type { Scene } from "./scenes";

export type TableMode = "solo" | "host" | "guest" | "playground";
/** The browser only receives the connected seat and the rules of its current board. */
export interface TableView {
  mode: TableMode;
  scene?: Scene;
  unlimitedCards?: boolean;
  state: PlayerState;
  rules: Pick<Board, "stationRules" | "endgame">;
  invites?: [string, SeatInvite][];
  connected: boolean;
}
