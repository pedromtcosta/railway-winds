import { schnorr } from "@noble/curves/secp256k1.js";
import { z } from "zod";

export const exchangeTimeout = 10 * 60_000;
const publicKey = z.string().regex(/^[a-f0-9]{64}$/);
const signature = z.string().regex(/^[a-f0-9]{128}$/);
const address = {
  hostPublicKey: publicKey, seatId: publicKey, player: z.string().min(1).max(128), attempt: z.uuid(),
};
const sdp = z.string().min(1).max(96_000);
const offerFields = z.object({
  type: z.string(), ...address, returning: z.boolean(), expiresAt: z.number().int().positive(), sdp,
});
const replyFields = z.object({
  type: z.string(), ...address, guestPublicKey: publicKey, displayName: z.string().max(32).optional(), sdp,
});
export type ManualOffer<Type extends string = string> = z.infer<typeof offerFields> & { type: Type; signature: string };
export type ManualReply<Type extends string = string> = z.infer<typeof replyFields> & { type: Type; signature: string };

// Both signing and verification serialize the schema's ordered fields. The SDP includes the DTLS fingerprint.
function sign(body: object, secret: Uint8Array) {
  return Buffer.from(schnorr.sign(Buffer.from(JSON.stringify(body)), secret)).toString("hex");
}

function verified(body: object, sig: string, key: string) {
  return schnorr.verify(Buffer.from(sig, "hex"), Buffer.from(JSON.stringify(body)), Buffer.from(key, "hex"));
}

export function signOffer<T extends string>(type: T, fields: Omit<ManualOffer, "type" | "signature">, secret: Uint8Array): ManualOffer<T> {
  const body = offerFields.parse({ ...fields, type });
  return { ...body, type, signature: sign(body, secret) };
}

export function readOffer(type: string, value: unknown) {
  const parsed = offerFields.extend({ signature }).safeParse(value);
  if (parsed.success && parsed.data.type === type) {
    const { signature, ...body } = parsed.data;
    if (verified(body, signature, body.hostPublicKey)) return body;
  }
  throw new Error("Invalid manual invitation.");
}

export function signReply<T extends string>(type: T, offer: ReturnType<typeof readOffer>, answer: string, displayName: string | undefined, secret: Uint8Array): ManualReply<T> {
  const body = replyFields.parse({ ...offer, type, sdp: answer, displayName,
    guestPublicKey: Buffer.from(schnorr.getPublicKey(secret)).toString("hex") });
  return { ...body, type, signature: sign(body, secret) };
}

export function readReply(type: string, value: unknown) {
  const parsed = replyFields.extend({ signature }).safeParse(value);
  if (parsed.success && parsed.data.type === type) {
    const { signature, ...body } = parsed.data;
    if (verified(body, signature, body.guestPublicKey)) return body;
  }
  throw new Error("Invalid manual reply.");
}
