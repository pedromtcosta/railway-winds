import type { GameOptions } from "@railway-winds/game-engine";
import type { RTCDataChannel } from "werift";
import { isRecord, type GameAction } from "./actions";
import { channelLabel, connectTimeout, createManualPeer, createPeer, reason, send, type PeerOptions } from "./peer";
import { identity, openMailbox, type SeatInvite, type Signal } from "./signaling";
import { exchangeTimeout, readReply, signOffer, type ManualOffer } from "./manual";
import { Table } from "./table";
import { profileName, type RoomState } from "./room";

/** Start a game in seating order and listen for offers from its invited seats. */
export async function hostGame(options: {
  /** Player IDs in opening and turn order, including the host. */
  players: readonly string[];
  /** Seat controlled on this machine. */
  hostId: string;
  /** Host's public display name, independent of their seat ID. */
  displayName?: string;
  /** Omit for manual signaling, or supply a relay reachable by all seats. */
  relayUrl?: string;
  /** Map, decks and shuffle used by the authoritative engine. */
  gameOptions?: GameOptions;
  /** ICE settings shared by the host's peer connections. */
  peerOptions?: Partial<PeerOptions>;
}) {
  const { players, hostId, relayUrl } = options;
  if (!players.includes(hostId)) throw new Error("The host needs a seat at the table.");
  const table = new Table(players, options.gameOptions);
  const room: RoomState = { revision: 0, members: players.map(id => ({
    id, displayName: id === hostId ? profileName(options.displayName ?? "") : "",
    connected: id === hostId, joins: id === hostId ? 1 : 0,
  })) };
  const host = identity();
  const invites = new Map<string, SeatInvite>();
  interface SeatAccess { player: string; inviteKey: string; reconnectKey?: string; }
  const seats = new Map<string, SeatAccess>();
  function issueInvite(player: string) {
    const guest = identity();
    seats.set(player, { player, inviteKey: guest.pubkey });
    if (relayUrl !== undefined) invites.set(player, { relayUrl, hostPublicKey: host.pubkey, seatSecret: Buffer.from(guest.secret).toString("hex") });
  }
  for (const player of players) if (player !== hostId) issueInvite(player);
  function authors() {
    return [...seats.values()].flatMap(s => s.reconnectKey ? [s.inviteKey, s.reconnectKey] : [s.inviteKey]);
  }
  function availableKey(key: string | undefined): key is string {
    return !!key && /^[a-f0-9]{64}$/.test(key) && key !== host.pubkey && !authors().includes(key);
  }
  type Link = ReturnType<typeof createPeer>;
  const pending = new Map<string, Link>();
  interface Admission { claiming: boolean; nextKey?: string; name?: string; }
  const exchanges = new Map<string, {
    peer: Link; offer: ManualOffer; admit: (admission: Admission) => void;
  }>();
  const active = new Map<string, { peer: Link; channel: RTCDataChannel }>();
  const links = new Set<Link>();
  const updates = new EventTarget();
  let closed = false;

  /** Deliver arrivals, departures and profile changes even between game moves. */
  function publishRoom(welcomed?: string) {
    if (closed) return;
    room.revision++;
    for (const [id, { peer, channel }] of active) {
      if (id === welcomed) continue;
      try { send(channel, { type: "room", room }); } catch { void peer.close(); }
    }
    updates.dispatchEvent(new Event("change"));
  }

  const profileTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const queuedNames = new Map<string, string>();

  /** Publish the first change immediately and at most one latest value per seat per second thereafter. */
  function rename(player: string, value: unknown) {
    const member = room.members.find(m => m.id === player)!;
    const name = profileName(value);
    if (profileTimers.has(player)) {
      queuedNames.set(player, name);
      return;
    }
    if (member.displayName === name || closed) return;
    member.displayName = name;
    profileTimers.set(player, setTimeout(() => {
      profileTimers.delete(player);
      const latest = queuedNames.get(player);
      queuedNames.delete(player);
      if (latest !== undefined) rename(player, latest);
    }, 1000));
    publishRoom();
  }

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
    if (closed || offer.type !== "offer") return;
    const seat = [...seats.values()].find(s => sender === s.inviteKey || sender === s.reconnectKey);
    if (!seat) return;
    const claiming = sender === seat.inviteKey;
    const nextKey = offer.reconnectPublicKey;
    if (claiming && seat.reconnectKey) {
      const type = seat.reconnectKey === nextKey ? "use-reconnect" : "redeemed";
      await mailbox?.send(sender, { type, attempt: offer.attempt }).catch(() => {});
      return;
    }
    if (claiming && !availableKey(nextKey)) return;
    let name: string | undefined;
    if (offer.displayName !== undefined) {
      try { name = profileName(offer.displayName); } catch { return; }
    }
    const { peer, attach } = preparePeer(seat, () => ({ claiming, nextKey, name }), connectTimeout);
    peer.onDataChannel.subscribe(attach);
    try {
      await peer.setRemoteDescription({ type: "offer", sdp: offer.sdp });
      await peer.setLocalDescription(await peer.createAnswer());
      if (!closed && pending.get(seat.player) === peer) {
        await mailbox?.send(sender, { type: "answer", sdp: peer.localDescription!.sdp, attempt: offer.attempt });
      }
    } catch { await peer.close(); }
  }

  function preparePeer(seat: SeatAccess, admission: () => Admission | undefined, timeout: number) {
    const player = seat.player;
    const member = room.members.find(m => m.id === player)!;
    const peer = relayUrl === undefined ? createManualPeer(options.peerOptions) : createPeer(options.peerOptions);
    links.add(peer);
    const previous = pending.get(player);
    pending.set(player, peer);
    if (previous) void previous.close();
    const timer = setTimeout(() => void peer.close(), timeout);
    peer.connectionStateChange.subscribe(state => {
      if (state === "failed" || state === "disconnected") void peer.close();
      if (state !== "closed") return;
      clearTimeout(timer);
      links.delete(peer);
      if (exchanges.get(player)?.peer === peer) exchanges.delete(player);
      if (pending.get(player) === peer) pending.delete(player);
      if (active.get(player)?.peer === peer) {
        active.delete(player);
        member.connected = false;
        publishRoom();
      }
    });
    const attach = (channel: RTCDataChannel) => {
      if (channel.label !== channelLabel || !channel.ordered || channel.maxRetransmits !== null ||
          channel.maxPacketLifeTime !== null) { channel.close(); return; }
      /** Install exactly one channel for this offer and resume from the latest committed state. */
      const connected = () => {
        const authenticated = admission();
        if (!authenticated || closed || pending.get(player) !== peer) return;
        const { claiming, nextKey, name } = authenticated;
        clearTimeout(timer);
        pending.delete(player);
        const old = active.get(player);
        const arrival = { ...member, connected: true, joins: member.joins + (old ? 0 : 1),
          displayName: claiming && name !== undefined ? name : member.displayName };
        const nextRoom = { revision: room.revision + (old ? 0 : 1), members: room.members.map(m => m === member ? arrival : m) };
        // Recheck at commit time in case another seat registered this key during ICE.
        if (claiming && !availableKey(nextKey)) { void peer.close(); return; }
        try { send(channel, { type: "welcome", board: table.board, state: table.state(player), room: nextRoom }); }
        catch { void peer.close(); return; }
        if (claiming && nextKey) {
          invites.delete(player);
          seat.reconnectKey = nextKey;
          mailbox?.setAuthors(authors());
        }
        Object.assign(member, arrival);
        active.set(player, { peer, channel });
        if (old) void old.peer.close();
        else publishRoom(player);
        if (!claiming && name !== undefined) rename(player, name);
      };
      channel.onMessage.subscribe(raw => {
        if (active.get(player)?.channel !== channel || typeof raw !== "string") return;
        let id: unknown;
        let response;
        try {
          if (raw.length > 16_384) throw new Error("Command too large.");
          const command: unknown = JSON.parse(raw);
          id = isRecord(command) ? command.id : undefined;
          if (isRecord(command) && command.type === "profile") {
            if (typeof id !== "string" || !id || id.length > 128) throw new Error("Invalid command.");
            rename(player, command.displayName);
            response = { type: "accepted", id };
          } else {
            response = { type: "accepted", id, receipt: submit(player, command) };
          }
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
    };
    return { peer, attach };
  }

  const mailbox = relayUrl !== undefined ? await openMailbox(relayUrl, host.secret, authors(), (sender, offer) => { void accept(sender, offer); }) : undefined;
  function resetSeat(player: string) {
    if (closed || !seats.has(player)) throw new Error("Unknown guest seat.");
    exchanges.delete(player);
    const negotiating = pending.get(player);
    const connected = active.get(player);
    pending.delete(player);
    active.delete(player);
    queuedNames.delete(player);
    if (negotiating) void negotiating.close();
    if (connected) void connected.peer.close();
    issueInvite(player);
    mailbox?.setAuthors(authors());
    const member = room.members.find(m => m.id === player)!;
    member.connected = false;
    publishRoom();
  }
  return {
    manual: !mailbox,
    resetManualSeat(player: string) {
      if (mailbox) throw new Error("Unknown manual seat.");
      resetSeat(player);
    },
    async createManualOffer(player: string, reusePending = false) {
      const seat = seats.get(player);
      if (closed || mailbox || !seat) throw new Error("Unknown manual seat.");
      const waiting = exchanges.get(player);
      if (reusePending && waiting && waiting.offer.expiresAt > Date.now() && pending.get(player) === waiting.peer) return { ...waiting.offer };
      let admission: Admission | undefined;
      const { peer, attach } = preparePeer(seat, () => admission, exchangeTimeout);
      const expiresAt = Date.now() + exchangeTimeout;
      try {
        attach(peer.createDataChannel(channelLabel, { ordered: true }));
        await peer.setLocalDescription(await peer.createOffer());
        if (closed || pending.get(player) !== peer) throw new Error("This invitation has been replaced.");
        const offer = signOffer({ hostPublicKey: host.pubkey, seatId: seat.inviteKey, player, attempt: crypto.randomUUID(),
          returning: !!seat.reconnectKey, expiresAt, sdp: peer.localDescription!.sdp }, host.secret);
        exchanges.set(player, { peer, offer, admit: value => { admission = value; } });
        return { ...offer };
      } catch (error) { await peer.close(); throw error; }
    },
    async applyManualReply(player: string, value: unknown) {
      const exchange = exchanges.get(player);
      const seat = seats.get(player);
      if (closed || !exchange || !seat || Date.now() >= exchange.offer.expiresAt || pending.get(player) !== exchange.peer) {
        throw new Error("Create a fresh invitation for this seat.");
      }
      const reply = readReply(value);
      if (reply.player !== player || reply.hostPublicKey !== host.pubkey || reply.seatId !== seat.inviteKey ||
        reply.attempt !== exchange.offer.attempt) throw new Error("This reply belongs to a different invitation.");
      if (seat.reconnectKey ? reply.guestPublicKey !== seat.reconnectKey : !availableKey(reply.guestPublicKey)) {
        throw new Error("This reply uses the wrong reconnect key.");
      }
      const name = reply.displayName === undefined ? undefined : profileName(reply.displayName);
      exchanges.delete(player);
      exchange.admit({ claiming: !seat.reconnectKey, nextKey: reply.guestPublicKey, name });
      try { await exchange.peer.setRemoteDescription({ type: "answer", sdp: reply.sdp }); }
      catch (error) { await exchange.peer.close(); throw error; }
    },
    /** Private invitations indexed by player ID. */
    get invites() { return structuredClone(invites); },
    /** Revoke a claimed seat on every channel and issue a new private invitation for its current hand. */
    reissueInvite(player: string) {
      if (closed || !mailbox || !seats.has(player)) throw new Error("Unknown guest seat.");
      if (invites.has(player)) return { ...invites.get(player)! };
      resetSeat(player);
      return { ...invites.get(player)! };
    },
    /** Public roster, including reserved seats that have yet to join. */
    get room() { return structuredClone(room); },
    /** Publish the local host's changed profile. */
    setDisplayName(name: string) { rename(hostId, name); },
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
      for (const timer of profileTimers.values()) clearTimeout(timer);
      mailbox?.close();
      await Promise.all([...links].map(peer => peer.close()));
    },
  };
}
