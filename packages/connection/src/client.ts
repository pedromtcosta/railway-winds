import { getPublicKey } from "nostr-tools/pure";
import type { GameAction } from "./actions";
import { isRecord } from "./actions";
import { channelLabel, connectTimeout, createPeer, reason, send, type PeerOptions } from "./peer";
import { createReconnect, openMailbox, readSeatKey, type SeatInvite, type SeatReconnect } from "./signaling";
import { profileName, type RoomState } from "./room";
import { boardMessage, readSnapshot, receiptMessage, roomMessage } from "./messages";
import type { Board, PlayerState, Receipt } from "./table";

class ReconnectRequired extends Error {}

/** Join or resume an invited seat. Resolves after receiving the host's personalized opening snapshot. */
export async function joinGame(invite: SeatInvite | SeatReconnect, peerOptions?: Partial<PeerOptions>, displayName?: string,
  savedReconnectSecret?: string) {
  let reconnect: SeatReconnect;
  if ("seatSecret" in invite) {
    reconnect = savedReconnectSecret === undefined ? createReconnect(invite) :
      { relayUrl: invite.relayUrl, hostPublicKey: invite.hostPublicKey, reconnectSecret: savedReconnectSecret };
  } else {
    reconnect = invite;
  }
  try {
    return await connect(invite, reconnect, peerOptions, displayName);
  } catch (error) {
    // A previous welcome can be lost. Only the guest holding the independently saved key can retry.
    if (!(error instanceof ReconnectRequired) || !("seatSecret" in invite)) throw error;
    return connect(reconnect, reconnect, peerOptions, displayName);
  }
}

async function connect(invite: SeatInvite | SeatReconnect, reconnect: SeatReconnect,
  peerOptions?: Partial<PeerOptions>, displayName?: string) {
  const name = displayName === undefined ? undefined : profileName(displayName);
  const secret = readSeatKey(invite);
  const reconnectPublicKey = "seatSecret" in invite ? getPublicKey(readSeatKey(reconnect)) : undefined;
  const attempt = crypto.randomUUID();
  const peer = createPeer(peerOptions);
  const channel = peer.createDataChannel(channelLabel, { ordered: true });
  const ready = Promise.withResolvers<void>();
  const updates = new EventTarget();
  const pending = new Map<string, ReturnType<typeof Promise.withResolvers<Record<string, unknown>>>>();
  let state: PlayerState;
  let board: Board;
  let room: RoomState | undefined;
  let closed = false;
  let welcomed = false;

  /** Reject outstanding requests on disconnect, including a join that never received a welcome. */
  function disconnected(error: Error) {
    closed = true;
    ready.reject(error);
    for (const request of pending.values()) request.reject(error);
    pending.clear();
  }
  peer.connectionStateChange.subscribe(status => {
    if (status === "failed" || status === "disconnected" || status === "closed") {
      disconnected(new Error("Disconnected from host."));
      if (status !== "closed") void peer.close();
    }
  });
  channel.stateChanged.subscribe(status => {
    if (status === "closed") { disconnected(new Error("Game channel closed.")); void peer.close(); }
  });
  channel.onMessage.subscribe(raw => {
    if (closed) return;
    try {
      if (typeof raw !== "string" || raw.length > 1_048_576) throw new Error();
      const message = JSON.parse(raw);
      if (!isRecord(message) || (!welcomed && message.type !== "welcome")) throw new Error();
      switch (message.type) {
        case "welcome":
          if (welcomed) throw new Error();
          board = boardMessage.parse(message.board);
          state = readSnapshot(message.state);
          room = roomMessage.parse(message.room);
          welcomed = true;
          ready.resolve();
          break;
        case "room":
          room = roomMessage.parse(message.room);
          updates.dispatchEvent(new Event("change"));
          break;
        case "state": {
          const next = readSnapshot(message.state);
          if (next.playerId !== state.playerId) throw new Error();
          state = next;
          updates.dispatchEvent(new Event("change"));
          break;
        }
        case "accepted": case "rejected": {
          if (typeof message.id !== "string") return;
          const request = pending.get(message.id);
          if (message.type === "accepted") {
            if (message.receipt !== undefined) message.receipt = receiptMessage.parse(message.receipt);
            request?.resolve(message);
          } else request?.reject(new Error(String(message.error)));
          break;
        }
      }
    } catch { disconnected(new Error("Invalid response from host.")); void peer.close(); }
  });

  const timeout = setTimeout(() => ready.reject(new Error("Timed out connecting to host.")), connectTimeout);
  let mailbox: Awaited<ReturnType<typeof openMailbox>> | undefined;
  // Observe the handshake promise immediately, including while the relay and ICE candidates are gathering.
  const negotiate = async () => {
    mailbox = await openMailbox(invite.relayUrl, secret, [invite.hostPublicKey], (_, signal) => {
      if (closed || signal.attempt !== attempt) return;
      if (signal.type === "redeemed") ready.reject(new Error("This invitation has already been accepted."));
      if (signal.type === "use-reconnect") ready.reject(new ReconnectRequired());
      if (signal.type === "answer") {
        void peer.setRemoteDescription({ type: "answer", sdp: signal.sdp }).catch(error => ready.reject(error));
      }
    });
    if (closed) { mailbox.close(); return; }
    await peer.setLocalDescription(await peer.createOffer());
    if (!closed) await mailbox.send(invite.hostPublicKey, { type: "offer", attempt, sdp: peer.localDescription!.sdp, displayName: name, reconnectPublicKey });
  };
  try {
    void negotiate().catch(error => ready.reject(error));
    await ready.promise;
  } catch (error) {
    disconnected(new Error(reason(error)));
    await peer.close();
    throw error;
  } finally {
    clearTimeout(timeout);
    mailbox?.close();
  }

  /** Await the host's acknowledgment of either a game move or a profile edit. */
  async function request(id: string, fields: Record<string, unknown>) {
    if (closed || channel.readyState !== "open") throw new Error("Disconnected from host.");
    if (pending.has(id)) throw new Error("Command already in flight.");
    const reply = Promise.withResolvers<Record<string, unknown>>();
    pending.set(id, reply);
    const timer = setTimeout(() => reply.reject(new Error("Timed out waiting for host.")), connectTimeout);
    try {
      send(channel, { id, ...fields });
      return await reply.promise;
    } finally {
      clearTimeout(timer);
      pending.delete(id);
    }
  }

  return {
    /** Save locally to reconnect to this seat. */
    reconnect,
    /** Public presence at this table. */
    get room() { return structuredClone(room); },
    /** The host binds this profile to the authenticated data channel. */
    async setDisplayName(value: string) {
      await request(crypto.randomUUID(), { type: "profile", displayName: profileName(value) });
    },
    /** Whether this seat can still exchange moves with its host. */
    get connected() { return !closed && channel.readyState === "open"; },
    /** Last personalized state pushed by the host. */
    get state() { return structuredClone(state); },
    /** Board configuration sent when the channel opened. */
    get board() { return board; },
    /** Subscribe to game and room updates until the returned unsubscribe function is called. */
    onChange(listener: () => void) {
      updates.addEventListener("change", listener);
      return () => updates.removeEventListener("change", listener);
    },
    /** Send a move against the observed revision. Reuse the ID to recover its receipt after reconnecting. */
    async play(action: GameAction, id: string = crypto.randomUUID()): Promise<Receipt> {
      const reply = await request(id, { revision: state.revision, action });
      if (!reply.receipt) throw new Error("Invalid response from host.");
      return reply.receipt as Receipt;
    },
    /** Leave the seat available for reconnection with the guest credential. */
    async close() {
      disconnected(new Error("Game channel closed."));
      await peer.close();
    },
  };
}
