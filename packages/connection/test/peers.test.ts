import { expect, test } from "bun:test";
import { hostGame, joinGame, type GameAction } from "@railway-winds/connection";
import { localRelay, loopback, waitFor } from "../../multiplayer/test/loopback";

test("two guests use private WebRTC channels, take turns, and resume a draw after reconnecting", async () => {
  const relay = localRelay();
  const host = await hostGame({ players: ["Ana", "Ben", "Cy"], hostId: "Cy", displayName: "Host", relayUrl: relay.url, peerOptions: loopback });
  const guests: Awaited<ReturnType<typeof joinGame>>[] = [];
  try {
    const ana = await joinGame(host.invites.get("Ana")!, loopback, "  Ana Júlia  ");
    guests.push(ana);
    const ben = await joinGame(host.invites.get("Ben")!, loopback);
    guests.push(ben);
    // The later guest receives the current roster and the earlier guest hears about the new arrival.
    await waitFor(() => ana.room?.revision === host.room.revision);
    expect(ana.room).toEqual(ben.room!);
    expect(ben.room!.members.map(m => [m.displayName, m.connected, m.joins])).toEqual([
      ["Ana Júlia", true, 1], ["", true, 1], ["Host", true, 1],
    ]);
    await ben.setDisplayName("Ana Júlia");
    host.setDisplayName("Conductor");
    await waitFor(() => ana.room?.revision === host.room.revision && ben.room?.revision === host.room.revision);
    expect(ana.room!.members.map(m => m.displayName)).toEqual(["Ana Júlia", "Ana Júlia", "Conductor"]);
    expect(host.state.revision).toBe(0);
    // The invitations select different seats. Each guest sees only their own dealt cards.
    expect(ana.state.playerId).toBe("Ana");
    expect(ben.state.playerId).toBe("Ben");
    expect(ben.board.routes.length).toBe(host.board.routes.length);
    const anaTickets = ana.state.hand.objectives.map(ticket => ticket.id);
    const benTickets = ben.state.hand.objectives.map(ticket => ticket.id);
    for (const id of anaTickets) expect(JSON.stringify(ben.state)).not.toContain(JSON.stringify(id));
    await expect(ben.play({ type: "keepObjectives", ids: benTickets })).rejects.toThrow(/seating order/);
    await ana.play({ type: "keepObjectives", ids: anaTickets });
    await waitFor(() => ben.state.revision === 1);
    await ben.play({ type: "keepObjectives", ids: benTickets });
    host.play({ type: "keepObjectives", ids: host.state.hand.objectives.map(ticket => ticket.id) });
    await waitFor(() => ana.state.currentPlayerId === "Ana");

    // Losing the first draw acknowledgment must not turn a retry into a second draw.
    const receipt = await ana.play({ type: "drawTrainCard" }, "first-pick");
    const hand = ana.state.hand;
    await ana.close();
    await waitFor(() => !host.room.members[0].connected);
    const resumed = await joinGame(ana.reconnect, loopback);
    guests.push(resumed);
    await waitFor(() => ben.room?.revision === host.room.revision);
    expect(ben.room!.members[0]).toEqual({ id: "Ana", connected: true, joins: 2, displayName: "Ana Júlia" });
    expect(resumed.state.hand).toEqual(hand);
    expect(resumed.state.trainCardPicksRemaining).toBe(1);
    expect(await resumed.play({ type: "drawTrainCard" }, "first-pick")).toEqual(receipt);
    expect(host.state.revision).toBe(receipt.revision);
    await resumed.play({ type: "drawTrainCard" });
    await waitFor(() => ben.state.currentPlayerId === "Ben");

    // Only the three signed offer/answer pairs visited the relay. All moves used the game channels.
    expect(relay.events).toHaveLength(6);
    for (const event of relay.events) {
      expect(event.content).not.toContain("a=candidate:");
      expect(event.content).not.toContain("drawTrainCard");
    }
    // An established table keeps playing while the signaling relay is offline.
    await relay.close();
    let changes = 0;
    const off = host.onChange(() => changes++);
    await ben.play({ type: "drawTrainCard" });
    off();
    expect(changes).toBe(1);
    expect(host.state.trainCardPicksRemaining).toBe(1);
  } finally {
    await Promise.all(guests.map(guest => guest.close()));
    await host.close();
    await relay.close();
  }
}, 60_000);

test("rejoining an active seat replaces the old channel and restores a private objective choice", async () => {
  const relay = localRelay();
  const host = await hostGame({ players: ["Ben", "Ana"], hostId: "Ana", relayUrl: relay.url, peerOptions: loopback });
  const guests: Awaited<ReturnType<typeof joinGame>>[] = [];
  try {
    const invite = host.invites.get("Ben")!;
    const first = await joinGame(invite, loopback);
    guests.push(first);
    await first.play({ type: "keepObjectives", ids: first.state.hand.objectives.map(ticket => ticket.id) });
    host.play({ type: "keepObjectives", ids: host.state.hand.objectives.map(ticket => ticket.id) });
    await waitFor(() => first.state.currentPlayerId === "Ben");
    await first.play({ type: "drawObjectives" });
    const offer = first.state.hand.offeredObjectives;
    expect(offer).toHaveLength(3);
    expect(host.invites.has("Ben")).toBe(false);
    await expect(joinGame(invite, loopback)).rejects.toThrow("already been accepted");
    expect(first.connected).toBe(true);
    // The accepting guest can recover with the key saved before the original welcome.
    const next = await joinGame(invite, loopback, undefined, first.reconnect.reconnectSecret);
    guests.push(next);
    // Replacing a still-connected channel uses the same seat and does not announce a second arrival.
    expect(host.room.members[0].joins).toBe(1);
    expect(next.state.hand.offeredObjectives).toEqual(offer);
    expect(host.state.hand.offeredObjectives).toEqual([]);
    const choice: GameAction = { type: "keepObjectives", ids: [offer[0].id] };
    await expect(first.play(choice)).rejects.toThrow();
    await next.play(choice);
    expect(host.state.currentPlayerId).toBe("Ana");
  } finally {
    await Promise.all(guests.map(guest => guest.close()));
    await host.close();
    await relay.close();
  }
}, 60_000);

test("profile broadcasts publish the first and latest edit per seat in a burst", async () => {
  const relay = localRelay();
  const host = await hostGame({ players: ["A", "B"], hostId: "A", relayUrl: relay.url, peerOptions: loopback });
  const guest = await joinGame(host.invites.get("B")!, loopback);
  try {
    const before = host.room.revision;
    await guest.setDisplayName("First");
    await guest.setDisplayName("Second");
    await guest.setDisplayName("Latest");
    expect(host.room.revision).toBe(before + 1);
    await waitFor(() => guest.room?.members[1].displayName === "Latest");
    expect(host.room.revision).toBe(before + 2);
    expect(host.state.revision).toBe(0);
  } finally {
    await guest.close();
    await host.close();
    await relay.close();
  }
}, 10_000);
