import { expect, test } from "bun:test";
import { createEuropeTrainCards } from "@railway-winds/game-engine";
import type { GameAction, Receipt, SeatInvite } from "@railway-winds/connection";
import { localRelay } from "../../connection/test/loopback";
import { tableApi } from "../server/sessions";
import { blank, desk, hand, highlightedTickets, routes } from "../src/desk";
import { discardContents, market } from "../src/card-display";
import { esc, suggest, suitOf, suits } from "../src/cards";
import { objectiveOverlay } from "../src/objective-overlay";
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
        revision: view.state.revision, playerId: view.state.playerId, id: crypto.randomUUID(), action,
      });
      view = result.view;
      return result.receipt;
    },
    async refresh() { view = await data<TableView>("state"); },
    async select(playerId: string) { view = await data<TableView>("seat", { playerId }); },
    close: () => data("close", {}),
    request,
  };
}

test("a private browser session enforces opening choices, revision and market rules", async () => {
  // A second tab with no session capability cannot read this player's hand or spend their cards.
  const api = tableApi(), tab = browser(api), outsider = browser(api);
  await tab.open({ mode: "solo" });
  expect((await tab.request("seat", { playerId: "Ada" })).status).toBe(403);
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

test("free play deals both openings in order and keeps the viewer in their chosen seat between turns", async () => {
  const tab = browser();
  await tab.open({ mode: "playground", scene: "free" });
  const ada = tab.view.state;
  expect(ada.revision).toBe(0);
  expect(ada.hand.objectives).toHaveLength(4);
  expect(ada.hand.trainCards).toHaveLength(4);
  expect((await tab.request("seat", { playerId: "Unknown" })).status).toBe(400);

  // Viewing the second deal exposes only Jules's cards. The opening order still belongs to the game.
  await tab.select("Jules");
  const jules = tab.view.state;
  const keepTwo = () => tab.view.state.hand.objectives.slice(0, 2).map(t => t.id);
  expect(jules.revision).toBe(ada.revision);
  expect(jules.openingPlayerId).toBe("Ada");
  expect(jules.hand.objectives).toHaveLength(4);
  expect(jules.hand.objectives.some(t => ada.hand.objectives.some(a => a.id === t.id))).toBe(false);
  expect(jules.hand.trainCards.some(t => ada.hand.trainCards.some(a => a.id === t.id))).toBe(false);
  await expect(tab.play({ type: "keepObjectives", ids: keepTwo() })).rejects.toThrow("seating order");
  await tab.select("Ada");
  expect(tab.view.state.hand).toEqual(ada.hand);
  await tab.play({ type: "replaceObjectives", ids: keepTwo() });
  await tab.play({ type: "keepObjectives", ids: keepTwo() });
  expect(tab.view.state.playerId).toBe("Ada");
  expect(tab.view.state.openingPlayerId).toBe("Jules");

  // A stale tab cannot submit a move in the newly selected player's name, even at the same revision.
  await tab.select("Jules");
  const revision = tab.view.state.revision;
  const action = { type: "keepObjectives", ids: keepTwo() };
  expect((await tab.request("play", { id: "stale-seat", revision, playerId: "Ada", action })).status).toBe(409);
  await tab.play({ type: "replaceObjectives", ids: keepTwo() });
  await tab.play({ type: "keepObjectives", ids: keepTwo() });
  expect(tab.view.state.phase).toBe("turns");
  expect(tab.view.state.currentPlayerId).toBe("Ada");
  expect(tab.view.state.playerId).toBe("Jules");
  await expect(tab.play({ type: "drawTrainCard" })).rejects.toThrow("turn");
  await tab.select("Ada");
  await tab.play({ type: "drawTrainCard" });
  await tab.play({ type: "drawTrainCard" });
  await tab.refresh();
  expect(tab.view.state.playerId).toBe("Ada");
  expect(tab.view.state.currentPlayerId).toBe("Jules");
  expect(tab.view.state.hand.trainCards).toHaveLength(6);
  await tab.select("Jules");
  expect(tab.view.state.hand.trainCards).toEqual(jules.hand.trainCards);
  await tab.play({ type: "drawTrainCard" });
});

test("ticket selections match the map ink, and an owned preview is independent of the offer", async () => {
  const tab = browser();
  await tab.open({ mode: "playground", scene: "objectives" });
  const s = tab.view.state, d = blank();
  const [first, second] = s.hand.offeredObjectives;
  d.tickets = new Set([first.id, second.id]);
  const marks = highlightedTickets(s, d);
  expect(marks).toHaveLength(2);
  expect(marks[0].ink).not.toBe(marks[1].ink);
  for (const { card, ink } of marks) {
    expect(desk(tab.view, d)).toContain(`--ticket-ink:${ink}"><input type="checkbox" data-ticket="${esc(card.id)}"`);
    expect(objectiveOverlay(marks)).toContain(`stroke="${ink}"`);
  }
  // Deselecting the first offer keeps the other one's ink. A shared city gets two visible rings.
  d.tickets.delete(first.id);
  expect(highlightedTickets(s, d)).toEqual([marks[1]]);
  const shared = objectiveOverlay([marks[0], { ...marks[1], card: first }]);
  expect(shared).toContain('r="13.5"');
  // Switching the private map preview never changes which tickets will be kept.
  for (const owned of s.hand.objectives) {
    d.previewTicket = owned.id;
    expect(highlightedTickets(s, d).map(h => h.card.id)).toEqual([owned.id]);
  }
  d.previewTicket = undefined;
  expect(highlightedTickets(s, d)).toEqual([marks[1]]);
  expect(d.tickets).toEqual(new Set([second.id]));
});

test("each hand suit uses the same illustrated color as its market card, including striped locomotives", async () => {
  // Give the renderer one market sample of each suit and the full supply in hand.
  const tab = browser();
  await tab.open({ mode: "playground", scene: "market" });
  const cards = createEuropeTrainCards();
  const samples = [...new Map(cards.map(c => [suitOf(c), c])).values()];
  const state = { ...tab.view.state, hand: { ...tab.view.state.hand, trainCards: cards }, visibleTrainCards: samples };
  const held = hand({ ...tab.view, state }, blank());
  const row = market(state, true, true);
  for (const [suit, color] of Object.entries(suits)) {
    if (suit !== "locomotive") expect(suits.locomotive).toContain(color);
    const sample = samples.find(c => suitOf(c) === suit)!;
    expect(held).toContain(`class="train-face hand-card" data-suit="${suit}" style="--card:${color}"`);
    expect(row).toContain(`class="train-face market-face" data-buy="${sample.id}" style="--card:${color}"`);
  }
  expect(held.match(/class="train-face hand-card"/g)).toHaveLength(9);
});

test("the persistent build controls follow the selected track, payment, and acting seat", async () => {
  // A ferry needs its locomotive even when the total card count is already correct.
  const tab = browser(), d = blank();
  await tab.open({ mode: "playground", scene: "ferry" });
  const buttons = () => desk(tab.view, d);
  const enabled = (action: string) => buttons().includes(`data-do="${action}" >`);
  expect(enabled("claim")).toBe(false);
  expect(enabled("build-station")).toBe(false);
  const cards = tab.view.state.hand.trainCards;
  d.task = "route";
  d.target = "dieppe--london";
  d.payment = new Set(cards.filter(c => c.type === "colored").map(c => c.id));
  expect(enabled("claim")).toBe(false);
  d.payment = new Set(cards.filter(c => c.type === "locomotive").map(c => c.id));
  expect(enabled("claim")).toBe(true);
  expect(enabled("build-station")).toBe(false);
  expect(hand(tab.view, d)).toContain("Locomotive, 2 owned, 2 selected");
  expect(hand(tab.view, d).match(/data-suit="locomotive"/g)).toHaveLength(1);
  await tab.play({ type: "buildRoute", routeId: d.target, cardIds: [...d.payment] });
  expect(enabled("claim")).toBe(false);
  // The next seat may select a different track or an empty city, but never the occupied track.
  await tab.select("Jules");
  d.payment = new Set(tab.view.state.hand.trainCards.slice(0, 2).map(c => c.id));
  expect(enabled("claim")).toBe(false);
  d.task = "station";
  d.target = "Paris";
  d.payment = new Set(tab.view.state.hand.trainCards.slice(0, 1).map(c => c.id));
  expect(enabled("build-station")).toBe(true);
  expect(enabled("claim")).toBe(false);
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
  // The public inspection shows actual paid cards from the top down until the pile recycles.
  const contents = discardContents(tab.view.state);
  expect(contents).toContain(">Black<");
  expect(contents.indexOf(">Black<")).toBeLessThan(contents.indexOf(">Pink<"));
  expect(tab.view.state.discardedTrainCards).toHaveLength(2);
  const digest = tab.view.state.trainDeck.lastShuffleHash;
  await tab.play({ type: "drawTrainCard" });
  await tab.play({ type: "drawTrainCard" });
  expect(tab.view.state.trainDeck.lastShuffleHash).not.toBe(digest);
  expect(tab.view.state.discardedTrainCards).toHaveLength(0);
  expect(discardContents(tab.view.state)).toContain("empty");
  await tab.close();
  await tab.open({ mode: "playground", scene: "blocked" });
  for (const id of ["Ada", "Jules"]) {
    await tab.select(id);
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
  for (const playerId of ["Ada", "Jules"]) {
    await tab.select(playerId);
    await tab.play({ type: "drawTrainCard" });
    await tab.play({ type: "drawTrainCard" });
  }
  expect(tab.view.state.phase).toBe("scoring");
  expect(tab.view.state.stationOptions).toHaveLength(0);
  await tab.select("Ada");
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
    expect((await guest.request("seat", { playerId: "Ada" })).status).toBe(403);
    expect((await host.request("seat", { playerId: "Jules" })).status).toBe(403);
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
    // Both seats can inspect a public payment after the host builds a station.
    const card = host.view.state.hand.trainCards[0];
    await host.play({ type: "buildStation", cityName: "Paris", cardIds: [card.id] });
    await received(guest, 7);
    expect(guest.view.state.discardedTrainCards).toEqual([card]);
    expect(guest.view.state.discardedTrainCards).toEqual(host.view.state.discardedTrainCards);
  } finally {
    await guest.close().catch(() => { });
    await host.close().catch(() => { });
    relay.close();
  }
}, 45000);
