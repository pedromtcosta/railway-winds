import { z } from "zod";
import { profileName } from "./room";

/** Versioned identifiers shared by both ends. The channel also scopes the relay subscription. */
export interface WireProtocol<Offer extends string = string, Reply extends string = string> {
  readonly channel: string;
  readonly offerType: Offer;
  readonly replyType: Reply;
}

/** Scope both signaling modes and the data channel to the same versioned game name. */
export function gameProtocol(channel: string) {
  return { channel, offerType: `${channel}/offer`, replyType: `${channel}/reply` } as const;
}

export interface SeatView { playerId: string; revision: number; }
export interface MoveReceipt { revision: number; }

/** Parsers return the game's validated JSON payloads or throw. Actions must be canonical for retries. */
export interface GameMessages<Action, Setup, View extends object, Result extends object> {
  readAction(value: unknown): Action;
  readSetup(value: unknown): Setup;
  readView(value: unknown): View;
  readReceipt(value: unknown): Result;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const count = z.int().nonnegative();
export const receiptHeader = z.object({ revision: count });
export const viewHeader = receiptHeader.extend({ playerId: z.string() });
export const roomMessage = z.object({
  revision: count, members: z.object({
    id: z.string(), displayName: z.string().transform(profileName), connected: z.boolean(), joins: count,
  }).array(),
});
