import { finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools/pure";
import { v2 } from "nostr-tools/nip44";
import { Relay } from "nostr-tools/relay";
import { isRecord } from "./actions";

const kind = 21178;
const topic = "railway-winds/2";
const lifetimeSeconds = 60;

/** Private, single-use invitation for one seat in one running game. Share it only with that player. */
export interface SeatInvite {
  /** Nostr relay used by both local apps for signaling. */
  relayUrl: string;
  /** Session-specific public key used to authenticate the host's answer. */
  hostPublicKey: string;
  /** Disposable secret key authorizing offers for this seat. */
  seatSecret: string;
}

/** Kept by the accepting guest. Its secret never travels to the host or relay. */
export interface SeatReconnect extends Omit<SeatInvite, "seatSecret"> {
  reconnectSecret: string;
}

/** Generate a reconnect key before the first join so a lost welcome is recoverable. */
export function createReconnect({ relayUrl, hostPublicKey }: SeatInvite): SeatReconnect {
  return { relayUrl, hostPublicKey, reconnectSecret: Buffer.from(generateSecretKey()).toString("hex") };
}

/** Create an ephemeral identity for a host or a single invited player. */
export function identity() {
  const secret = generateSecretKey();
  return { secret, pubkey: getPublicKey(secret) };
}

/** Decode a seat credential without accepting truncated or padded hex. */
export function readSeatKey(invite: SeatInvite | SeatReconnect): Uint8Array {
  const key = "seatSecret" in invite ? invite.seatSecret : invite.reconnectSecret;
  if (!/^[0-9a-f]{64}$/.test(invite.hostPublicKey) || !/^[0-9a-f]{64}$/.test(key)) {
    throw new Error("Invalid seat invite.");
  }
  return Buffer.from(key, "hex");
}

/** One non-trickle WebRTC negotiation. The ID binds the answer to the current offer. */
interface Negotiation {
  /** Unique per connection attempt, including reconnects. */
  attempt: string;
  /** SDP role of the sender. */
  type: "offer" | "answer";
  /** SDP with gathered ICE candidates. */
  sdp: string;
  /** Optional guest profile supplied with the offer for this seat. */
  displayName?: string;
  reconnectPublicKey?: string;
}

export type Signal = Negotiation | { attempt: string; type: "redeemed" | "use-reconnect" };

/** Subscribe to signed, encrypted SDP from the other participants, then publish to the same relay. */
export async function openMailbox(url: string, secret: Uint8Array, authors: string[],
  receive: (sender: string, signal: Signal) => void) {
  const pubkey = getPublicKey(secret);
  const relay = await Relay.connect(url, { enableReconnect: true, timeout: 8000 });
  const ready = Promise.withResolvers<void>();
  const seen = new Map<string, number>();
  const subscription = relay.subscribe([{ kinds: [kind], authors, "#p": [pubkey], "#t": [topic], limit: 0 }], {
    oneose: () => ready.resolve(),
    onclose: reason => ready.reject(new Error(reason)),
    onevent(event) {
      const now = Math.floor(Date.now() / 1000);
      if (Math.abs(now - event.created_at) > lifetimeSeconds || seen.has(event.id) || event.content.length > 100_000) return;
      let data: unknown;
      try {
        const key = v2.utils.getConversationKey(secret, event.pubkey);
        data = JSON.parse(v2.decrypt(event.content, key));
      } catch { return; }
      if (!isRecord(data) || typeof data.attempt !== "string" || data.attempt.length !== 36) return;
      for (const [id, expiry] of seen) if (expiry < now) seen.delete(id);
      seen.set(event.id, event.created_at + lifetimeSeconds);
      if (data.type === "redeemed" || data.type === "use-reconnect") {
        receive(event.pubkey, { type: data.type, attempt: data.attempt });
        return;
      }
      if ((data.type !== "offer" && data.type !== "answer") || typeof data.sdp !== "string") return;
      receive(event.pubkey, { type: data.type, sdp: data.sdp, attempt: data.attempt,
        reconnectPublicKey: typeof data.reconnectPublicKey === "string" ? data.reconnectPublicKey : undefined,
        displayName: typeof data.displayName === "string" ? data.displayName : undefined });
    },
  });
  try { await ready.promise; } catch (error) { relay.close(); throw error; }
  return {
    /** Replace the live relay filter. Reconnects automatically install its latest authors. */
    setAuthors(allowed: string[]) {
      subscription.filters[0].authors = allowed;
      if (relay.connected) subscription.fire();
    },
    /** Encrypt and sign only the negotiation details for the named recipient. */
    async send(to: string, signal: Signal) {
      const content = v2.encrypt(JSON.stringify(signal), v2.utils.getConversationKey(secret, to));
      await relay.publish(finalizeEvent({ kind, content, created_at: Math.floor(Date.now() / 1000),
        tags: [["p", to], ["t", topic]] }, secret));
    },
    /** Release the subscription and WebSocket. */
    close() { subscription.close(); relay.close(); },
  };
}
