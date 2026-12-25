import type { GameOptions } from "@railway-winds/game-engine";
import type { RTCDataChannel } from "werift";
import { isRecord, type GameAction } from "./actions";
import { channelLabel, connectTimeout, createPeer, reason, send, type PeerOptions } from "./peer";
import { identity, openMailbox, type SeatInvite, type Signal } from "./signaling";
import { Table } from "./table";

/** Start a game in seating order and listen for offers from its invited seats. */
export async function hostGame(options: {
  /** Player IDs in opening and turn order, including the host. */
  players: readonly string[];
  /** Seat controlled on this machine. */
  hostId: string;
  /** Signaling relay reachable by all seats. */
  relayUrl: string;
  /** Map, decks and shuffle used by the authoritative engine. */
  gameOptions?: GameOptions;
  /** ICE settings shared by the host's peer connections. */
  peerOptions?: Partial<PeerOptions>;
}) {
  const { players, hostId, relayUrl } = options;
  if (!players.includes(hostId)) throw new Error("The host needs a seat at the table.");
  const table = new Table(players, options.gameOptions);
  const host = identity();
  const invites = new Map<string, SeatInvite>();
  const seats = new Map<string, string>();
  for (const player of players) {
    if (player === hostId) continue;
    const guest = identity();
    seats.set(guest.pubkey, player);
    invites.set(player, { relayUrl, hostPublicKey: host.pubkey, seatSecret: Buffer.from(guest.secret).toString("hex") });
  }
  type Link = ReturnType<typeof createPeer>;
  const pending = new Map<string, Link>();
  const active = new Map<string, { peer: Link; channel: RTCDataChannel }>();
  const links = new Set<Link>();
  const updates = new EventTarget();
  let closed = false;

  /** Push a fresh private snapshot to each connected guest after a successful change. */
  function broadcast() {
    for (const [player, { peer, channel }] of active) {
      try { send(channel, { type: "state", state: table.state(player) }); }
      catch { void peer.close(); }
    }
  }

  /** Serialize local and remote moves through the same engine and receipt history. */
  function submit(player: string, command: unknown) {
    if (closed) throw new Error("The host has closed the game.");
    const before = table.revision;
    const receipt = table.submit(player, command);
    if (table.revision !== before) {
      broadcast();
      updates.dispatchEvent(new Event("change"));
    }
    return receipt;
  }

  /** Complete a new handshake before replacing that player's existing channel. */
  async function accept(sender: string, offer: Signal) {
    const player = seats.get(sender);
    if (closed || player === undefined || offer.type !== "offer") return;
    const peer = createPeer(options.peerOptions);
    links.add(peer);
    const previous = pending.get(player);
    pending.set(player, peer);
    if (previous) void previous.close();
    const timer = setTimeout(() => void peer.close(), connectTimeout);
    peer.connectionStateChange.subscribe(state => {
      if (state === "failed" || state === "disconnected") void peer.close();
      if (state !== "closed") return;
      clearTimeout(timer);
      links.delete(peer);
      if (pending.get(player) === peer) pending.delete(player);
      if (active.get(player)?.peer === peer) active.delete(player);
    });
    peer.onDataChannel.subscribe(channel => {
      if (channel.label !== channelLabel || !channel.ordered || channel.maxRetransmits !== null ||
          channel.maxPacketLifeTime !== null) { channel.close(); return; }
      /** Install exactly one channel for this offer and resume from the latest committed state. */
      const connected = () => {
        if (closed || pending.get(player) !== peer) return;
        clearTimeout(timer);
        pending.delete(player);
        const old = active.get(player);
        active.set(player, { peer, channel });
        if (old) void old.peer.close();
        try { send(channel, { type: "welcome", board: table.board, state: table.state(player) }); }
        catch { void peer.close(); }
      };
      channel.onMessage.subscribe(raw => {
        if (active.get(player)?.channel !== channel || typeof raw !== "string") return;
        let id: unknown;
        let response;
        try {
          if (raw.length > 16_384) throw new Error("Command too large.");
          const command: unknown = JSON.parse(raw);
          id = isRecord(command) ? command.id : undefined;
          const receipt = submit(player, command);
          response = { type: "accepted", id, receipt };
        } catch (error) {
          response = { type: "rejected", id: typeof id === "string" ? id : null, error: reason(error) };
        }
        try { send(channel, response); } catch { void peer.close(); }
      });
      channel.stateChanged.subscribe(state => {
        if (state === "open") connected();
        if (state === "closed") void peer.close();
      });
      if (channel.readyState === "open") connected();
    });
    try {
      await peer.setRemoteDescription({ type: "offer", sdp: offer.sdp });
      await peer.setLocalDescription(await peer.createAnswer());
      if (!closed && pending.get(player) === peer) {
        await mailbox.send(sender, { type: "answer", sdp: peer.localDescription!.sdp, attempt: offer.attempt });
      }
    } catch { await peer.close(); }
  }

  const mailbox = await openMailbox(relayUrl, host.secret, [...seats.keys()], (sender, offer) => { void accept(sender, offer); });
  return {
    /** Private invitations indexed by player ID. */
    invites,
    /** Host's own live view. */
    get state() { return table.state(hostId); },
    /** Static board configuration for the host. */
    get board() { return table.board; },
    /** Subscribe to changes made by the host or a guest. */
    onChange(listener: () => void) {
      updates.addEventListener("change", listener);
      return () => updates.removeEventListener("change", listener);
    },
    /** Play the local seat using the same validation and notifications as a guest. */
    play(action: GameAction, id: string = crypto.randomUUID()) {
      return submit(hostId, { id, revision: table.revision, action });
    },
    /** Stop accepting moves and release relay and peer sockets. */
    async close() {
      closed = true;
      mailbox.close();
      await Promise.all([...links].map(peer => peer.close()));
    },
  };
}
