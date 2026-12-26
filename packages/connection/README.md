# Railway Winds connection

Each player runs Bun locally. The host chooses the seating order and owns the game engine. Each guest gets a private invitation for a single seat. The invitation includes the relay address, the host's session public key, and a disposable seat secret. The first player to accept claims that seat. The host then retires the invitation and binds the seat to the accepting guest’s reconnect key. Share each unused invitation privately.

## Try a table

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

The invite authorizes its guest to exchange signed, NIP-44-encrypted WebRTC offers and answers with the host through Nostr. The game uses a reliable, ordered WebRTC data channel per guest. Each accepted action updates the shared board and sends every connected player their own hand and pending choices. The host knows all hands.

Both ends can supply `peerOptions.iceServers` for STUN or TURN. The terminal reads the same list from `RAILWAY_ICE_SERVERS` as a JSON array, for example `[{"urls":"turn:turn.example.com:3478","username":"player","credential":"…"}]`. Networks that block direct connectivity need a reachable TURN service.

Import `hostGame`, `joinGame`, and `GameAction` from `@railway-winds/connection`. Both seat handles expose `state`, `board`, `onChange(listener)`, `play(action, id?)`, and `close()`. A move carries the revision the guest saw. If another move arrived first, review the updated state before submitting a new decision.

Pass a host's display name in `hostGame({ …, displayName })` or a guest's in `joinGame(invite, peerOptions, displayName)`. The `room` snapshot includes each seat's name, connection status and arrival count. Changes to the room notify `onChange` listeners and leave the game revision intact. Use `setDisplayName(name)` on a seat handle to update its name during play.

Keep the host running for the duration of the game. A guest can call `joinGame(guest.reconnect)` to resume their hand and pending decisions. To survive an interrupted first join, save the credential from `createReconnect(invite)` locally before calling `joinGame(invite, peerOptions, displayName, credential.reconnectSecret)`. The host can revoke guest access and issue a replacement with `host.reissueInvite(playerId)`. In the host terminal, enter `reinvite <player ID>`. Host and guest must both use the single-use invitation protocol. For a move whose acknowledgment might be lost, generate a command ID before sending and reuse it with the same action on reconnect. The host returns the original receipt. Closing the host ends the in-memory session.
