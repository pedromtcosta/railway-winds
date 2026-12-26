import type { Board, PlayerState, RoomState, SeatInvite } from "@railway-winds/connection";
import type { Scene } from "./scenes";

export type TableMode = "solo" | "host" | "guest" | "playground";
/** The browser only receives the connected seat and the rules of its current board. */
export interface TableView {
  mode: TableMode;
  scene?: Scene;
  unlimitedCards?: boolean;
  state: PlayerState;
  room?: RoomState;
  rules: Pick<Board, "stationRules" | "endgame">;
  manual?: boolean;
  invites?: [string, SeatInvite][];
  connected: boolean;
}
