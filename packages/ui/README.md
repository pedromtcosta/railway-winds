# Railway Winds desktop table

Start the local server from the repository root.

```sh
bun install --frozen-lockfile
bun run --filter @railway-winds/ui dev
```

Open [the game table](http://127.0.0.1:3000/) for a solo game or a private multiplayer game. Each player runs their own local Bun server. Set `PORT` to use another port.

## Play with friends

1. Choose **Host a table**. Enter two to five names in turn order, with yours first, and the WebSocket URL of your Nostr relay.
2. Open **Table** on the player desk. Copy each private invitation and share it with the player named on it.
3. Each guest opens their own local game table, chooses **Join with an invite**, and pastes their invitation. The relay handles signaling and the existing WebRTC connection carries game actions.
4. Choose opening objectives in seat order. On your turn, take cards from the market, select a track or city on the map, or use the corresponding controls in the desk. The desk suggests a payment. Click a suit to cycle how many cards of that suit you will spend.

Keep the local Bun processes running. Refreshing the same browser tab restores its session. A guest can also rejoin a running host with their invitation. Ending the hosted game or stopping its Bun process ends the in-memory game. See the [connection guide](../connection/README.md) for STUN and TURN configuration with `RAILWAY_ICE_SERVERS`.

## Playground

Open [the playground](http://127.0.0.1:3000/playground). **Free play** starts a shuffled two-player Europe game. Choose opening objectives for Ada, then use **View as** to switch to Jules and choose theirs. Your view stays on the selected player until you switch. Between turns you can inspect that player's tickets, hand, and the public board. **Reset** starts a fresh game in the selected scenario.

Check objectives during a deal to see their cities connected in matching colors. Under **Tickets**, select one objective to trace it on the map. Select it again to clear the line.

- **Opening deal** and **Extra objectives** let you exchange, keep and discard tickets.
- **Locomotive market reset** starts with two visible locomotives. Take a colored card to trigger the redeal. **Discard reshuffle** starts with one blind card above the discards.
- **Station construction**, **Ferry crossing** and **Parallel tracks** start with a suitable hand and target. **Tunnel surcharge** lets you pay or decline after the reveal. **Unaffordable tunnel** demonstrates losing the turn while retaining the base cards.
- **Final round & station loan** starts with two final turns on a three-train practice board. Finish both turns to decide whether to borrow the opposing track in Paris and see the score sheet. **Forced pass** gives each seat a blocked turn and then scores the game.

The sound control remembers your choice on this device. Card and construction animations respect the system's reduced-motion preference.
