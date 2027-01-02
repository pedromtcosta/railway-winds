# Multiplayer tables

`@railway-winds/multiplayer` runs a host-authoritative board game in Bun. Each player runs their own UI. Guests send JSON actions over WebRTC. The host sends public setup on connection, a private view to each seat after a move, and a receipt to the player who made it. HTML, artwork and game code stay in the local application.

## Connect a game

1. Choose a versioned name with `gameProtocol("sealed-numbers/1")`. Use the same protocol at both ends. An existing game can supply its own `WireProtocol` to preserve its channel, offer and reply identifiers.
2. Define runtime parsers for actions, public setup, private views and move receipts. Each parser takes `unknown`, returns validated JSON data and throws on invalid input. The action parser must accept its own output so the host can validate a guest's normalized action again.
3. Construct a `GameTable` with the seat IDs, the action parser and the three engine callbacks below. The host keeps the authoritative engine in memory for the life of the table.

| Callback | What the game supplies |
| --- | --- |
| `publicSetup()` | Static data every seat may see, such as the board layout. |
| `viewFor(player)` | Everything this seat may see now, including its own private choices. |
| `apply(player, action, nextRevision)` | Validate the move for the authenticated seat, then commit it synchronously. Return any data for its receipt, or `{}`. A rejected move must leave the engine unchanged. |

The table adds `playerId` and `revision` to views and `revision` to receipts. The view and receipt parsers receive those fields alongside the game's fields. Use the seat passed to `apply` when checking permissions and turn order. The host sends each seat exactly the data returned for it by `viewFor`.

## Play over a manual connection

The two halves of this example run in different Bun processes. Both use the same `protocol` and game message definitions. Send the offer and reply privately through a channel the players already use.

```ts
// Host
const host = await hostTable(protocol, table, { hostId: "Ana" });
const offer = await host.createManualOffer("Ben"); // Send to Ben

// Guest, after Ben accepts
const client = createGuestClient(protocol, messages);
const exchange = await client.acceptManualOffer(offer);
// Keep exchange.reconnectSecret locally and send exchange.reply to Ana.

// Host, after receiving Ben's reply
await host.applyManualReply("Ben", exchange.reply);

// Guest
const seat = await exchange.connected;
await seat.play({ choose: 8 }, "first-choice");
```

Both seats expose `board`, `state`, `room`, `onChange(listener)`, `play(action, id?)` and `close()`. Room changes such as a player joining or renaming themselves have their own revision. If a move's acknowledgment is lost, reconnect and reuse the move ID with the same action to retrieve its original receipt. Move IDs are scoped to a seat.

To resume a manual seat, exchange a fresh offer and reply, passing the saved guest secret as the fourth argument to `acceptManualOffer`. The host can transfer a seat with `resetManualSeat(player)` followed by `createManualOffer(player)`.

For Nostr signaling, pass `relayUrl` to `hostTable` and give each guest their entry from `host.invites`. The guest calls `client.joinGame(invite)` and keeps the resulting `seat.reconnect` for later. The host can replace an accepted invitation with `reissueInvite(player)`. Game moves and private views still travel over WebRTC.

The [sealed-number game](test/sealed-numbers.test.ts) is a complete working adapter with two private choices. Run it from the repository root with `bun test packages/multiplayer/test/sealed-numbers.test.ts`.
