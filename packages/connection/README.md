# Railway Winds connection

Each player runs Bun locally. The host chooses the seating order and owns the game engine. Each guest receives a private invitation for one seat and a separate reconnect key stays on the accepting guest’s machine.

This package defines Railway Winds moves, private views and receipts. Other games can use the same table and transport through the [multiplayer package](../multiplayer/README.md).

## Manual exchange

Run `bun install --frozen-lockfile` at the repository root on each machine. The host starts a table and the guests start the join prompt.

```sh
bun run packages/connection/examples/table.ts host-manual Ana Ben Cy
bun run packages/connection/examples/table.ts join
```

1. The host enters `invite Ben` and sends the printed JSON to Ben through a trusted private chat. The invitation contains the host’s gathered WebRTC offer for Ben’s seat.
2. Ben pastes it, explicitly accepts, keeps the printed reconnect key private and sends just the reply JSON back to Ana. Both leave their terminals running.
3. Ana enters `reply Ben` and pastes Ben’s reply. Once the channel opens, Ben receives his own hand. Repeat for Cy.

Each signed reply covers the answer and the invitation’s host, seat and attempt. The host accepts a reply once. Creating another invitation invalidates the previous attempt. To resume, repeat the exchange and enter the guest’s saved key at the join prompt. To transfer a seat, the host uses `reinvite Ben` to disconnect it and revoke its previous key. Invitations and replies include IP addresses and expire on the host after ten minutes.

In code, omit `relayUrl` from `hostGame`, call `host.createManualOffer(playerId)`, then call `acceptManualOffer(offer, peerOptions, displayName, savedReconnectSecret?)` on the guest. Save `guest.reconnectSecret` locally and send `guest.reply` to the host. After `host.applyManualReply(playerId, reply)`, await `guest.connected` for the playable seat. Use `guest.close()` to cancel a pending exchange.

## Relay exchange

Run `bun install --frozen-lockfile` at the repository root on each machine. The host starts the terminal example with a reachable Nostr relay that accepts ephemeral events. Replace `<relay-url>` with its WebSocket URL.

```sh
bun run packages/connection/examples/table.ts host <relay-url> Ana Ben Cy
```

Ana plays on the host. Send Ben and Cy their respective printed invitations privately. Each guest runs the following command and pastes their invitation when prompted. Keep the private reconnect credential printed by the guest terminal. Paste that credential at the same prompt to return.

```sh
bun run packages/connection/examples/table.ts join
```

Enter `state` to see your hand and the active seat. In seating order, each player submits a choice using IDs from their own opening hand.

```json
{"type":"keepObjectives","ids":["<first objective ID>","<second objective ID>"]}
```

After all seats are ready, Ana can send `{"type":"drawTrainCard"}`. Each terminal announces the new revision. Enter `board` to look up route IDs or `quit` to disconnect.

## Connections and resuming play

In relay mode, the invite authorizes its guest to exchange signed, NIP-44-encrypted WebRTC offers and answers with the host through Nostr. The game uses a reliable, ordered WebRTC data channel per guest. Each accepted action updates the shared board and sends every connected player their own hand and pending choices. The host knows all hands.

Manual mode gathers local addresses by default. Both ends can supply `peerOptions.iceServers` for STUN or TURN. The terminal reads the same list from `RAILWAY_ICE_SERVERS` as a JSON array, for example `[{"urls":"turn:turn.example.com:3478","username":"player","credential":"…"}]`. Networks that block direct connectivity need a reachable TURN service.

Import `hostGame`, `joinGame`, and `GameAction` from `@railway-winds/connection`. Both seat handles expose `state`, `board`, `onChange(listener)`, `play(action, id?)`, and `close()`. A move carries the revision the guest saw. If another move arrived first, review the updated state before submitting a new decision.

Pass a host's display name in `hostGame({ …, displayName })` or a guest's in `joinGame(invite, peerOptions, displayName)`. The `room` snapshot includes each seat's name, connection status and arrival count. Changes to the room notify `onChange` listeners and leave the game revision intact. Use `setDisplayName(name)` on a seat handle to update its name during play.

Keep the host running for the duration of the game. In relay mode a guest can call `joinGame(guest.reconnect)` to resume their hand and pending decisions. To survive an interrupted first join, save the credential from `createReconnect(invite)` locally before calling `joinGame(invite, peerOptions, displayName, credential.reconnectSecret)`. The host can revoke guest access and issue a replacement with `host.reissueInvite(playerId)`. In the host terminal, enter `reinvite <player ID>`. Host and guest must both use the single-use invitation protocol. For a move whose acknowledgment might be lost, generate a command ID before sending and reuse it with the same action on reconnect. The host returns the original receipt. Closing the host ends the in-memory session.
