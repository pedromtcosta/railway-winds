import { expect, test } from "bun:test";
import { z } from "zod";
import { createGuestClient, gameProtocol, GameTable, hostTable } from "@railway-winds/multiplayer";
import { localRelay, loopback, waitFor } from "./loopback";

const wire = gameProtocol("sealed-numbers/1");
const number = z.int().min(1).max(9);
const messages = {
  readAction: z.object({ choose: number }).parse,
  readSetup: z.object({ minimum: z.int(), maximum: z.int() }).parse,
  readView: z.object({ own: number.nullable(), revealed: z.record(z.string(), number).nullable() }).parse,
  readReceipt: z.object({ chosen: number }).parse,
};
const client = createGuestClient(wire, messages);

function sealedNumbers(players: string[]) {
  const choices = new Map<string, number>();
  return new GameTable(players, messages.readAction, {
    publicSetup: () => ({ minimum: 1, maximum: 9 }),
    viewFor: player => ({
      own: choices.get(player) ?? null,
      revealed: choices.size === players.length ? Object.fromEntries(choices) : null,
    }),
    apply(player, { choose }) {
      if (choices.has(player)) throw new Error("Already chosen.");
      choices.set(player, choose);
      return { chosen: choose };
    },
  });
}

test("a local table validates moves and keeps its snapshots and retry receipts independent", () => {
  const table = sealedNumbers(["A", "B"]);
  const command = { id: "pick", revision: 0, action: { choose: 2 } };
  table.submit("A", command).chosen = 9;
  command.action.choose = 7;
  expect(() => table.submit("A", command)).toThrow("different action");
  command.action.choose = 2;
  expect(table.submit("A", command)).toEqual({ chosen: 2, revision: 1 });

  expect(() => table.submit("A", { ...command, id: "again", revision: 1 })).toThrow("Already chosen");
  expect(() => table.submit("B", { ...command, revision: 1, action: { choose: 10 } })).toThrow();
  expect(table.revision).toBe(1);
  table.state("A").own = null;
  expect(table.state("A").own).toBe(2);
  expect(table.state("B").own).toBeNull();
});

test("manual seats choose privately, resume with the same receipt, and reveal together", async () => {
  const table = sealedNumbers(["Host", "Guest"]);
  const host = await hostTable(wire, table, { hostId: "Host", peerOptions: loopback });
  const guests: Awaited<ReturnType<typeof client.acceptManualOffer>>[] = [];
  try {
    const offer = await host.createManualOffer("Guest");
    expect(offer.type).toBe(wire.offerType);
    const other = createGuestClient(gameProtocol("sealed-numbers/2"), messages);
    await expect(other.acceptManualOffer(offer, loopback)).rejects.toThrow("Invalid manual invitation");

    const first = await client.acceptManualOffer(offer, loopback);
    guests.push(first);
    expect(first.reply.type).toBe(wire.replyType);
    await host.applyManualReply("Guest", first.reply);
    const guest = await first.connected;
    expect(guest.board).toEqual({ minimum: 1, maximum: 9 });
    const receipt = await guest.play({ choose: 8 }, "my-choice");
    expect(receipt).toEqual({ revision: 1, chosen: 8 });
    expect(host.state).toEqual({ playerId: "Host", revision: 1, own: null, revealed: null });
    expect(guest.state).toEqual({ playerId: "Guest", revision: 1, own: 8, revealed: null });
    expect(() => table.submit("Host", { revision: 0, id: "my-choice", action: { choose: 4 } })).toThrow("Stale");
    await guest.close();
    await waitFor(() => !host.room.members[1].connected);

    const resume = await client.acceptManualOffer(await host.createManualOffer("Guest"), loopback, undefined, first.reconnectSecret);
    guests.push(resume);
    await host.applyManualReply("Guest", resume.reply);
    const back = await resume.connected;
    expect(back.state.own).toBe(8);
    await expect(back.play({ choose: 5 }, "my-choice")).rejects.toThrow("different action");
    expect(await back.play({ choose: 8 }, "my-choice")).toEqual(receipt);
    expect(host.play({ choose: 4 }, "my-choice").revision).toBe(2);
    await waitFor(() => back.state.revision === 2);
    expect(host.state.revealed).toEqual({ Host: 4, Guest: 8 });
    expect(back.state.revealed).toEqual(host.state.revealed);
  } finally {
    await Promise.all(guests.map(guest => guest.close()));
    await host.close();
  }
});

test("relay signaling and profile changes use the same game-specific session", async () => {
  const relay = localRelay();
  const host = await hostTable(wire, sealedNumbers(["A", "B"]), { hostId: "A", relayUrl: relay.url, peerOptions: loopback });
  try {
    const guest = await client.joinGame(host.invites.get("B")!, loopback);
    try {
      expect(relay.events.length).toBe(2);
      for (const event of relay.events) expect(event.tags).toContainEqual(["t", wire.channel]);
      await guest.setDisplayName("Blue");
      expect(host.room.members[1].displayName).toBe("Blue");
      expect(host.state.revision).toBe(0);
      expect(await guest.play({ choose: 3 })).toEqual({ revision: 1, chosen: 3 });
      expect(host.state.revealed).toBeNull();
    } finally { await guest.close(); }
  } finally {
    await host.close();
    await relay.close();
  }
});
