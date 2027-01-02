import type { RTCDataChannel } from "werift";
import { exchangeTimeout, readOffer, signReply } from "./manual";
import { generateSecretKey, getPublicKey } from "nostr-tools/pure";
import { isRecord, roomMessage, receiptHeader, viewHeader, type WireProtocol, type GameMessages, type SeatView, type MoveReceipt } from "./protocol";
import { connectTimeout, createManualPeer, createPeer, send, type PeerOptions } from "./peer";
import { createReconnect, openMailbox, readSeatKey, type SeatInvite, type SeatReconnect } from "./signaling";
import { profileName, type RoomState } from "./room";

class ReconnectRequired extends Error {}

/** An older protocol may request a move outside the current action vocabulary. */
type ResponseToView<Setup, View extends object> = (setup: Setup, view: View & SeatView) => unknown;

/** Bind a guest to one game's protocol and runtime decoders. */
export function createGuestClient<Action, Setup, View extends object, Result extends object, Reply extends string>(
  wire: WireProtocol<string, Reply>, messages: GameMessages<Action, Setup, View, Result>,
  responseToView?: ResponseToView<Setup, View>) {
  /** Join or resume an invited seat. Resolves after receiving the host's personalized opening snapshot. */
  async function joinGame(invite: SeatInvite | SeatReconnect, peerOptions?: Partial<PeerOptions>, displayName?: string,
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
    const endpoint = guestEndpoint(peer, wire.channel, messages, responseToView);
    endpoint.attach(peer.createDataChannel(wire.channel, { ordered: true }));
    const { ready } = endpoint;
    const timeout = setTimeout(() => ready.reject(new Error("Timed out connecting to host.")), connectTimeout);
    let mailbox: Awaited<ReturnType<typeof openMailbox>> | undefined;
    // Observe the handshake promise immediately, including while the relay and ICE candidates are gathering.
    const negotiate = async () => {
      mailbox = await openMailbox(wire.channel, invite.relayUrl, secret, [invite.hostPublicKey], (_, signal) => {
        if (endpoint.closed || signal.attempt !== attempt) return;
        if (signal.type === "redeemed") ready.reject(new Error("This invitation has already been accepted."));
        if (signal.type === "use-reconnect") ready.reject(new ReconnectRequired());
        if (signal.type === "answer") {
          void peer.setRemoteDescription({ type: "answer", sdp: signal.sdp }).catch(error => ready.reject(error));
        }
      });
      if (endpoint.closed) { mailbox.close(); return; }
      await peer.setLocalDescription(await peer.createOffer());
      if (!endpoint.closed) await mailbox.send(invite.hostPublicKey, { type: "offer", attempt, sdp: peer.localDescription!.sdp, displayName: name, reconnectPublicKey });
    };
    try {
      void negotiate().catch(error => ready.reject(error));
      await ready.promise;
    } catch (error) {
      await endpoint.seat.close();
      throw error;
    } finally {
      clearTimeout(timeout);
      mailbox?.close();
    }

    return Object.assign(endpoint.seat, { reconnect });
  }

  /** Accept an invitation locally and give the host a reply before waiting for the private view. */
  async function acceptManualOffer(value: unknown, peerOptions?: Partial<PeerOptions>, displayName?: string,
    savedReconnectSecret?: string) {
    const offer = readOffer(wire.offerType, value);
    const remaining = Math.min(exchangeTimeout, offer.expiresAt - Date.now());
    if (remaining <= 0) throw new Error("Manual exchange timed out.");
    const name = displayName === undefined ? undefined : profileName(displayName);
    if (offer.returning && !savedReconnectSecret) throw new Error("Use the browser that accepted this seat or ask the host to replace its invitation.");
    const reconnectSecret = savedReconnectSecret ?? Buffer.from(generateSecretKey()).toString("hex");
    if (!/^[a-f0-9]{64}$/.test(reconnectSecret)) throw new Error("Invalid reconnect key.");
    const peer = createManualPeer(peerOptions);
    const endpoint = guestEndpoint(peer, wire.channel, messages, responseToView, offer.player);
    peer.onDataChannel.subscribe(endpoint.attach);
    const timer = setTimeout(() => endpoint.ready.reject(new Error("Manual exchange timed out.")), remaining);
    const connected = endpoint.ready.promise.then(() => endpoint.seat, async error => { await peer.close(); throw error; })
      .finally(() => clearTimeout(timer));
    // The player may still be copying the reply when the peer disconnects.
    void connected.catch(() => {});
    try {
      await peer.setRemoteDescription({ type: "offer", sdp: offer.sdp });
      await peer.setLocalDescription(await peer.createAnswer());
      const reply = signReply(wire.replyType, offer, peer.localDescription!.sdp, name, Buffer.from(reconnectSecret, "hex"));
      return { reply, reconnectSecret, connected, close: endpoint.seat.close };
    } catch (error) { await endpoint.seat.close(); throw error; }
  }

  return { joinGame, acceptManualOffer };
}

/** Maintain one guest's private view and pending requests over an authenticated channel. */
function guestEndpoint<Action, Setup, View extends object, Result extends object>(
  peer: ReturnType<typeof createPeer>, channelLabel: string, messages: GameMessages<Action, Setup, View, Result>,
  responseToView?: ResponseToView<Setup, View>, expectedPlayer?: string) {
  let channel: RTCDataChannel | undefined;
  const ready = Promise.withResolvers<void>();
  const updates = new EventTarget();
  const pending = new Map<string, ReturnType<typeof Promise.withResolvers<Record<string, unknown>>>>();
  let state: View & SeatView;
  let board: Setup;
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
  function receiveView(raw: unknown, player?: string) {
    const header = viewHeader.parse(raw);
    if (player !== undefined && header.playerId !== player) throw new Error("Unexpected seat.");
    state = { ...messages.readView(raw), ...header };
    const action = responseToView?.(board, state);
    if (action !== undefined) send(channel!, { id: crypto.randomUUID(), revision: state.revision, action });
  }

  function attach(incoming: RTCDataChannel) {
    if (channel || incoming.label !== channelLabel || !incoming.ordered ||
      incoming.maxRetransmits !== null || incoming.maxPacketLifeTime !== null) { incoming.close(); return; }
    channel = incoming;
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
            board = messages.readSetup(message.board);
            room = roomMessage.parse(message.room);
            receiveView(message.state, expectedPlayer);
            welcomed = true;
            ready.resolve();
            break;
          case "room":
            room = roomMessage.parse(message.room);
            updates.dispatchEvent(new Event("change"));
            break;
          case "state": {
            receiveView(message.state, state.playerId);
            updates.dispatchEvent(new Event("change"));
            break;
          }
          case "accepted": case "rejected": {
            if (typeof message.id !== "string") return;
            const request = pending.get(message.id);
            if (message.type === "accepted") {
              if (message.receipt !== undefined) {
                const header = receiptHeader.parse(message.receipt);
                message.receipt = { ...messages.readReceipt(message.receipt), ...header };
              }
              request?.resolve(message);
            } else request?.reject(new Error(String(message.error)));
            break;
          }
        }
      } catch { disconnected(new Error("Invalid response from host.")); void peer.close(); }
    });
  }

  /** Await the host's acknowledgment of either a game move or a profile edit. */
  async function request(id: string, fields: Record<string, unknown>) {
    if (closed || channel?.readyState !== "open") throw new Error("Disconnected from host.");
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

  const seat = {
    /** Public presence at this table. */
    get room() { return structuredClone(room); },
    /** The host binds this profile to the authenticated data channel. */
    async setDisplayName(value: string) {
      await request(crypto.randomUUID(), { type: "profile", displayName: profileName(value) });
    },
    /** Whether this seat can still exchange moves with its host. */
    get connected() { return !closed && channel?.readyState === "open"; },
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
    async play(action: Action, id: string = crypto.randomUUID()): Promise<Result & MoveReceipt> {
      const reply = await request(id, { revision: state.revision, action: messages.readAction(action) });
      if (!reply.receipt) throw new Error("Invalid response from host.");
      return reply.receipt as Result & MoveReceipt;
    },
    /** Leave the seat available for reconnection with the guest credential. */
    async close() {
      disconnected(new Error("Game channel closed."));
      await peer.close();
    },
  };
  return { seat, attach, ready, get closed() { return closed; } };
}
