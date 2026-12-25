import { expect, test } from "bun:test";
import {
  createGame, GameMap, type Game, type Route, type TrainCard, type TrainCardColor,
} from "@railway-winds/game-engine";

const east = { name: "East" };
const west = { name: "West" };
const regular: Route = { id: "ridge", endpoints: [east, west], length: 2, type: "regular", color: "red" };
const grey: Route = { ...regular, type: "grey", color: "grey" };
const ferry: Route = { ...regular, type: "ferry", color: "grey", length: 3, requiredLocomotives: 2 };
const tunnel: Route = { ...regular, type: "underground" };

/** Face used to specify a colored card or locomotive in a test deal. */
type Face = TrainCardColor | "locomotive";
/** The four train card faces dealt to one player in the fixture. */
type FourCards = readonly [Face, Face, Face, Face];

/** Board, hands, and draw order for a route claim scenario. */
interface Fixture {
  /** Tracks available for this scenario. Defaults to the red ridge route. */
  routes?: Route[];
  /** Four opening train cards per named player. Ben is added if omitted. */
  hands?: Record<string, FourCards>;
  /** Cards following the deal, in the order used to fill the visible row and draw pile. */
  pile?: Face[];
  /** Number of cards to turn face up immediately after dealing. */
  visible?: number;
  /** Set true to exercise the game before players confirm their opening objectives. */
  opening?: boolean;
  /** Shuffle index selector. The default keeps the fixture's deck order. */
  randomIndex?: (upper: number) => number;
}

/** Deal predictable cards and normally finish the opening so the first player can attempt a claim. */
function setup({
  routes = [regular], hands = { ana: ["red", "red", "blue", "locomotive"] },
  pile = [], visible = 0, opening = false, randomIndex = upper => upper - 1,
}: Fixture = {}): Game {
  const players = { ...hands };
  players.ben ??= ["blue", "blue", "locomotive", "green"];
  /** Create a physical card with the requested ID so tests can identify the exact payment or reveal. */
  function card(id: string, face: Face): TrainCard {
    return face === "locomotive" ? { id, type: "locomotive" } : { id, type: "colored", color: face };
  }
  const deal = [0, 1, 2, 3].flatMap(i =>
    Object.entries(players).map(([player, hand]) => card(`${player}${i + 1}`, hand[i])),
  );
  const game = createGame(Object.keys(players), {
    map: new GameMap(routes, { visibleTrainCardCount: visible }),
    trainCards: deal.concat(pile.map((face, i) => card(`pile${i + 1}`, face))),
    randomIndex,
  });
  if (!opening) {
    for (const id of game.playerIds) game.keepObjectives(id, game.hand(id).objectives.map(c => c.id));
  }
  return game;
}

test("a regular route costs its length in matching cards, including wildcard locomotives", () => {
  // Ana can cover this two-space red track with one red card and one locomotive.
  const game = setup({ pile: ["yellow", "white"], visible: 1 });
  const result = game.buildRoute("ana", regular.id, ["ana1", "ana4"]);
  expect(result.status).toBe("built");
  expect(result.revealed).toEqual([]);
  expect(game.claimedRoutes).toEqual([{ playerId: "ana", route: regular }]);
  // Both paid cards reach the discard pile. The visible row and draw pile still hold their original cards.
  expect(game.hand("ana").trainCards.map(c => c.id)).toEqual(["ana2", "ana3"]);
  expect(game.trainDeck.discardCount).toBe(2);
  expect(game.trainDeck.drawCount).toBe(1);
  expect(game.visibleTrainCards.map(c => c.id)).toEqual(["pile1"]);
  expect(game.currentPlayerId).toBe("ben");
});

test("invalid base claims leave the route, turn, hand and deck available for a retry", () => {
  const game = setup({ routes: [tunnel], pile: ["green", "green", "green"] });
  const hand = game.hand("ana");
  const deck = game.trainDeck;
  // Try a missing track and invalid sets of cards before Ana is entitled to see the tunnel reveal.
  expect(() => game.buildRoute("ana", "unknown", ["ana1", "ana2"])).toThrow(/route/i);
  for (const payment of [
    [], ["ana1"], ["ana1", "ana2", "ana4"], ["ana1", "ana1"], ["ana1", "ben1"],
    ["ana1", "missing"], ["ana3", "ana4"], ["ana1", "ana3"],
  ]) {
    expect(() => game.buildRoute("ana", tunnel.id, payment)).toThrow();
    expect(game.claimedRoutes).toEqual([]);
    expect(game.pendingUnderground).toBeUndefined();
    expect(game.currentPlayerId).toBe("ana");
    expect(game.trainCardPicksRemaining).toBe(2);
    expect(game.hand("ana")).toEqual(hand);
    expect(game.trainDeck).toEqual(deck);
  }
  // The same turn can still be used for a valid claim.
  expect(game.buildRoute("ana", tunnel.id, ["ana1", "ana2"]).status).toBe("built");
});

test("a route claim requires a fresh turn and cannot interrupt an objective choice or train pick", () => {
  const game = setup({ routes: [grey], opening: true, pile: ["orange", "pink"] });
  /** Attempt the grey track with the named player's first two matching cards. */
  const build = (player: string) => game.buildRoute(player, grey.id, [`${player}1`, `${player}2`]);
  // During setup, Ana must finish choosing her opening objectives before she can build.
  expect(() => build("ana")).toThrow(/turn/);
  for (const id of game.playerIds) game.keepObjectives(id, game.hand(id).objectives.map(c => c.id));
  // The opening is over and Ana goes first. Ben still has to wait for his turn.
  expect(() => build("ben")).toThrow(/turn/);
  // Ana starts an objective draw. She must choose her tickets, which ends her turn.
  const offer = game.drawObjectives("ana");
  expect(() => build("ana")).toThrow(/objectives/);
  game.keepObjectives("ana", [offer[0].id]);
  // Ben spends his first pick on a train card. His second pick can only take another train card.
  game.drawTrainCard("ben");
  expect(() => build("ben")).toThrow(/second/);
  // All four build attempts failed before anyone paid for or acquired the track.
  expect(game.claimedRoutes).toEqual([]);
  expect(game.trainDeck.discardCount).toBe(0);
});

test("the owner and an opponent cannot claim the same physical route again", () => {
  const game = setup({ routes: [grey] });
  // Ana takes the track. Ben tries to buy it with a valid payment on his own turn.
  game.buildRoute("ana", grey.id, ["ana1", "ana2"]);
  const ben = game.hand("ben");
  expect(() => game.buildRoute("ben", grey.id, ["ben1", "ben2"])).toThrow(/already claimed/);
  expect(game.hand("ben")).toEqual(ben);
  // Give Ana another turn and try again as the owner. Even her second valid payment must be rejected.
  game.keepObjectives("ben", [game.drawObjectives("ben")[0].id]);
  const ana = game.hand("ana");
  expect(() => game.buildRoute("ana", grey.id, ["ana3", "ana4"])).toThrow(/already claimed/);
  expect(game.hand("ana")).toEqual(ana);
  expect(game.claimedRoutes).toEqual([{ playerId: "ana", route: grey }]);
  expect(game.currentPlayerId).toBe("ana");
});

test.each(["same", "reversed"])("only a different player can take a parallel track in %s endpoint order", order => {
  // The second track uses fresh city objects. Names identify the same city pair in either direction.
  const endpoints: Route["endpoints"] = order === "same" ? [{ ...east }, { ...west }] : [{ ...west }, { ...east }];
  const parallel: Route = { ...grey, id: "valley", endpoints, length: 1 };
  const adjacent: Route = { ...grey, id: "mill", endpoints: [west, { name: "Mill" }], length: 1 };
  const game = setup({ routes: [regular, parallel, adjacent] });
  game.buildRoute("ana", regular.id, ["ana1", "ana2"]);
  game.keepObjectives("ben", [game.drawObjectives("ben")[0].id]);
  expect(() => game.buildRoute("ana", parallel.id, ["ana3"])).toThrow(/parallel/);
  expect(game.claimedRoutes).toHaveLength(1);
  // Ana may build onward from West to Mill, and Ben may buy the parallel track Ana could not take.
  game.buildRoute("ana", adjacent.id, ["ana3"]);
  expect(game.buildRoute("ben", parallel.id, ["ben1"]).status).toBe("built");
  expect(game.claimedRoutes.map(c => [c.playerId, c.route.id])).toEqual([
    ["ana", "ridge"], ["ana", "mill"], ["ben", "valley"],
  ]);
});

test("when all parallel tracks are taken even a third player with valid payment is rejected", () => {
  const second = { ...grey, id: "second" };
  const game = setup({
    routes: [grey, second],
    hands: { ana: ["red", "red", "red", "red"], sam: ["green", "green", "green", "green"] },
  });
  // Ana and Sam fill both tracks. Ben can afford either one, so occupancy alone must block him.
  game.buildRoute("ana", grey.id, ["ana1", "ana2"]);
  game.buildRoute("sam", second.id, ["sam1", "sam2"]);
  const before = game.hand("ben");
  for (const route of [grey, second]) {
    expect(() => game.buildRoute("ben", route.id, ["ben1", "ben2"])).toThrow(/already claimed/);
  }
  expect(game.claimedRoutes).toHaveLength(2);
  expect(game.hand("ben")).toEqual(before);
  expect(game.currentPlayerId).toBe("ben");
});

test("a third parallel track with identical details remains claimable by a third player", () => {
  const routes = ["one", "two", "three"].map(id => ({ ...grey, id }));
  const game = setup({ routes, hands: { ana: ["red", "red", "red", "red"], sam: ["red", "red", "red", "red"] } });
  // Each player pays for a distinct ID even though all three tracks have the same endpoints and price.
  for (const [i, player] of game.playerIds.entries()) {
    expect(game.buildRoute(player, routes[i].id, [`${player}1`, `${player}2`]).status).toBe("built");
  }
  expect(game.claimedRoutes.map(claim => claim.route.id)).toEqual(["one", "two", "three"]);
});

test.each<TrainCardColor>(["black", "blue", "green", "orange", "pink", "red", "white", "yellow"])(
  "a grey route accepts matching %s cards", color => {
    // Deal a matching pair in this case's color and spend it on the same grey track.
    const game = setup({ routes: [grey], hands: { ana: [color, color, "red", "blue"] } });
    expect(game.buildRoute("ana", grey.id, ["ana1", "ana2"]).status).toBe("built");
  },
);

test("a grey route refuses mixed colors but accepts one color with a locomotive", () => {
  const game = setup({ routes: [grey] });
  // Red plus blue fails. Blue plus a locomotive succeeds and establishes blue as the payment color.
  expect(() => game.buildRoute("ana", grey.id, ["ana1", "ana3"])).toThrow(/color/);
  expect(game.buildRoute("ana", grey.id, ["ana3", "ana4"]).color).toBe("blue");
});

test("a ferry requires its printed minimum of locomotives within the route length", () => {
  const game = setup({ routes: [ferry], hands: { ana: ["locomotive", "blue", "blue", "locomotive"] } });
  // Three cards with one locomotive miss the minimum. Two locomotives alone fall short of the length.
  expect(() => game.buildRoute("ana", ferry.id, ["ana2", "ana3", "ana1"])).toThrow(/locomotives/);
  expect(() => game.buildRoute("ana", ferry.id, ["ana1", "ana4"])).toThrow(/length|space/);
  expect(game.buildRoute("ana", ferry.id, ["ana1", "ana2", "ana4"]).status).toBe("built");
  expect(game.trainDeck.discardCount).toBe(3);
  expect(game.hand("ana").trainCards.map(c => c.id)).toEqual(["ana3"]);
});

test("a ferry rejects mixed non-locomotive colors even with enough locomotives", () => {
  const route: Route = { ...ferry, length: 4 };
  // Both required locomotives are present, but the blue and green cards cannot complete one payment.
  const game = setup({ routes: [route], hands: { ana: ["blue", "green", "locomotive", "locomotive"] } });
  expect(() => game.buildRoute("ana", route.id, ["ana1", "ana2", "ana3", "ana4"])).toThrow(/color/);
  expect(game.trainDeck.discardCount).toBe(0);
});

for (const route of [regular, grey, ferry]) {
  test(`a ${route.type} route accepts payment entirely in locomotives`, () => {
    const game = setup({ routes: [route], hands: { ana: ["locomotive", "locomotive", "locomotive", "locomotive"] } });
    // Pay exactly the track length in wildcards, including the compulsory locomotives on the ferry.
    const ids = game.hand("ana").trainCards.slice(0, route.length).map(card => card.id);
    expect(game.buildRoute("ana", route.id, ids).status).toBe("built");
    expect(game.trainDeck.discardCount).toBe(route.length);
  });
}

test("a grey underground claim reveals three pile cards and charges for its chosen color and locomotives", () => {
  const route: Route = { ...tunnel, color: "grey", length: 1 };
  const game = setup({
    routes: [route], hands: { ana: ["blue", "blue", "locomotive", "red"] },
    visible: 1, pile: ["blue", "red", "locomotive", "blue", "green"],
  });
  const hand = game.hand("ana");
  const row = game.visibleTrainCards;
  // Ana offers blue. Of the three hidden cards, the locomotive and blue each add one to her cost.
  const offer = game.buildRoute("ana", route.id, ["ana1"]);
  expect(offer.status).toBe("payment-required");
  expect(offer.color).toBe("blue");
  expect(offer.extraCost).toBe(2);
  expect(offer.revealed.map(c => c.id)).toEqual(["pile2", "pile3", "pile4"]);
  expect(game.pendingUnderground?.route).toBe(route);
  expect(game.pendingUnderground?.baseCards.map(c => c.id)).toEqual(["ana1"]);
  expect(game.trainDeck.discardCount).toBe(3);
  expect(game.trainDeck.drawCount).toBe(1);
  expect(game.hand("ana")).toEqual(hand);
  expect(game.claimedRoutes).toEqual([]);
  expect(game.currentPlayerId).toBe("ana");
  expect(game.trainCardPicksRemaining).toBe(0);

  // Only Ana may resolve the reveal, using two distinct eligible cards still available in her hand.
  expect(() => game.resolveUnderground("ben", null)).toThrow();
  expect(() => game.resolveUnderground("ben", ["ben1", "ben2"])).toThrow();
  for (const payment of [
    [], ["ana2"], ["ana2", "ana3", "ana4"], ["ana2", "ana2"], ["ana2", "ana4"],
    ["ana1", "ana2"], ["ana2", "ben1"], ["ana2", "pile3"],
  ]) {
    expect(() => game.resolveUnderground("ana", payment)).toThrow();
  }
  // Trying a different action while payment is pending must preserve the reveal and Ana's hand.
  expect(() => game.buildRoute("ana", route.id, ["ana2"])).toThrow(/underground/);
  expect(() => game.drawTrainCard("ana")).toThrow(/underground/);
  expect(() => game.purchaseTrainCard("ana", row[0].id)).toThrow(/underground/);
  expect(() => game.buildStation("ana", "East", ["ana2"])).toThrow(/underground/);
  expect(() => game.drawObjectives("ana")).toThrow(/underground/);
  expect(() => game.buildStation("ana", east.name, ["ana2"])).toThrow(/underground/);
  expect(game.trainDeck.discardCount).toBe(3);
  expect(game.hand("ana")).toEqual(hand);

  // Ana pays with blue and a locomotive. The reveal stays discarded and the track becomes hers.
  const result = game.resolveUnderground("ana", ["ana2", "ana3"]);
  expect(result.status).toBe("built");
  expect(result.revealed).toEqual(offer.revealed);
  expect(game.claimedRoutes).toEqual([{ playerId: "ana", route }]);
  expect(game.hand("ana").trainCards.map(c => c.id)).toEqual(["ana4"]);
  expect(game.trainDeck.discardCount).toBe(6);
  expect(game.visibleTrainCards).toEqual(row);
  expect(game.pendingUnderground).toBeUndefined();
  expect(game.currentPlayerId).toBe("ben");
  expect(() => game.resolveUnderground("ana", ["ana2", "ana3"])).toThrow();
});

test("a player may choose which eligible card pays the surcharge", () => {
  const game = setup({
    routes: [tunnel], hands: { ana: ["red", "red", "red", "locomotive"] }, pile: ["green", "red", "blue"],
  });
  // Ana has both a spare red and a locomotive. Paying with the locomotive should leave her the red.
  expect(game.buildRoute("ana", tunnel.id, ["ana1", "ana2"]).extraCost).toBe(1);
  game.resolveUnderground("ana", ["ana4"]);
  expect(game.hand("ana").trainCards.map(c => c.id)).toEqual(["ana3"]);
});

test("three matching reveals cost three extra cards on top of the base payment", () => {
  const route = { ...tunnel, length: 1 };
  const game = setup({
    routes: [route], hands: { ana: ["red", "red", "locomotive", "red"] }, pile: ["red", "locomotive", "red"],
  });
  // Every reveal matches. The one-space track now costs all four cards in Ana's hand.
  const offer = game.buildRoute("ana", route.id, ["ana1"]);
  expect(offer.extraCost).toBe(3);
  expect(game.resolveUnderground("ana", ["ana2", "ana3", "ana4"]).status).toBe("built");
  expect(game.hand("ana").trainCards).toEqual([]);
  expect(game.trainDeck.discardCount).toBe(7);
});

test("an unaffordable reveal discards only the reveal, preserves the hand, and leaves the route free", () => {
  const route: Route = { ...tunnel, color: "grey" };
  const game = setup({
    routes: [route], hands: { ana: ["red", "red", "locomotive", "blue"] },
    pile: ["red", "green", "locomotive", "red", "orange", "pink"],
  });
  const before = game.hand("ana");
  // Two extra cards are due. After reserving red and a locomotive, Ana has only one more red.
  const result = game.buildRoute("ana", route.id, ["ana1", "ana3"]);
  expect(result.status).toBe("unaffordable");
  expect(result.extraCost).toBe(2);
  expect(game.hand("ana")).toEqual(before);
  expect(game.trainDeck.discardCount).toBe(3);
  expect(game.trainDeck.drawCount).toBe(3);
  expect(game.claimedRoutes).toEqual([]);
  expect(game.pendingUnderground).toBeUndefined();
  expect(game.currentPlayerId).toBe("ben");
  expect(game.trainCardPicksRemaining).toBe(2);
  expect(() => game.resolveUnderground("ana", null)).toThrow();
  // Ben can now buy the very same track in blue, using the next three cards for his reveal.
  expect(game.buildRoute("ben", route.id, ["ben1", "ben2"]).status).toBe("built");
});

test("an affordable surcharge can be declined, keeping the player's cards and spending the turn", () => {
  const game = setup({ routes: [tunnel], pile: ["red", "green", "blue"] });
  const before = game.hand("ana");
  expect(game.buildRoute("ana", tunnel.id, ["ana1", "ana2"]).status).toBe("payment-required");
  // Ana could use her spare locomotive but declines. The reveal is spent and Ben gets the turn.
  expect(game.resolveUnderground("ana", null).status).toBe("declined");
  expect(game.hand("ana")).toEqual(before);
  expect(game.claimedRoutes).toEqual([]);
  expect(game.trainDeck.discardCount).toBe(3);
  expect(game.pendingUnderground).toBeUndefined();
  expect(game.currentPlayerId).toBe("ben");
  expect(() => game.buildRoute("ana", tunnel.id, ["ana1", "ana2"])).toThrow(/turn/);
});

test.each(["red", "grey"] as const)(
  "paying a %s underground route entirely in locomotives matches and accepts only locomotives", color => {
    const route: Route = { ...tunnel, color };
    const game = setup({
      routes: [route], hands: { ana: ["locomotive", "locomotive", "red", "locomotive"] },
      pile: ["red", "red", "locomotive"],
    });
    // The base is entirely locomotives. Both red reveals are free, even on the printed red track.
    const offer = game.buildRoute("ana", route.id, ["ana1", "ana2"]);
    expect(offer.color).toBe("locomotive");
    expect(offer.extraCost).toBe(1);
    expect(() => game.resolveUnderground("ana", ["ana3"])).toThrow(/color/);
    expect(game.resolveUnderground("ana", ["ana4"]).status).toBe("built");
    expect(game.hand("ana").trainCards.map(c => c.id)).toEqual(["ana3"]);
  },
);

test("colored cards cannot rescue an unaffordable locomotive-only underground attempt", () => {
  const game = setup({
    routes: [tunnel], hands: { ana: ["locomotive", "locomotive", "red", "red"] }, pile: ["locomotive"],
  });
  // The single reveal is a locomotive. Ana has two red cards left and owes another locomotive.
  expect(game.buildRoute("ana", tunnel.id, ["ana1", "ana2"]).status).toBe("unaffordable");
  expect(game.trainDeck.discardCount).toBe(1);
  expect(game.hand("ana").trainCards).toHaveLength(4);
  expect(game.currentPlayerId).toBe("ben");
});

test("an underground reveal uses only the available cards, including when both piles are empty", () => {
  // Leave a red card face up and vary the hidden blue supply. Only hidden cards count toward the reveal.
  for (const count of [0, 1, 2, 3]) {
    const game = setup({
      routes: [tunnel], visible: 1, pile: ["red", ...Array<Face>(count).fill("blue")],
    });
    const result = game.buildRoute("ana", tunnel.id, ["ana1", "ana2"]);
    expect(result.status).toBe("built");
    expect(result.revealed).toHaveLength(count);
    expect(result.extraCost).toBe(0);
    expect(game.trainDeck.discardCount).toBe(2 + count);
    expect(game.visibleTrainCards.map(c => c.id)).toEqual(["pile1"]);
    expect(game.currentPlayerId).toBe("ben");
  }
});

test("a short underground reveal draws the existing top card before recycled discards", () => {
  const route: Route = { ...tunnel, color: "grey" };
  let badShuffle = false;
  const game = setup({ routes: [route, { ...grey, id: "spur", endpoints: [west, { name: "Mill" }] }], pile: ["blue"], randomIndex: upper => badShuffle ? -1 : upper - 1 });
  // Ana supplies two discards. Ben needs those plus the last blue draw-pile card for his reveal.
  game.buildRoute("ana", "spur", ["ana1", "ana4"]);
  const deck = game.trainDeck;
  const before = game.hand("ben");
  // Force the required shuffle to fail, then retry from the same deck, hand, and turn.
  badShuffle = true;
  expect(() => game.buildRoute("ben", route.id, ["ben1", "ben2"])).toThrow(/shuffle/);
  expect(game.trainDeck).toEqual(deck);
  expect(game.currentPlayerId).toBe("ben");
  expect(game.hand("ben")).toEqual(before);
  expect(game.claimedRoutes.map(claim => claim.route.id)).toEqual(["spur"]);
  badShuffle = false;
  const result = game.buildRoute("ben", route.id, ["ben1", "ben2"]);
  expect(result.revealed.map(c => c.id)).toEqual(["pile1", "ana1", "ana4"]);
  expect(result.extraCost).toBe(2);
  expect(result.status).toBe("unaffordable");
  expect(game.trainDeck.discardCount).toBe(3);
  expect(game.trainDeck.drawCount).toBe(0);
  expect(game.hand("ben")).toEqual(before);
});

test("a failed payment refill can be retried without a partial claim or a second charge", () => {
  let badShuffle = false;
  const game = setup({ routes: [tunnel], visible: 2, randomIndex: upper => badShuffle ? -1 : upper - 1 });
  const hand = game.hand("ana");
  const deck = game.trainDeck;
  // No cards remain to reveal. The failure happens when Ana's proposed payment would refill the row.
  badShuffle = true;
  expect(() => game.buildRoute("ana", tunnel.id, ["ana1", "ana2"])).toThrow(/shuffle/);
  expect(game.hand("ana")).toEqual(hand);
  expect(game.trainDeck).toEqual(deck);
  expect(game.visibleTrainCards).toEqual([]);
  expect(game.claimedRoutes).toEqual([]);
  expect(game.currentPlayerId).toBe("ana");

  // Retry successfully. The two paid cards appear face up and Ana gains the track exactly once.
  badShuffle = false;
  expect(game.buildRoute("ana", tunnel.id, ["ana1", "ana2"]).status).toBe("built");
  expect(game.visibleTrainCards.map(c => c.id)).toEqual(["ana1", "ana2"]);
  expect(game.hand("ana").trainCards.map(c => c.id)).toEqual(["ana3", "ana4"]);
  expect(game.claimedRoutes).toHaveLength(1);
  expect(game.currentPlayerId).toBe("ben");
});
