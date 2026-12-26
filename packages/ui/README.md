# Railway Winds desktop table

Start the local server from the repository root.

```sh
bun install --frozen-lockfile
bun run --filter @railway-winds/ui dev
```

Open [the game table](http://127.0.0.1:3000/) for a solo game or a private multiplayer game. Each player runs their own local Bun server. Set `PORT` to use another port.

## Play with friends

1. Choose **Host a table**. Enter two to five names in turn order, with yours first, and the WebSocket URL of your Nostr relay.
2. Copy each private invitation from the right side of the table and share it with the player named on it.
3. Each guest opens their own local game table, chooses **Join with an invite**, and pastes their invitation. The relay handles signaling and the existing WebRTC connection carries game actions.
4. Choose opening objectives in seat order. Draw cards from the market on the left. To build, select a track or city on the map or in **Map selection**, adjust the suggested payment using your cards below the board, then choose **Build connection** or **Build station** on the right. Each hand card shows how many you own and how many you have selected.

Click **Discard pile** at the foot of the market to inspect discarded train cards, newest first. Any seat can inspect the pile between turns.

Keep the local Bun processes running. Refreshing the same browser tab restores its session. A guest can also rejoin a running host with their invitation. Ending the hosted game or stopping its Bun process ends the in-memory game. See the [connection guide](../connection/README.md) for STUN and TURN configuration with `RAILWAY_ICE_SERVERS`.

## Playground

Open [the playground](http://127.0.0.1:3000/playground). **Free play** starts a shuffled two-player Europe game. Choose opening objectives for Ada, then select Jules in the **Players** list and choose theirs. Your view stays on the selected player until you switch. Between turns you can inspect that player's tickets, hand, and the public board. **Reset** starts a fresh game in the selected scenario.

Check objectives during a deal to see their cities connected in matching colors. Under **Your tickets** below the map, select one objective to trace it. Select it again to return to the current offer or clear the line.

- **Opening deal** and **Extra objectives** let you exchange, keep and discard tickets.
- **Locomotive market reset** starts with two visible locomotives. Take a colored card to trigger the redeal. **Discard reshuffle** starts with one blind card above the discards.
- **Station construction**, **Ferry crossing** and **Parallel tracks** start with a suitable hand and target. **Tunnel surcharge** lets you pay or decline after the reveal. **Unaffordable tunnel** demonstrates losing the turn while retaining the base cards.
- **Final round & station loan** starts with two final turns on a three-train practice board. Finish both turns to decide whether to borrow the opposing track in Paris and see the score sheet. **Forced pass** gives each seat a blocked turn and then scores the game.

The sound control remembers your choice on this device. Card and construction animations respect the system's reduced-motion preference.
