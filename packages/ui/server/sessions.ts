import { acceptManualOffer, hostGame, joinGame, profileName, Table, type GameAction, type GuestSeat, type ManualOffer, type PeerOptions, type Receipt } from "@railway-winds/connection";
import { practice } from "./practice";
import { hostPlayerCounts } from "../src/hosting";
import { scenes, type Scene } from "../src/scenes";
import type { TableView } from "../src/session-types";

/** One private browser session backed by a local engine or a network seat. */
interface Session {
  view(): TableView;
  selectSeat?(playerId: unknown): void;
  setUnlimitedCards?(enabled: boolean): void;
  createOffer?(player: string, reusePending: boolean): Promise<ManualOffer>;
  applyReply?(player: string, reply: unknown): Promise<void>;
  reissueInvite?(player: string): void;
  setDisplayName?(name: string): void | Promise<void>;
  play(action: GameAction, id: string): Receipt | Promise<Receipt>;
  close(): void | Promise<void>;
}

/** Accept WebSocket relays supported by the connection layer. */
function relay(value: unknown) {
  if (typeof value !== "string" || !URL.canParse(value) || !["ws:", "wss:"].includes(new URL(value).protocol)) {
    throw new Error("Enter a WebSocket relay URL.");
  }
  return value;
}

/** Assign stable seats before the opening deal. Older local clients can still send named seats. */
function hostPlayers(input: Record<string, unknown>): string[] {
  if (input.playerCount !== undefined || input.players === undefined) {
    if (typeof input.playerCount !== "number" || !hostPlayerCounts.includes(input.playerCount)) {
      throw new Error("Choose two to five players, including the host.");
    }
    return Array.from({ length: input.playerCount }, (_, i) => `#${i + 1}`);
  }
  if (!Array.isArray(input.players) || !hostPlayerCounts.includes(input.players.length) ||
    !input.players.every(p => typeof p === "string" && p.trim().length && p.length <= 32)) {
    throw new Error("Enter two to five player names in seating order.");
  }
  return input.players.map(p => p.trim());
}

function iceOptions(): Partial<PeerOptions> {
  return Bun.env.RAILWAY_ICE_SERVERS ? { iceServers: JSON.parse(Bun.env.RAILWAY_ICE_SERVERS) } : {};
}

function networkSession(seat: Awaited<ReturnType<typeof hostGame>> | GuestSeat, manual: boolean): Session {
  const host = "invites" in seat ? seat : undefined;
  const { stationRules, endgame } = seat.board;
  return {
    view: () => ({
      mode: host ? "host" : "guest", state: seat.state, room: seat.room, rules: { stationRules, endgame }, manual,
      connected: "connected" in seat ? seat.connected : true, invites: host && !manual ? [...host.invites] : undefined,
    }),
    createOffer: manual ? host?.createManualOffer : undefined, applyReply: manual ? host?.applyManualReply : undefined,
    reissueInvite: manual ? host?.resetManualSeat : host?.reissueInvite,
    setDisplayName: seat.setDisplayName, play: seat.play, close: seat.close,
  };
}

/** Create a loopback API with an independent capability for every game or playground. */
export function tableApi() {
  interface Command {
    revision: number;
    playerId: string;
    action: string;
    receipt: Promise<Receipt>;
  }
  const sessions = new Map<string, { seat: Session; commands: Map<string, Command>; busy: boolean; }>();
  const waiting = new Map<string, Awaited<ReturnType<typeof acceptManualOffer>>>();
  async function open(input: Record<string, unknown>): Promise<Session> {
    const displayName = input.displayName === undefined ? undefined : profileName(input.displayName);
    if (input.mode === "solo" || input.mode === "playground") {
      const mode = input.mode;
      const scene = input.scene ?? "free";
      if (typeof scene !== "string" || !Object.hasOwn(scenes, scene)) throw new Error("Unknown practice scenario.");
      const name = mode === "solo" ? "You" : "Ada";
      const table = mode === "solo" ? new Table([name]) : practice(scene as Scene);
      if (mode === "playground" && input.unlimitedCards === true) table.setUnlimitedTrainCards(true);
      const board = table.board;
      const first = table.state(name);
      let playerId = first.openingPlayerId ?? first.currentPlayerId ?? name;
      const room = mode === "solo" ? { revision: 0, members: [{ id: name, displayName: displayName ?? "", connected: true, joins: 1 }] } : undefined;
      return {
        view: () => ({
          mode, scene: mode === "playground" ? scene as Scene : undefined, unlimitedCards: table.unlimitedTrainCards, state: table.state(playerId),
          rules: { stationRules: board.stationRules, endgame: board.endgame }, room, connected: true
        }),
        selectSeat: mode === "playground" ? id => {
          if (typeof id !== "string" || !first.players.some(p => p.id === id)) throw new Error("Unknown playground seat.");
          playerId = id;
        } : undefined,
        setUnlimitedCards: mode === "playground" ? enabled => table.setUnlimitedTrainCards(enabled) : undefined,
        setDisplayName: room ? name => { room.members[0].displayName = name; room.revision++; } : undefined,
        play: (action, id) => table.submit(playerId, { action, id, revision: table.revision }), close() { },
      };
    }
    const peerOptions = iceOptions();
    const mode = input.mode;
    if (mode === "host") {
      const players = hostPlayers(input);
      const relayUrl = input.relayUrl === undefined ? undefined : relay(input.relayUrl);
      const seat = await hostGame({ players, hostId: players[0], relayUrl, peerOptions, displayName });
      return networkSession(seat, seat.manual);
    } else if (mode === "guest") {
      let seat: GuestSeat;
      const credential = input.invite ?? input.reconnect;
      if (!credential || typeof credential !== "object" ||
        !("hostPublicKey" in credential) || typeof credential.hostPublicKey !== "string" || !("relayUrl" in credential)) {
        throw new Error("Paste a private seat invitation.");
      }
      const address = { relayUrl: relay(credential.relayUrl), hostPublicKey: credential.hostPublicKey };
      if (input.invite !== undefined && "seatSecret" in credential && typeof credential.seatSecret === "string") {
        if (input.reconnectSecret !== undefined && typeof input.reconnectSecret !== "string") throw new Error("Invalid seat invite.");
        seat = await joinGame({ ...address, seatSecret: credential.seatSecret }, peerOptions, displayName, input.reconnectSecret);
      } else if (input.invite === undefined && "reconnectSecret" in credential && typeof credential.reconnectSecret === "string") {
        seat = await joinGame({ ...address, reconnectSecret: credential.reconnectSecret }, peerOptions, displayName);
      } else throw new Error("Invalid seat invite.");
      return networkSession(seat, false);
    }
    throw new Error("Unknown table mode.");
  }
  return async (request: Request) => {
    const url = new URL(request.url);
    const origin = request.headers.get("origin");
    if (!["localhost", "127.0.0.1"].includes(url.hostname) || (origin && origin !== url.origin) ||
      request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
    const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
    try {
      const posting = request.method === "POST";
      if (posting && !request.headers.get("content-type")?.startsWith("application/json")) return json({ error: "Expected JSON." }, 415);
      if (posting && url.pathname === "/api/manual-accept") {
        const { invite, displayName, reconnectSecret } = await request.json();
        if (typeof reconnectSecret !== "string") throw new Error("Invalid reconnect key.");
        const guest = await acceptManualOffer(invite, iceOptions(), displayName, reconnectSecret);
        const key = crypto.randomUUID();
        waiting.set(key, guest);
        void guest.connected.then(connected => {
          if (!waiting.delete(key)) return;
          sessions.set(key, { seat: networkSession(connected, true), commands: new Map(), busy: false });
        }, () => waiting.delete(key));
        return json({ key, reply: guest.reply });
      }
      if (posting && url.pathname === "/api/open") {
        const session = await open(await request.json());
        const key = crypto.randomUUID();
        sessions.set(key, { seat: session, commands: new Map(), busy: false });
        return json({ key, view: session.view() });
      }
      const key = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
      const exchange = waiting.get(key);
      if (exchange && request.method === "GET" && url.pathname === "/api/manual-status") return json({ reply: exchange.reply });
      if (exchange && posting && url.pathname === "/api/close") {
        waiting.delete(key);
        await exchange.close();
        return json({});
      }
      const entry = sessions.get(key);
      if (!entry) return json({ error: "This local session has ended." }, 404);
      const session = entry.seat;
      if (request.method === "GET" && url.pathname === "/api/state") return json(session.view());
      if (request.method === "GET" && url.pathname === "/api/manual-status") return json({ view: session.view() });
      if (posting && (url.pathname === "/api/manual-offer" || url.pathname === "/api/manual-reply")) {
        if (!session.createOffer || !session.applyReply) return json({ error: "Only the host can exchange invitations." }, 403);
        const { playerId, reply } = await request.json();
        if (typeof playerId !== "string") throw new Error("Unknown manual seat.");
        if (url.pathname === "/api/manual-offer") return json(await session.createOffer(playerId, true));
        await session.applyReply(playerId, reply);
        return json({});
      }
      if (posting && url.pathname === "/api/reinvite") {
        if (!session.reissueInvite) return json({ error: "Only the host can replace an invitation." }, 403);
        const { playerId, roomRevision } = await request.json();
        if (typeof playerId !== "string" || roomRevision !== session.view().room?.revision) {
          return json({ error: "The table changed. Try again." }, 409);
        }
        session.reissueInvite(playerId);
        return json(session.view());
      }
      if (posting && url.pathname === "/api/profile" && session.setDisplayName) {
        const { displayName } = await request.json();
        await session.setDisplayName(profileName(displayName));
        return json(session.view());
      }
      if (posting && url.pathname === "/api/practice-cards") {
        if (!session.setUnlimitedCards) return json({ error: "This option is only available in the playground." }, 403);
        const { enabled, revision } = await request.json();
        if (typeof enabled !== "boolean") return json({ error: "Invalid practice supply." }, 400);
        if (entry.busy || revision !== session.view().state.revision) return json({ error: "The table changed. Try again." }, 409);
        session.setUnlimitedCards(enabled);
        return json(session.view());
      }
      if (posting && url.pathname === "/api/seat") {
        if (!session.selectSeat) return json({ error: "Seat switching is only available in the playground." }, 403);
        const { playerId } = await request.json();
        if (entry.busy) return json({ error: "Wait for the current move to finish." }, 409);
        session.selectSeat(playerId);
        return json(session.view());
      }
      if (posting && url.pathname === "/api/play") {
        const { revision, action, id, playerId } = await request.json();
        if (typeof id !== "string" || !id || id.length > 128) return json({ error: "Invalid move ID." }, 400);
        const state = session.view().state;
        if (session.selectSeat && playerId !== state.playerId) return json({ error: "The selected seat has changed." }, 409);
        const signature = JSON.stringify(action);
        const earlier = entry.commands.get(id);
        if (earlier) {
          if (earlier.playerId !== state.playerId || earlier.action !== signature || earlier.revision !== revision) return json({ error: "Move ID already used." }, 409);
          return json({ receipt: await earlier.receipt, view: session.view() });
        }
        if (entry.busy || revision !== state.revision) return json({ error: "The table changed. Review the current turn." }, 409);
        entry.busy = true;
        const receipt = Promise.resolve().then(() => session.play(action, id));
        entry.commands.set(id, { playerId: state.playerId, revision, action: signature, receipt });
        try {
          return json({ receipt: await receipt, view: session.view() });
        } catch (error) {
          entry.commands.delete(id);
          throw error;
        } finally { entry.busy = false; }
      }
      if (posting && url.pathname === "/api/close") {
        sessions.delete(key);
        await session.close();
        return json({});
      }
      return json({ error: "Unknown table operation." }, 404);
    } catch (error) { return json({ error: error instanceof Error ? error.message : "Table operation failed." }, 400); }
  };
}
