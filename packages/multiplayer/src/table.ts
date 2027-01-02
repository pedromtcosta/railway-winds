import { isDeepStrictEqual } from "node:util";
import { isRecord, type MoveReceipt, type SeatView } from "./protocol";

/** All results are JSON data. A move commits synchronously or throws without changing the game. */
export interface GameAdapter<Action, Setup, View extends object, Result extends object> {
  publicSetup(): Setup;
  viewFor(player: string): View;
  apply(player: string, action: Action, nextRevision: number): Result;
}

/** An in-memory authoritative table, also usable locally without opening network connections. */
export class GameTable<Action, Setup, View extends object, Result extends object> {
  readonly players: readonly string[];
  readonly #receipts = new Map<string, Map<string, { action: Action; receipt: Result & MoveReceipt }>>();
  #revision = 0;

  constructor(players: readonly string[], private readonly readAction: (value: unknown) => Action,
    private readonly game: GameAdapter<Action, Setup, View, Result>) {
    this.players = Object.freeze([...players]);
    for (const player of this.players) {
      if (this.#receipts.has(player)) throw new Error("Player IDs must be unique.");
      this.#receipts.set(player, new Map());
    }
  }

  get revision() { return this.#revision; }
  protected advanceRevision() { this.#revision++; }
  get board(): Setup { return structuredClone(this.game.publicSetup()); }

  state(player: string): View & SeatView {
    if (!this.#receipts.has(player)) throw new Error("Unknown seat.");
    return structuredClone({ ...this.game.viewFor(player), playerId: player, revision: this.#revision });
  }

  /** Resolve an accepted retry before checking the revision. The channel supplies the actor. */
  submit(player: string, command: unknown): Result & MoveReceipt {
    const receipts = this.#receipts.get(player);
    if (!receipts || !isRecord(command) || typeof command.id !== "string" || !command.id.length || command.id.length > 128 ||
      !Number.isSafeInteger(command.revision)) throw new Error("Invalid command.");
    const action = this.readAction(command.action);
    const previous = receipts.get(command.id);
    if (previous) {
      if (!isDeepStrictEqual(previous.action, action)) throw new Error("Command ID already used for a different action.");
      return structuredClone(previous.receipt);
    }
    if (command.revision !== this.#revision) throw new Error("Stale game revision.");
    const original = structuredClone(action);
    const revision = this.#revision + 1;
    const result = this.game.apply(player, action, revision);
    const receipt = structuredClone({ ...result, revision });
    this.#revision = revision;
    receipts.set(command.id, { action: original, receipt });
    return structuredClone(receipt);
  }
}
