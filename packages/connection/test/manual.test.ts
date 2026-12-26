import { expect, spyOn, test } from "bun:test";
import { acceptManualOffer, hostGame } from "@railway-winds/connection";
import { loopback, waitFor } from "./loopback";

test("a manual reply admits one invited seat, and a fresh exchange resumes its hand", async () => {
  const host = await hostGame({ hostId: "Ana", players: ["Ben", "Ana", "Cy"], peerOptions: loopback });
  const guests: Awaited<ReturnType<typeof acceptManualOffer>>[] = [];
  try {
    const offer = await host.createManualOffer("Ben");
    expect(offer.sdp).toContain("a=candidate:");
    await expect(acceptManualOffer({ ...offer, player: "Cy" }, loopback)).rejects.toThrow("Invalid manual invitation");
    const guest = await acceptManualOffer(offer, loopback, "Benji");
    guests.push(guest);
    expect(guest.reply.sdp).toContain("a=candidate:");
    expect(JSON.stringify(guest.reply)).not.toContain(guest.reconnectSecret);
    await host.createManualOffer("Cy");
    await expect(host.applyManualReply("Cy", guest.reply)).rejects.toThrow("different invitation");
    await expect(host.applyManualReply("Ben", { ...guest.reply, sdp: "changed" })).rejects.toThrow("Invalid manual reply");
    expect(host.room.members[0].joins).toBe(0);

    const clock = spyOn(Date, "now").mockReturnValue(offer.expiresAt + 1);
    try {
      await expect(host.applyManualReply("Ben", guest.reply)).rejects.toThrow("fresh invitation");
      await expect(acceptManualOffer(offer, loopback)).rejects.toThrow("timed out");
    } finally { clock.mockRestore(); }

    await host.applyManualReply("Ben", guest.reply);
    const ben = await guest.connected;
    expect(ben.state.playerId).toBe("Ben");
    expect(host.room.members[0].displayName).toBe("Benji");
    await expect(host.applyManualReply("Ben", guest.reply)).rejects.toThrow("fresh invitation");
    await ben.play({ type: "keepObjectives", ids: ben.state.hand.objectives.map(c => c.id) });
    const hand = ben.state.hand;
    await ben.close();
    await waitFor(() => !host.room.members[0].connected);

    const reconnect = await host.createManualOffer("Ben");
    expect(reconnect.returning).toBe(true);
    await expect(acceptManualOffer(reconnect, loopback)).rejects.toThrow("browser that accepted");
    const wrong = await acceptManualOffer(reconnect, loopback, undefined, "1".repeat(64));
    guests.push(wrong);
    await expect(host.applyManualReply("Ben", wrong.reply)).rejects.toThrow("wrong reconnect key");
    await wrong.close();
    const returning = await acceptManualOffer(reconnect, loopback, undefined, guest.reconnectSecret);
    guests.push(returning);
    // Regenerating an offer invalidates an already gathered reply.
    const fresh = await host.createManualOffer("Ben");
    await expect(host.applyManualReply("Ben", returning.reply)).rejects.toThrow("different invitation");
    const resumed = await acceptManualOffer(fresh, loopback, undefined, guest.reconnectSecret);
    guests.push(resumed);
    await host.applyManualReply("Ben", resumed.reply);
    expect((await resumed.connected).state.hand).toEqual(hand);
    expect(host.room.members[0].joins).toBe(2);
    const revoked = await host.createManualOffer("Ben");
    host.resetManualSeat("Ben");
    expect(host.room.members[0].connected).toBe(false);
    const replacement = await host.createManualOffer("Ben");
    expect(replacement.returning).toBe(false);
    expect(replacement.seatId).not.toBe(revoked.seatId);
    const next = await acceptManualOffer(replacement, loopback);
    guests.push(next);
    await host.applyManualReply("Ben", next.reply);
    expect((await next.connected).state.hand).toEqual(hand);
  } finally {
    await Promise.all(guests.map(g => g.close()));
    await host.close();
  }
}, 45_000);
