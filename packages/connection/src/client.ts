import type { GameAction } from "./actions";
import { isRecord } from "./actions";
import { channelLabel, connectTimeout, createPeer, reason, send, type PeerOptions } from "./peer";
import { openMailbox, readSeatKey, type SeatInvite } from "./signaling";
import type { Board, PlayerState, Receipt } from "./table";

/** Join or resume an invited seat. Resolves after receiving the host's personalized opening snapshot. */
export async function joinGame(invite: SeatInvite, peerOptions?: Partial<PeerOptions>) {
  const secret = readSeatKey(invite);
  const attempt = crypto.randomUUID();
  const peer = createPeer(peerOptions);
  const channel = peer.createDataChannel(channelLabel, { ordered: true });
  const ready = Promise.withResolvers<void>();
  const updates = new EventTarget();
  const pending = new Map<string, ReturnType<typeof Promise.withResolvers<Receipt>>>();
  let state: PlayerState;
  let board: Board;
  let closed = false;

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
    if (typeof raw !== "string") return;
    try {
      const message = JSON.parse(raw);
      if (!isRecord(message)) return;
      switch (message.type) {
        case "welcome":
          board = message.board as Board;
          state = message.state as PlayerState;
          ready.resolve();
          break;
        case "state":
          state = message.state as PlayerState;
          updates.dispatchEvent(new Event("change"));
          break;
        case "accepted": case "rejected": {
          if (typeof message.id !== "string") return;
          const request = pending.get(message.id);
          if (message.type === "accepted") request?.resolve(message.receipt as Receipt);
          else request?.reject(new Error(String(message.error)));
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
      if (!closed && signal.type === "answer" && signal.attempt === attempt) {
        void peer.setRemoteDescription({ type: "answer", sdp: signal.sdp }).catch(error => ready.reject(error));
      }
    });
    if (closed) { mailbox.close(); return; }
    await peer.setLocalDescription(await peer.createOffer());
    if (!closed) await mailbox.send(invite.hostPublicKey, { type: "offer", attempt, sdp: peer.localDescription!.sdp });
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

  return {
    /** Whether this seat can still exchange moves with its host. */
    get connected() { return !closed && channel.readyState === "open"; },
    /** Last personalized state pushed by the host. */
    get state() { return structuredClone(state); },
    /** Board configuration sent when the channel opened. */
    get board() { return board; },
    /** Subscribe to new game revisions until the returned unsubscribe function is called. */
    onChange(listener: () => void) {
      updates.addEventListener("change", listener);
      return () => updates.removeEventListener("change", listener);
    },
    /** Send a move against the observed revision. Reuse the ID to recover its receipt after reconnecting. */
    async play(action: GameAction, id: string = crypto.randomUUID()): Promise<Receipt> {
      if (closed || channel.readyState !== "open") throw new Error("Disconnected from host.");
      if (pending.has(id)) throw new Error("Command already in flight.");
      const request = Promise.withResolvers<Receipt>();
      pending.set(id, request);
      const timer = setTimeout(() => request.reject(new Error("Timed out waiting for host.")), connectTimeout);
      try {
        send(channel, { id, revision: state.revision, action });
        return await request.promise;
      } finally {
        clearTimeout(timer);
        pending.delete(id);
      }
    },
    /** Leave the seat available for reconnection with the same invite. */
    async close() {
      disconnected(new Error("Game channel closed."));
      await peer.close();
    },
  };
}
