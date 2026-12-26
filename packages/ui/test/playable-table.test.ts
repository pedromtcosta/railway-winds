import { expect, test } from "bun:test";
import type { GameAction, Receipt, SeatInvite } from "@railway-winds/connection";
import { localRelay } from "../../connection/test/loopback";
import { tableApi } from "../server/sessions";
import { routes } from "../src/desk";
import { suggest } from "../src/cards";
import type { TableView } from "../src/session-types";

/** Drive the same JSON API as the browser, preserving a distinct seat token and revision for each tab. */
function browser(api = tableApi()) {
  let key = "";
  let view: TableView;
  async function request(path: string, body?: unknown) {
    return api(new Request("http://127.0.0.1:3000/api/" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }));
  }
  async function data<T>(path: string, body?: unknown): Promise<T> {
    const res = await request(path, body);
    const result = await res.json();
    if (!res.ok) throw new Error(result.error);
    return result;
  }
  return {
    get view() { return view; },
    async open(input: Record<string, unknown>) {
      const result = await data<{ key: string; view: TableView; }>("open", input);
      key = result.key;
      view = result.view;
    },
    async play(action: GameAction) {
      const result = await data<{ receipt: Receipt; view: TableView; }>("play", {
        revision: view.state.revision, id: crypto.randomUUID(), action,
      });
      view = result.view;
      return result.receipt;
    },
    async refresh() { view = await data<TableView>("state"); },
    close: () => data("close", {}),
    request,
  };
}

test("a private browser session enforces opening choices, revision and market rules", async () => {
  // A second tab with no session capability cannot read this player's hand or spend their cards.
  const api = tableApi(), tab = browser(api), outsider = browser(api);
  await tab.open({ mode: "solo" });
  expect((await outsider.request("state")).status).toBe(404);
  expect((await api(new Request("http://127.0.0.1:3000/api/open", {
    method: "POST", headers: { origin: "https://example.com", "content-type": "application/json" }, body: '{"mode":"solo"}',
  }))).status).toBe(403);
  const ids = () => tab.view.state.hand.objectives.slice(0, 2).map(c => c.id);
  await tab.play({ type: "replaceObjectives", ids: ids() });
  await tab.play({ type: "keepObjectives", ids: ids() });
  expect(tab.view.state.phase).toBe("turns");
  expect((await tab.request("play", { id: "old", revision: 0, action: { type: "drawTrainCard" } })).status).toBe(409);
  // Simultaneous retries of the same browser command must consume only one pick.
  const command = { id: "same-draw", revision: tab.view.state.revision, action: { type: "drawTrainCard" } };
  const retries = await Promise.all([tab.request("play", command), tab.request("play", command)]);
  expect(retries.map(r => r.status)).toEqual([200, 200]);
  await tab.refresh();
  expect(tab.view.state.trainCardPicksRemaining).toBe(1);
  expect(tab.view.state.hand.trainCards.length).toBe(5);
  await tab.close();
  expect((await tab.request("state")).status).toBe(404);
});

test("playground rehearses market resets, discard recycling and forced-pass scoring with legal moves", async () => {
  const tab = browser();
  await tab.open({ mode: "playground", scene: "market" });
  const first = tab.view.state;
  await tab.play({ type: "purchaseTrainCard", cardId: first.visibleTrainCards.find(c => c.type === "colored")!.id });
  expect(tab.view.state.trainDeck.lastShuffleHash).not.toBe(first.trainDeck.lastShuffleHash);
  await tab.close();
  await tab.open({ mode: "playground", scene: "recycle" });
  expect(tab.view.state.trainDeck.drawCount).toBe(1);
  const digest = tab.view.state.trainDeck.lastShuffleHash;
  await tab.play({ type: "drawTrainCard" });
  await tab.play({ type: "drawTrainCard" });
  expect(tab.view.state.trainDeck.lastShuffleHash).not.toBe(digest);
  await tab.close();
  await tab.open({ mode: "playground", scene: "blocked" });
  for (const id of ["Ada", "Jules"]) {
    expect(tab.view.state.playerId).toBe(id);
    expect(tab.view.state.canPass).toBe(true);
    await tab.play({ type: "passTurn" });
  }
  expect(tab.view.state.phase).toBe("finished");
});

test("practice tracks exercise ferries, parallel ownership and all three tunnel outcomes", async () => {
  // Use the UI's suggested physical cards. Each tunnel runs against the same scripted reveal.
  for (const [scene, id, decision] of [
    ["ferry", "dieppe--london", "built"], ["parallel", "dieppe--london#2", "built"],
    ["tunnel", "venice--zurich", "built"], ["tunnel", "venice--zurich", "declined"],
    ["failedTunnel", "venice--zurich", "unaffordable"],
  ] as const) {
    const tab = browser();
    await tab.open({ mode: "playground", scene });
    const route = routes.find(r => r.id === id)!;
    const hand = tab.view.state.hand.trainCards;
    const cardIds = suggest(hand, route.length, route.color, route.type === "ferry" ? route.requiredLocomotives : 0);
    let receipt = await tab.play({ type: "buildRoute", routeId: id, cardIds });
    if (scene === "tunnel") {
      expect(receipt.route?.status).toBe("payment-required");
      const pending = tab.view.state.pendingUnderground!;
      const extra = suggest(hand.filter(c => !cardIds.includes(c.id)), pending.extraCost, pending.color);
      receipt = await tab.play({ type: "resolveUnderground", extraCardIds: decision === "built" ? extra : null });
    }
    expect(receipt.route?.status).toBe(decision);
    expect(tab.view.state.claimedRoutes.some(c => c.routeId === id)).toBe(decision === "built");
    await tab.close();
  }
});

test("the endgame playground reaches an actual score sheet with an optional station loan", async () => {
  const tab = browser();
  await tab.open({ mode: "playground", scene: "endgame" });
  expect(tab.view.state.finalTurnsRemaining).toBe(2);
  for (let pick = 0; pick < 4; pick++) await tab.play({ type: "drawTrainCard" });
  expect(tab.view.state.phase).toBe("scoring");
  await tab.play({ type: "chooseStationRoutes", choices: tab.view.state.stationOptions.slice(0, 1) });
  expect(tab.view.state.scores?.[0].stationChoices).toHaveLength(1);
  expect(tab.view.state.result).toBeDefined();
});

test("host and guest browsers join the same table, see private hands, and share remote moves", async () => {
  // Only signaling uses the local relay. The guest's actions travel over the real peer data channel.
  const relay = localRelay(), api = tableApi(), host = browser(api), guest = browser(api);
  try {
    await host.open({ mode: "host", players: ["Ada", "Jules"], relayUrl: relay.url });
    const invite: SeatInvite = host.view.invites![0][1];
    await guest.open({ mode: "guest", invite });
    expect(guest.view.invites).toBeUndefined();
    expect(guest.view.state.playerId).toBe("Jules");
    expect(guest.view.state.hand.trainCards.some(c => host.view.state.hand.trainCards.some(h => h.id === c.id))).toBe(false);
    await host.play({ type: "keepObjectives", ids: host.view.state.hand.objectives.slice(0, 2).map(c => c.id) });
    async function received(tab: ReturnType<typeof browser>, revision: number) {
      const until = Date.now() + 4000;
      do {
        await tab.refresh();
        if (tab.view.state.revision === revision) return;
        await Bun.sleep(10);
      } while (Date.now() < until);
      expect(tab.view.state.revision).toBe(revision);
    }
    await received(guest, 1);
    await guest.play({ type: "keepObjectives", ids: guest.view.state.hand.objectives.slice(0, 2).map(c => c.id) });
    await received(host, 2);
    await host.play({ type: "drawTrainCard" });
    await host.play({ type: "drawTrainCard" });
    await received(guest, 4);
    expect(guest.view.state.currentPlayerId).toBe("Jules");
    await guest.play({ type: "drawObjectives" });
    await guest.play({ type: "keepObjectives", ids: [guest.view.state.hand.offeredObjectives[0].id] });
    await received(host, 6);
    expect(host.view.state.players[1].objectives).toBe(3);
  } finally {
    await guest.close().catch(() => { });
    await host.close().catch(() => { });
    relay.close();
  }
}, 45000);
