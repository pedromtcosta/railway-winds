import { expect, test } from "bun:test";
import { createEuropeTrainCards } from "@railway-winds/game-engine";
import { createReconnect, type GameAction, type Receipt, type SeatInvite } from "@railway-winds/connection";
import { localRelay } from "../../connection/test/loopback";
import { tableApi } from "../server/sessions";
import { blank, desk, hand, routes } from "../src/desk";
import { discardContents, market } from "../src/card-display";
import { esc, suggest, suitOf, suits } from "../src/cards";
import { highlightedTickets } from "../src/ticket-hand";
import { revealCards, tunnelDecision, turnCue } from "../src/turn-events";
import { objectiveOverlay } from "../src/objective-overlay";
import { scoreSheet } from "../src/score-sheet";
import { europeTracks } from "../src/tracks";
import { pickStationTrack, stationOptions } from "../src/station-loans";
import { arrivals } from "../src/room-notices";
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
  expect((await tab.request("practice-cards", { enabled: true, revision: 0 })).status).toBe(403);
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

test("solo recycles a paid train card on the next blind draw and signals once per full turn", async () => {
  const tab = browser();
  await tab.open({ mode: "solo" });
  const opening = turnCue(tab.view);
  await tab.play({ type: "keepObjectives", ids: tab.view.state.hand.objectives.slice(0, 2).map(c => c.id) });
  const firstTurn = turnCue(tab.view);
  expect(firstTurn).toBeDefined();
  expect(firstTurn).not.toBe(opening);
  await tab.play({ type: "drawTrainCard" });
  expect(turnCue(tab.view)).toBe(firstTurn);
  await tab.play({ type: "drawTrainCard" });
  expect(turnCue(tab.view)).not.toBe(firstTurn);
  // Pay a station card, then draw the entire live supply before drawing that physical card again.
  const paid = tab.view.state.hand.trainCards[0].id;
  await tab.play({ type: "buildStation", cityName: "Paris", cardIds: [paid] });
  const hash = tab.view.state.trainDeck.lastShuffleHash;
  const left = tab.view.state.trainDeck.drawCount;
  for (let i = 0; i < left; i++) await tab.play({ type: "drawTrainCard" });
  expect(tab.view.state.trainDeck).toMatchObject({ drawCount: 0, discardCount: 1, lastShuffleHash: hash });
  expect(market(tab.view.state, true, false)).toContain("Refill from discards");
  await tab.play({ type: "drawTrainCard" });
  expect(tab.view.state.hand.trainCards.at(-1)?.id).toBe(paid);
  expect(tab.view.state.trainDeck.lastShuffleHash).not.toBe(hash);
  expect(tab.view.state.discardedTrainCards).toHaveLength(0);
  await tab.close();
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

test("each player's hand shows only opening objectives until they keep their tickets", async () => {
  const tab = browser(), d = blank();
  await tab.open({ mode: "playground", scene: "opening" });
  const renderHand = () => hand(tab.view, d);
  const expectOpeningHand = () => {
    const html = renderHand();
    expect(html.match(/data-ticket=/g)).toHaveLength(4);
    expect(html).toContain('<h2 id="offer-title">Opening objectives</h2>');
    expect(html).not.toContain("Your cards");
    expect(html).not.toContain("data-suit=");
    expect(html).not.toContain('data-do="view-tickets"');
  };
  expectOpeningHand();
  expect(desk(tab.view, d)).not.toContain('data-do="keep"');
  expect(desk(tab.view, d)).not.toContain('data-do="exchange"');
  expect(desk(tab.view, d)).not.toContain("data-ticket=");
  expect(renderHand()).toContain('data-do="keep" disabled');
  // Jules can inspect the deal while waiting. Only Ada can submit an exchange.
  await tab.select("Jules");
  expectOpeningHand();
  d.tickets = new Set(tab.view.state.hand.objectives.map(c => c.id));
  expect(renderHand()).toContain('data-do="exchange" disabled');
  expect(renderHand()).toContain('data-do="keep" disabled');
  await tab.select("Ada");
  const exchange = tab.view.state.hand.objectives[0].id;
  d.tickets = new Set([exchange]);
  expect(renderHand()).toContain('data-do="exchange" >');
  await tab.play({ type: "replaceObjectives", ids: [exchange] });
  expectOpeningHand();
  expect(renderHand()).not.toContain('data-do="exchange"');
  expect(renderHand()).not.toContain(esc(exchange));
  const ids = tab.view.state.hand.objectives.slice(0, 2).map(c => c.id);
  await tab.play({ type: "keepObjectives", ids });
  // Ada sees her normal hand as soon as she keeps tickets, even while Jules is choosing.
  expect(renderHand()).toContain("<h2>Your cards</h2>");
  expect(renderHand()).toContain("data-suit=");
  expect(renderHand()).toContain("View your tickets (2)");
  expect(renderHand()).not.toContain("Opening objectives");
  expect(renderHand()).not.toContain("data-ticket=");
  d.ticketView.open = true;
  expect(renderHand().match(/data-preview=/g)).toHaveLength(2);
  expect(renderHand()).not.toContain("data-suit=");
  expect(renderHand()).toContain("Back to cards");
});

test("existing and newly drawn tickets use separate selections and distinct, stable map inks", async () => {
  const tab = browser(), d = blank();
  await tab.open({ mode: "playground", scene: "objectives" });
  const s = tab.view.state;
  // Pin both owned tickets and all three offers. Opening and closing the collection changes only the hand display.
  d.ticketView.selected = new Set(s.hand.objectives.map(c => c.id));
  d.tickets = new Set(s.hand.offeredObjectives.map(c => c.id));
  const marks = highlightedTickets(s, d);
  expect(marks).toHaveLength(5);
  expect(new Set(marks.map(m => m.ink)).size).toBe(5);
  for (const mode of [true, false]) {
    d.ticketView.open = mode;
    const content = hand(tab.view, d);
    expect(content).toContain(mode ? "Back to offer" : "Keep 3 selected");
    for (const { card, ink } of marks.filter(m => (mode ? d.ticketView.selected : d.tickets).has(m.card.id))) {
      expect(content).toContain(`--ticket-ink:${ink}`);
      expect(content).toContain(esc(card.id));
      expect(objectiveOverlay(marks)).toContain(`stroke="${ink}"`);
    }
  }
  const shared = objectiveOverlay([marks[0], { ...marks[1], card: marks[0].card }]);
  expect(shared).toContain('r="13.5"');
  await tab.play({ type: "keepObjectives", ids: [...d.tickets] });
  expect(hand(tab.view, d)).toContain("View your tickets (5)");
  d.ticketView.selected = new Set(tab.view.state.hand.objectives.map(c => c.id));
  expect(highlightedTickets(tab.view.state, d)).toEqual(marks);
  d.ticketView.selected.delete(marks[1].card.id);
  expect(highlightedTickets(tab.view.state, d)).toEqual(marks.filter(m => m !== marks[1]));
});

test("a seat can trace the entire Europe ticket deck without reusing an ink", async () => {
  const tab = browser(), d = blank();
  await tab.open({ mode: "solo" });
  // Keep every ticket the engine deals, including the last short offer.
  await tab.play({ type: "keepObjectives", ids: tab.view.state.hand.objectives.map(c => c.id) });
  while (tab.view.state.objectiveDeck.drawCount) {
    await tab.play({ type: "drawObjectives" });
    await tab.play({ type: "keepObjectives", ids: tab.view.state.hand.offeredObjectives.map(c => c.id) });
  }
  d.ticketView.selected = new Set(tab.view.state.hand.objectives.map(c => c.id));
  const marks = highlightedTickets(tab.view.state, d);
  expect(marks).toHaveLength(d.ticketView.selected.size);
  expect(new Set(marks.map(m => m.ink)).size).toBe(marks.length);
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
  expect(held.match(/class="train-face hand-card" data-suit=/g)).toHaveLength(9);
  expect(held).toContain('class="train-face hand-card ticket-wallet"');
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
    if (route.type === "underground") {
      // Both seats can inspect the same ordered draw. The base payment stays private to the claimant.
      const reveal = tab.view.state.tunnelReveal!;
      expect(reveal.revealed).toEqual(receipt.route!.revealed);
      expect(reveal.revealed).toHaveLength(3);
      expect(revealCards(reveal).match(/class="tunnel-card"/g)).toHaveLength(3);
      expect(revealCards(reveal).match(/\+1 extra card/g)?.length ?? 0).toBe(reveal.extraCost);
      await tab.select("Jules");
      expect(tab.view.state.tunnelReveal).toEqual(reveal);
      expect(reveal).not.toHaveProperty("baseCards");
      expect(tunnelDecision(tab.view, reveal)).not.toContain("data-tunnel-card");
      await tab.select("Ada");
    }
    if (scene === "tunnel") {
      expect(receipt.route?.status).toBe("payment-required");
      const pending = tab.view.state.pendingUnderground!;
      const extra = suggest(hand.filter(c => !cardIds.includes(c.id)), pending.extraCost, pending.color);
      const reveal = tab.view.state.tunnelReveal!;
      const controls = tunnelDecision(tab.view, reveal);
      expect(controls).toContain('data-do="decline"');
      for (const id of extra) expect(controls).toContain(`value="${id}"`);
      for (const id of cardIds) expect(controls).not.toContain(`value="${id}"`);
      receipt = await tab.play({ type: "resolveUnderground", extraCardIds: decision === "built" ? extra : null });
      expect(tab.view.state.tunnelReveal).toEqual({ ...reveal, status: decision });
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
  const d = blank();
  pickStationTrack(tab.view, d, "dieppe--paris");
  expect([...d.loans]).toEqual([["Paris", "dieppe--paris"]]);
  await tab.play({ type: "chooseStationRoutes", choices: [...d.loans].map(([cityName, routeId]) => ({ cityName, routeId })) });
  expect(tab.view.state.scores?.[0].stationChoices).toHaveLength(1);
  expect(tab.view.state.result).toBeDefined();
});

test("a shared station track needs an endpoint, and only eligible lanes can change the player's choices", async () => {
  const tab = browser(), d = blank();
  await tab.open({ mode: "playground", scene: "endgame", unlimitedCards: true });
  // Ada owns stations at both ends of Jules's first track. Jules builds a second lane beside Paris.
  await tab.play({ type: "buildStation", cityName: "Dieppe", cardIds: suggest(tab.view.state.hand.trainCards, 2, "grey") });
  await tab.select("Jules");
  await tab.play({ type: "buildRoute", routeId: "brussels--paris#2", cardIds: suggest(tab.view.state.hand.trainCards, 2, "red") });
  expect(stationOptions(tab.view)).toEqual([]);
  pickStationTrack(tab.view, d, "dieppe--paris");
  expect(d.loans.size).toBe(0);
  await tab.select("Ada");
  pickStationTrack(tab.view, d, "dieppe--paris");
  expect(d.loanTrack).toBe("dieppe--paris");
  expect(d.loans.size).toBe(0);
  expect(desk(tab.view, d)).toContain('data-do="loans" disabled');
  pickStationTrack(tab.view, d, "dieppe--paris", "Brussels");
  expect(d.loans.size).toBe(0);
  pickStationTrack(tab.view, d, "dieppe--paris", "Dieppe");
  expect(d.loanTrack).toBeUndefined();
  // The parallel lane with no owner is unavailable. The actual claimed lane is eligible at Paris.
  pickStationTrack(tab.view, d, "brussels--paris");
  expect([...d.loans]).toEqual([["Dieppe", "dieppe--paris"]]);
  pickStationTrack(tab.view, d, "brussels--paris#2");
  expect(d.loans.get("Paris")).toBe("brussels--paris#2");
  const choices = [...d.loans].map(([cityName, routeId]) => ({ cityName, routeId }));
  await tab.play({ type: "chooseStationRoutes", choices });
  expect(tab.view.state.scores?.find(p => p.playerId === "Ada")?.stationChoices).toEqual(choices);
  expect(stationOptions(tab.view)).toEqual([]);
});

test("a solo profile edit or reset keeps the same seat, objectives and revision", async () => {
  const tab = browser();
  await tab.open({ mode: "solo", displayName: "Renée" });
  const opening = tab.view.state;
  try {
    expect(desk(tab.view, blank())).toContain("Renée");
    // A name from a profile stays literal in the desk markup, including user-typed angle brackets.
    expect((await tab.request("profile", { displayName: "  <Ari>  " })).status).toBe(200);
    await tab.refresh();
    expect(desk(tab.view, blank())).toContain("&lt;Ari&gt;");
    expect(tab.view.state).toEqual(opening);
    expect((await tab.request("profile", { displayName: "one\ntwo" })).status).toBe(400);
    expect((await tab.request("profile", { displayName: "" })).status).toBe(200);
    await tab.refresh();
    expect(tab.view.room!.members[0]).toMatchObject({ id: "You", displayName: "" });
    expect(tab.view.state).toEqual(opening);
  } finally { await tab.close(); }
});

test("hosting reserves a private invitation for every guest in seating order", async () => {
  const relay = localRelay(), tab = browser();
  try {
    // Each supported table size produces one fewer invite than seats. The host always plays first.
    for (const size of [2, 3, 4, 5]) {
      await tab.open({ mode: "host", playerCount: size, relayUrl: relay.url });
      const ids = Array.from({ length: size }, (_, i) => `#${i + 1}`);
      const invites = tab.view.invites!;
      expect(tab.view.state.players.map(p => p.id)).toEqual(ids);
      expect(tab.view.state.openingPlayerId).toBe(ids[0]);
      expect(invites.map(([id]) => id)).toEqual(ids.slice(1));
      expect(new Set(invites.map(([, invite]) => invite.seatSecret)).size).toBe(size - 1);
      await tab.close();
    }
    // Previously installed clients can still open their explicitly named seats.
    await tab.open({ mode: "host", players: ["Ada", "Jules"], relayUrl: relay.url });
    expect(tab.view.invites!.map(([id]) => id)).toEqual(["Jules"]);
    await tab.close();
  } finally { relay.close(); }
});

test("an invalid player count or custom relay is rejected before connecting", async () => {
  const tab = browser();
  for (const playerCount of [undefined, null, 1, 6, 2.5, "3"]) {
    await expect(tab.open({ mode: "host", playerCount, relayUrl: "invalid" })).rejects.toThrow("two to five players");
  }
  for (const relayUrl of ["", "relay.example", "https://relay.example"]) {
    await expect(tab.open({ mode: "host", playerCount: 3, relayUrl })).rejects.toThrow("WebSocket relay URL");
  }
});

test("host and guest browsers join the same table, see private hands, and share remote moves", async () => {
  // Only signaling uses the local relay. The guest's actions travel over the real peer data channel.
  const relay = localRelay(), api = tableApi(), host = browser(api), guest = browser(api);
  try {
    await host.open({ mode: "host", playerCount: 2, relayUrl: relay.url, displayName: "Morgan" });
    const waiting = host.view;
    expect(desk(waiting, blank())).toContain("Waiting to join");
    expect(host.view.state.playerId).toBe("#1");
    expect(host.view.state.openingPlayerId).toBe("#1");
    expect(host.view.invites!.map(([player]) => player)).toEqual(["#2"]);
    const invite: SeatInvite = host.view.invites![0][1];
    expect(invite.relayUrl).toBe(relay.url);
    const reconnect = createReconnect(invite);
    await guest.open({ mode: "guest", invite, displayName: "Éli & Co", reconnectSecret: reconnect.reconnectSecret });
    await host.refresh();
    const joined = host.view;
    expect(joined.invites).toEqual([]);
    expect(arrivals(joined, waiting).map(m => m.displayName)).toEqual(["Éli & Co"]);
    expect(arrivals(joined, joined)).toEqual([]);
    expect(arrivals(guest.view)).toEqual([]);
    expect(desk(joined, blank())).toContain("Éli &amp; Co");
    // Even if a guest supplies another ID, its edit is bound to its own session. A rename is not a join.
    expect((await guest.request("profile", { playerId: "#1", displayName: "Morgan" })).status).toBe(200);
    await host.refresh();
    expect(host.view.room!.members.map(m => m.displayName)).toEqual(["Morgan", "Morgan"]);
    expect(desk(host.view, blank())).toContain("Morgan (#2)");
    expect(arrivals(host.view, joined)).toEqual([]);
    expect((await guest.request("profile", { displayName: "x".repeat(33) })).status).toBe(400);
    expect((await guest.request("profile", { displayName: "" })).status).toBe(200);
    expect((await guest.request("seat", { playerId: "#1" })).status).toBe(403);
    expect((await host.request("seat", { playerId: "#2" })).status).toBe(403);
    expect(guest.view.invites).toBeUndefined();
    expect(guest.view.state.playerId).toBe("#2");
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
    expect(guest.view.state.currentPlayerId).toBe("#2");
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
    const hand = guest.view.state.hand;
    await guest.close();
    await guest.open({ mode: "guest", reconnect });
    expect(guest.view.state.hand).toEqual(hand);
    expect((await guest.request("reinvite", { playerId: "#2" })).status).toBe(403);
    await host.refresh();
    expect((await host.request("reinvite", { playerId: "#2", roomRevision: host.view.room!.revision })).status).toBe(200);
    await host.refresh();
    expect(host.view.room!.members[1].connected).toBe(false);
    const replacement = host.view.invites![0][1];
    expect(replacement.seatSecret).not.toBe(invite.seatSecret);
    await guest.close();
    await guest.open({ mode: "guest", invite: replacement });
    expect(guest.view.state.hand).toEqual(hand);
  } finally {
    await guest.close().catch(() => { });
    await host.close().catch(() => { });
    relay.close();
  }
}, 45000);

test("unlimited playground cards pay exact costs, recycle physical discards, and switch off mid-game", async () => {
  const tab = browser();
  await tab.open({ mode: "playground", scene: "station" });
  const initial = tab.view.state;
  const toggle = async (enabled: boolean) => {
    expect((await tab.request("practice-cards", { enabled, revision: tab.view.state.revision })).status).toBe(200);
    await tab.refresh();
  };
  await toggle(true);
  expect(tab.view.unlimitedCards).toBe(true);
  expect(tab.view.state.trainDeck).toEqual(initial.trainDeck);
  expect(new Set(tab.view.state.hand.trainCards.map(suitOf)).size).toBe(9);
  expect((await tab.request("practice-cards", { enabled: false, revision: initial.revision })).status).toBe(409);
  const pink = tab.view.state.hand.trainCards.filter(c => suitOf(c) === "pink").map(c => c.id);
  const d = blank();
  d.task = "station";
  d.target = "Paris";
  d.payment = new Set(pink.slice(0, 2));
  expect(desk(tab.view, d)).toContain('data-do="build-station" disabled');
  expect(hand(tab.view, d)).toContain('aria-label="Remove one pink"');
  expect(hand(tab.view, d)).toContain('aria-label="Add one pink"');
  await expect(tab.play({ type: "buildStation", cityName: "Paris", cardIds: [...d.payment] })).rejects.toThrow();
  d.task = "route";
  d.target = "dieppe--paris";
  expect(desk(tab.view, d)).toContain('data-do="claim" disabled');
  await expect(tab.play({ type: "buildRoute", routeId: d.target, cardIds: [...d.payment] })).rejects.toThrow();
  // The same reusable selection can fund another construction after play returns to Ada.
  await tab.play({ type: "buildStation", cityName: "Paris", cardIds: [pink[0]] });
  await tab.select("Jules");
  await tab.play({ type: "purchaseTrainCard", cardId: tab.view.state.visibleTrainCards.find(c => c.type === "locomotive")!.id });
  await tab.select("Ada");
  await tab.play({ type: "buildRoute", routeId: "dieppe--paris", cardIds: [pink[0]] });
  const paid = tab.view.state.discardedTrainCards;
  expect(paid.map(suitOf)).toEqual(["pink", "pink"]);
  expect(new Set(paid.map(c => c.id)).size).toBe(2);
  await toggle(false);
  expect(tab.view.state.hand.trainCards).toEqual(initial.hand.trainCards);
  expect(tab.view.state.claimedRoutes).toHaveLength(1);
  expect(tab.view.state.stations).toHaveLength(1);
  await tab.close();
});

test("unlimited tunnel payments still reserve the base and require the exact surcharge", async () => {
  const tab = browser();
  await tab.open({ mode: "playground", scene: "tunnel", unlimitedCards: true });
  const green = tab.view.state.hand.trainCards.filter(c => suitOf(c) === "green").map(c => c.id);
  const base = green.slice(0, 2);
  await tab.play({ type: "buildRoute", routeId: "venice--zurich", cardIds: base });
  expect(tab.view.state.pendingUnderground?.extraCost).toBe(1);
  // The supply must survive until the claimant resolves the original reveal.
  expect((await tab.request("practice-cards", { enabled: false, revision: tab.view.state.revision })).status).toBe(400);
  await expect(tab.play({ type: "resolveUnderground", extraCardIds: green.slice(2, 4) })).rejects.toThrow();
  await expect(tab.play({ type: "resolveUnderground", extraCardIds: [base[0]] })).rejects.toThrow();
  await tab.play({ type: "resolveUnderground", extraCardIds: [green[2]] });
  expect(tab.view.state.claimedRoutes).toHaveLength(1);
  await tab.close();
});

test("ticket highlights follow the owner's connected lanes and respect confirmed station loans", async () => {
  const tab = browser(), d = blank();
  await tab.open({ mode: "playground", scene: "station" });
  const s = tab.view.state, playerId = s.playerId;
  const ticket = { ...s.hand.objectives[0], endpoints: [{ name: "Paris" }, { name: "Amsterdam" }] as const };
  const selected = { ...s, hand: { ...s.hand, objectives: [ticket] }, claimedRoutes: [
    { playerId: "Jules", routeId: "brussels--paris" }, { playerId, routeId: "brussels--paris#2" },
    { playerId, routeId: "amsterdam--brussels" }, { playerId, routeId: "dieppe--paris" },
  ] };
  d.ticketView.selected.add(ticket.id);
  const highlights = highlightedTickets(selected, d);
  expect(highlights[0].path).toEqual(["brussels--paris#2", "amsterdam--brussels"]);
  const svg = objectiveOverlay(highlights);
  for (const id of highlights[0].path) {
    expect(svg).toContain(`data-ticket-track="${id}" d="${europeTracks.find(t => t.route.id === id)!.path}"`);
  }
  expect(svg).not.toContain("<line");
  // Removing the owner's parallel makes the ticket incomplete until a station borrows the other lane.
  const broken = { ...selected, claimedRoutes: selected.claimedRoutes.filter(c => c.routeId !== "brussels--paris#2") };
  expect(objectiveOverlay(highlightedTickets(broken, d))).toContain("<line");
  const scored = { playerId, stationChoices: [{ cityName: "Paris", routeId: "brussels--paris" }], objectives: [],
    objectivePoints: 0, routePoints: 0, longestRouteLength: 0, longestRoutePoints: 0, unusedStations: 0, unusedStationPoints: 0, total: 0 };
  expect(highlightedTickets({ ...broken, scores: [scored] }, d)[0].path).toEqual(["brussels--paris", "amsterdam--brussels"]);
  await tab.close();
});

test("the score overlay ranks points ties by completed tickets and shares a rank for a draw", async () => {
  const tab = browser();
  await tab.open({ mode: "playground", scene: "blocked" });
  for (const id of ["Ada", "Jules"]) {
    await tab.select(id);
    await tab.play({ type: "passTurn" });
  }
  const s = tab.view.state;
  expect(desk(tab.view, blank())).toContain("View final standings");
  expect(desk(tab.view, blank())).not.toContain('class="score"');
  // Give three seats equal points. Two completed a ticket and share first place.
  const original = s.scores![0];
  const first = { ...original, playerId: "Jules", objectives: original.objectives.map(t => ({ ...t, completed: true })) };
  const html = scoreSheet([original, first, { ...first, playerId: "Cy" }], { status: "draw", playerIds: ["Jules", "Cy"] });
  expect(html).toContain("Draw between Jules &amp; Cy");
  expect(html.match(/class="score-rank">#1</g)).toHaveLength(2);
  expect(html).toContain('class="score-rank">#3</span><strong>Ada');
  await tab.close();
});

test("a manual guest can cancel, restore the waiting reply, and enter the table after the host pastes it", async () => {
  const api = tableApi(), host = browser(api), visitor = browser(api);
  await host.open({ mode: "host", playerCount: 2 });
  let token = "";
  const asGuest = (path: string, body?: unknown) => api(new Request("http://127.0.0.1/api/" + path, {
    method: body === undefined ? "GET" : "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));
  try {
    expect(host.view.manual).toBe(true);
    const playerId = "#2";
    const offer = await (await host.request("manual-offer", { playerId })).json();
    expect((await (await host.request("manual-offer", { playerId })).json()).attempt).toBe(offer.attempt);
    expect((await visitor.request("manual-offer", { playerId })).status).toBe(404);
    const accept = () => asGuest("manual-accept", { invite: offer, reconnectSecret: "3".repeat(64) }).then(r => r.json());
    const first = await accept();
    token = first.key;
    expect(await (await asGuest("manual-status")).json()).toEqual({ reply: first.reply });
    expect((await asGuest("state")).status).toBe(404);
    await asGuest("close", {});
    expect((await asGuest("manual-status")).status).toBe(404);
    const second = await accept();
    token = second.key;
    await host.refresh();
    expect(host.view.room?.members[1].joins).toBe(0);
    expect((await host.request("manual-reply", { playerId, reply: second.reply })).status).toBe(200);
    let result = await (await asGuest("manual-status")).json();
    for (let i = 0; !result.view && i < 100; i++) {
      await Bun.sleep(20);
      result = await (await asGuest("manual-status")).json();
    }
    expect(result.view.state.playerId).toBe(playerId);
    expect(result.view.invites).toBeUndefined();
    expect((await asGuest("manual-reply", { playerId, reply: second.reply })).status).toBe(403);
  } finally {
    if (token) await asGuest("close", {});
    await host.close();
  }
}, 20_000);
